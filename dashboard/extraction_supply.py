"""Build ui/public/data/supply.json from data/Data_04.12.26_Quality of Supply_Navya.xlsm.

ONE OF TWO ASPECTS (see extraction_service.py for the other). These two workbooks are kept as
two datasets with two shapes because they answer two different questions, and forcing them
into one schema — which the October build did — makes the supply workbook look like something
it is not.

WHY THIS ONE IS NOT A MEASUREMENT DATASET. It is a complete rectangular grid: 7 states,
20 DISCOMs, 5 financial years, 5 reliability indicators, 500 rows, no gaps. What the grid
records is mostly where the accountability chain breaks:

    101 of 500   the indicator is not in that state's SoP regulation at all
    184 of 500   it is, but nothing was reported
    160 of 500   something was reported, but it cannot be compared (usually no numerical
                 benchmark exists in the regulation)
     55 of 500   a comparison is possible — and only in Rajasthan and Gujarat

Of the 211 rows that do carry a figure, the figures are written in whatever the source used:
"9304 minutes", "Q1: 2.71; Q2: 3.22 (hours/consumer assumed; unit not printed)", "LV - 2,300
samples, NIL deviations". Charting those against each other would invent comparability the
workbook explicitly denies, so this script extracts no plottable series and the UI draws no
trend line. It publishes the chain and the written record behind every cell.

ADDED FIELDS (mechanical, each traceable to one named column; nothing is scored or weighted)
  id                 'Master Sheet:<row number>'
  discom_code        the abbreviation in the DISCOM name's brackets, e.g. TPCODL
  discom_name        the same name with that bracket removed
  indicator          the short name before the en dash: SAIDI / SAIFI / MAIFI /
                     Voltage Variation / Hours of Supply
  stage              how far the chain got, from the sheet's own Y/N columns ONLY:
                       not_applicable   'Applicable? (Y/N)'            = N
                       not_reported     'Reported Data ...'            blank or the sheet's N/A
                       not_comparable   'Is comparison ... possible?'  != Y
                       compared         'Is comparison ... possible?'  = Y
  stage_column       the exact header that decided `stage`, so the UI can cite it
  verdict            for `compared` rows only, read off the 'was the standard met?' cell:
                     'met' (a Y, no N), 'not_met' (an N, no Y), 'mixed' (both), 'na' (neither).
                     N/A tokens are ignored. The cell's own wording is always kept in
                     `standard_met` and is what the page shows; `verdict` only colours a cell.
  reporting_mandated the 'Is reporting explicitly mandated' column, unchanged, surfaced as a
                     top-level field because it is the second axis the UI reads.

Run: cd dashboard && python extraction_supply.py
Then: python verify_supply.py   (independent re-read, must exit 0)
"""
import json
import os
import re
from collections import OrderedDict

import openpyxl

from pack_rows import packed_dataset

SRC = 'data/Data_04.12.26_Quality of Supply_Navya.xlsm'
OUT = 'ui/public/data/supply.json'
SHEET = 'Master Sheet'

# internal key -> exact header text in the workbook (trailing spaces are stripped before the
# comparison, 'Scope ' in the source has one). A header that no longer matches aborts the run.
HEADERS = OrderedDict([
    ('state', 'State'),
    ('discom', 'DISCOM'),
    ('financial_year', 'Financial Year'),
    ('indicator_category', 'Indicator Category'),
    ('indicator_name', 'Indicator Name (with full form)'),
    ('applicable', 'Applicable? (Y/N)'),
    ('not_applicable_why', 'If not applicable, why?'),
    ('definition', 'Indicator Definition (as per applicable SoP Regulations)'),
    ('scope', 'Scope'),
    ('regulation', 'Applicable SoP Regulation(s), including amendments (for the relevant FY)'),
    ('regulation_sources', 'Sources for SoP Regulations (document title, Gazette notification year and Google Drive link)'),
    ('standard_specifies', 'What does the SoP standard specify?'),
    ('reporting_mandated', 'Is reporting explicitly mandated under the SoP Regulations? (Y/N/N/A)'),
    ('reported_data', 'Reported Data for the Indicator along with unit (exactly as reported, at original granularity)'),
    ('reported_sources', 'Sources for Reported Data (document title, reporting period and Google Drive link)'),
    ('annualised', 'Annualised Reported Data (FY value, if not already reported for the entire year)'),
    ('annualisation_note', 'Documentation of Annualisation (with reasoning)'),
    ('comparison_possible', 'Is comparison between standard and reported data possible? (Y/N/N/A)'),
    ('standard_met', 'If comparison is possible, was the standard met? (Y/N/N/A, for each applicable assessment period)'),
    ('why_not_comparable', 'If comparison is not possible, why?'),
    ('regulation_urls', 'Web page URL(s) where applicable SoP Regulations are hosted (including the ones only examined)'),
    ('reported_urls', 'Web page URL(s) where document(s) reporting data are hosted (including sources only examined)'),
    ('observations', 'Additional Observations'),
])

