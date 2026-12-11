"""Independently re-read the Quality of Supply workbook and diff it against supply.json.

Written against the workbook, not against extraction_supply.py: columns are found by matching
the header text here, the cells are read in a second openpyxl pass, and the packed JSON is
unpacked before the comparison. All 23 source columns of all 500 rows are compared, and the
six added fields are recomputed from their own definitions — including `stage` and `verdict`,
which are re-derived here from the sheet's Y/N columns rather than copied.

Exits 0 with a summary when they agree, 1 listing the first differences when they do not.
"""
import json
import os
import re
import sys

import openpyxl

SRC = 'data/Data_04.12.26_Quality of Supply_Navya.xlsm'
OUT = 'ui/public/data/supply.json'
SHEET = 'Master Sheet'

TITLES = {
    'state': 'State',
    'discom': 'DISCOM',
    'financial_year': 'Financial Year',
    'indicator_category': 'Indicator Category',
    'indicator_name': 'Indicator Name (with full form)',
    'applicable': 'Applicable? (Y/N)',
    'not_applicable_why': 'If not applicable, why?',
    'definition': 'Indicator Definition (as per applicable SoP Regulations)',
    'scope': 'Scope',
    'regulation': 'Applicable SoP Regulation(s), including amendments (for the relevant FY)',
    'regulation_sources': 'Sources for SoP Regulations (document title, Gazette notification year and Google Drive link)',
    'standard_specifies': 'What does the SoP standard specify?',
    'reporting_mandated': 'Is reporting explicitly mandated under the SoP Regulations? (Y/N/N/A)',
    'reported_data': 'Reported Data for the Indicator along with unit (exactly as reported, at original granularity)',
    'reported_sources': 'Sources for Reported Data (document title, reporting period and Google Drive link)',
    'annualised': 'Annualised Reported Data (FY value, if not already reported for the entire year)',
    'annualisation_note': 'Documentation of Annualisation (with reasoning)',
    'comparison_possible': 'Is comparison between standard and reported data possible? (Y/N/N/A)',
    'standard_met': 'If comparison is possible, was the standard met? (Y/N/N/A, for each applicable assessment period)',
    'why_not_comparable': 'If comparison is not possible, why?',
    'regulation_urls': 'Web page URL(s) where applicable SoP Regulations are hosted (including the ones only examined)',
    'reported_urls': 'Web page URL(s) where document(s) reporting data are hosted (including sources only examined)',
    'observations': 'Additional Observations',
}
EMPTY = {'', 'N/A', 'NA', 'N.A.'}


def tidy(v):
    if v is None:
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v
    s = str(v).replace(' ', ' ').replace('\r\n', '\n').strip()
    return s if s else None


def expected_added(row):
    name = row['discom'] or ''
    m = re.search(r'\(([^()]+)\)\s*$', name)
    code = m.group(1).strip() if m else name
    plain = re.sub(r'\(([^()]+)\)\s*$', '', name).strip() if m else name

    empty = lambda v: v is None or (isinstance(v, str) and v.strip().upper() in EMPTY)
    if (row['applicable'] or '').strip().upper() == 'N':
        stage, column = 'not_applicable', TITLES['applicable']
    elif empty(row['reported_data']):
        stage, column = 'not_reported', TITLES['reported_data']
    elif (row['comparison_possible'] or '').strip().upper() != 'Y':
        stage, column = 'not_comparable', TITLES['comparison_possible']
    else:
        stage, column = 'compared', TITLES['comparison_possible']

    verdict = 'na'
    if stage == 'compared':
        met = row['standard_met']
        if not empty(met):
            yes = re.search(r'(?<![\w/])Y(?![\w/])', met) is not None
            no = re.search(r'(?<![\w/])N(?![\w/])', met) is not None
            verdict = 'mixed' if yes and no else 'met' if yes else 'not_met' if no else 'na'

    return {
        'discom_code': code,
        'discom_name': plain,
        'indicator': re.split(r'\s*[–—-]\s*', row['indicator_name'] or '', maxsplit=1)[0].strip(),
        'stage': stage,
        'stage_column': column,
        'verdict': verdict,
    }


def main():
    for path in (SRC, OUT):
        if not os.path.exists(path):
            raise SystemExit(f'missing {path}')

    with open(OUT, encoding='utf-8') as f:
        packed = json.load(f)
    values = packed['values']
    published = {}
    for cells in packed['rows']:
        rec = {c: values[i] for c, i in zip(packed['columns'], cells)}
        published[rec['id']] = rec

    wb = openpyxl.load_workbook(SRC, data_only=True)
    ws = wb[SHEET]
    raw_rows = list(ws.iter_rows(values_only=True))
    header = [(str(c).strip() if c is not None else '') for c in raw_rows[0]]
    problems = []
    where = {}
    for key, title in TITLES.items():
        if title not in header:
            problems.append(f'source column {title!r} is missing')
        else:
            where[key] = header.index(title)

    checked = 0
    source_ids = set()
    if len(where) == len(TITLES):
        for n, raw in enumerate(raw_rows[1:], start=2):
            if not any(c not in (None, '') for c in raw):
                continue
            rid = f'{SHEET}:{n}'
            source_ids.add(rid)
            got = published.get(rid)
            if got is None:
                problems.append(f'{rid}: in the workbook but not in {OUT}')
                continue
            row = {k: (tidy(raw[i]) if i < len(raw) else None) for k, i in where.items()}
            for key in TITLES:
                if got.get(key) != row[key]:
                    problems.append(f'{rid}.{key}: workbook {row[key]!r} != json {got.get(key)!r}')
            for key, want in expected_added(row).items():
                if got.get(key) != want:
                    problems.append(f'{rid}.{key}: expected {want!r} != json {got.get(key)!r}')
            checked += 1
    wb.close()

    for rid in published:
        if rid not in source_ids:
            problems.append(f'{rid}: in {OUT} but not in the workbook')

    # the grid must be complete and the spine must match the rows
    cells = {(r['state'], r['discom_code'], r['financial_year'], r['indicator']) for r in published.values()}
    for state, discoms in packed['discoms'].items():
        for d in discoms:
            for year in packed['years']:
                for indicator in packed['indicators']:
                    if (state, d['code'], year, indicator) not in cells:
                        problems.append(f'grid: no row for {state}/{d["code"]}/{year}/{indicator}')
    if packed['row_count'] != len(published):
        problems.append(f'row_count {packed["row_count"]} != {len(published)} rows')

    if problems:
        print(f'{len(problems)} problem(s); first 25:')
        for p in problems[:25]:
            print('  ' + p)
        sys.exit(1)

    tally = {}
    for r in published.values():
        tally[r['stage']] = tally.get(r['stage'], 0) + 1
    print(f'supply.json verified: {checked} rows re-read from the workbook, all 23 source '
          f'columns and 6 added fields identical; the '
          f'{len(packed["states"])}x{len(packed["years"])}x{len(packed["indicators"])} grid is '
          f'complete. chain: ' + ', '.join(f'{k}={v}' for k, v in sorted(tally.items())))


if __name__ == '__main__':
    main()