# The five indicators, in the order the workbook lists them for each DISCOM-year.
PREFERRED_INDICATORS = ['SAIDI', 'SAIFI', 'MAIFI', 'Voltage Variation', 'Hours of Supply']

# Same display order as the service dataset, so the two aspects list states alike.
PREFERRED_STATES = [
    'Maharashtra', 'Gujarat', 'Rajasthan', 'Madhya Pradesh', 'Odisha', 'Telangana',
    'Karnataka', 'Tamil Nadu', 'Bihar', 'West Bengal', 'Uttar Pradesh', 'Andhra Pradesh',
    'Jharkhand',
]

# A cell the sheet uses to mean "nothing here": empty, or its own N/A filler. Deliberately
# nothing else. "NIL" is a reported count of zero, and the one reported-data cell holding "-"
# is a dash the published OERC report itself prints (its why-not-comparable cell says so, in
# those words) — folding either into "nothing reported" would erase something the source wrote.
BLANK = {'', 'N/A', 'NA', 'N.A.'}

CODE_RE = re.compile(r'\(([^()]+)\)\s*$')
# a standalone Y or N: not part of a word and not the N of "N/A"
YES_TOKEN = re.compile(r'(?<![\w/])Y(?![\w/])')
NO_TOKEN = re.compile(r'(?<![\w/])N(?![\w/])')


def clean(v):
    """A cell as the sheet holds it: text trimmed and newline-normalised, blank -> None."""
    if v is None:
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v
    s = str(v).replace(' ', ' ').replace('\r\n', '\n').strip()
    return s or None


def is_blank(v):
    return v is None or (isinstance(v, str) and v.strip().upper() in BLANK)


def short_indicator(name):
    """'SAIDI - System Average Interruption Duration Index' -> 'SAIDI'; a name with no dash is
    kept whole ('Voltage Variation', 'Hours of Supply')."""
    return re.split(r'\s*[–—-]\s*', name, maxsplit=1)[0].strip()


def stage_of(rec):
    """Where the accountability chain stops, from the sheet's own Y/N columns only."""
    if (rec['applicable'] or '').strip().upper() == 'N':
        return 'not_applicable', HEADERS['applicable']
    if is_blank(rec['reported_data']):
        return 'not_reported', HEADERS['reported_data']
    if (rec['comparison_possible'] or '').strip().upper() != 'Y':
        return 'not_comparable', HEADERS['comparison_possible']
    return 'compared', HEADERS['comparison_possible']


def verdict_of(text):
    """'met' / 'not_met' / 'mixed' / 'na' from the met cell's own Y and N tokens, N/A ignored.

    The cell's wording is never replaced by this — it only picks a colour for the matrix.
    """
    if is_blank(text):
        return 'na'
    yes = bool(YES_TOKEN.search(text))
    no = bool(NO_TOKEN.search(text))
    if yes and no:
        return 'mixed'
    if yes:
        return 'met'
    if no:
        return 'not_met'
    return 'na'


def main():
    if not os.path.exists(SRC):
        raise SystemExit(f'missing source workbook: {SRC}')
    wb = openpyxl.load_workbook(SRC, data_only=True)
    if SHEET not in wb.sheetnames:
        raise SystemExit(f'{SRC}: no {SHEET!r} sheet (has {wb.sheetnames})')
    ws = wb[SHEET]

    raw_rows = list(ws.iter_rows(values_only=True))
    header = [(str(c).strip() if c is not None else '') for c in raw_rows[0]]
    position = {}
    for key, title in HEADERS.items():
        if title not in header:
            raise SystemExit(f'{SHEET}: column {title!r} not found. headers={header}')
        position[key] = header.index(title)

    rows = []
    for n, raw in enumerate(raw_rows[1:], start=2):
        if not any(c not in (None, '') for c in raw):
            continue
        rec = OrderedDict()
        rec['id'] = f'{SHEET}:{n}'
        for key, i in position.items():
            rec[key] = clean(raw[i]) if i < len(raw) else None
        if not rec['state'] or not rec['discom'] or not rec['financial_year']:
            raise SystemExit(f'{rec["id"]}: row is missing State/DISCOM/Financial Year')

        m = CODE_RE.search(rec['discom'])
        rec['discom_code'] = m.group(1).strip() if m else rec['discom']
        rec['discom_name'] = CODE_RE.sub('', rec['discom']).strip() if m else rec['discom']
        rec['indicator'] = short_indicator(rec['indicator_name'])
        rec['stage'], rec['stage_column'] = stage_of(rec)
        rec['verdict'] = verdict_of(rec['standard_met']) if rec['stage'] == 'compared' else 'na'
        rows.append(rec)
    wb.close()

    # (state, discom, year, indicator) must identify one row — the matrix looks cells up by it.
    seen = {}
    for r in rows:
        key = (r['state'], r['discom_code'], r['financial_year'], r['indicator'])
        if key in seen:
            raise SystemExit(f'duplicate cell key {key}: rows {seen[key]} and {r["id"]}')
        seen[key] = r['id']

    states = [s for s in PREFERRED_STATES if any(r['state'] == s for r in rows)]
    states += [s for s in dict.fromkeys(r['state'] for r in rows) if s not in states]
    indicators = [i for i in PREFERRED_INDICATORS if any(r['indicator'] == i for r in rows)]
    indicators += [i for i in dict.fromkeys(r['indicator'] for r in rows) if i not in indicators]
    years = sorted({r['financial_year'] for r in rows})

    discoms = OrderedDict()
    for r in rows:
        discoms.setdefault((r['state'], r['discom_code']), r['discom_name'])
    by_state = OrderedDict((s, []) for s in states)
    for (state, code), name in discoms.items():
        by_state[state].append({'code': code, 'name': name})

    meta = OrderedDict()
    meta['aspect'] = 'supply'
    meta['title'] = 'Quality and Reliability of Supply'
    meta['source'] = os.path.basename(SRC)
    meta['row_count'] = len(rows)
    meta['states'] = states
    meta['years'] = years
    meta['indicators'] = indicators
    meta['discoms'] = {s: by_state[s] for s in states}
    # the chain the matrix draws, in order, with the column each step is read from
    meta['stages'] = [
        {'key': 'not_applicable', 'label': 'Not in the regulation', 'column': HEADERS['applicable']},
        {'key': 'not_reported', 'label': 'Nothing reported', 'column': HEADERS['reported_data']},
        {'key': 'not_comparable', 'label': 'Reported, not comparable', 'column': HEADERS['comparison_possible']},
        {'key': 'compared', 'label': 'Compared with the standard', 'column': HEADERS['comparison_possible']},
    ]
    columns = ['id'] + list(HEADERS) + ['discom_code', 'discom_name', 'indicator', 'stage', 'stage_column', 'verdict']
    data = packed_dataset(meta, rows, columns)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))

    tally = OrderedDict((s['key'], 0) for s in meta['stages'])
    for r in rows:
        tally[r['stage']] += 1
    print(f'{OUT}: {len(rows)} rows, {len(states)} states, {len(discoms)} DISCOMs, '
          f'{len(years)} years, {len(indicators)} indicators ({os.path.getsize(OUT) / 1e6:.2f} MB)')
    print('  chain: ' + ', '.join(f'{k}={v}' for k, v in tally.items()))


if __name__ == '__main__':
    main()
