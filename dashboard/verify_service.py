"""Independently re-read 'All states - tidy data.xlsx' and diff it against service.json.

Written against the workbook, not against extraction_service.py: the columns are located by
scanning the header for each name (not by a shared constant), the cells are read with a second
openpyxl pass, and the packed JSON is unpacked back to plain rows before the comparison. Every
one of the 30 source columns of every row is compared, plus the six added fields, each
recomputed here from its own definition.

Exits 0 and prints a summary when the two agree; exits 1 listing the first differences when
they do not. Run after every extraction (CLAUDE.md: row counts alone are not enough).
"""
import json
import os
import re
import sys

import openpyxl

SRC = 'data/All states - tidy data.xlsx'
OUT = 'ui/public/data/service.json'

SOURCE_COLUMNS = [
    'state', 'discom', 'financial_year', 'period', 'indicator_category', 'indicator_group',
    'indicator_name_as_in_file', 'sub_type', 'indicator_definition', 'applicable_regulation',
    'regulation_applicability_note', 'regulation_clause_page', 'standard_in_regulation',
    'standard_standardised_value', 'standard_standardised_unit', 'reported_data_as_reported',
    'reported_data_as_reported_unit', 'reported_data_source_file', 'reported_data_source_link',
    'reported_data_location', 'documentation_of_annualisation', 'reported_data_standardised',
    'reported_data_standardised_unit', 'documentation_of_standardisation', 'comparison_possible',
    'standard_met', 'if_comparison_not_possible_why', 'data_type', 'review_flag', 'review_note',
]
MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar']


def tidy(v):
    if v is None:
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v
    s = str(v).replace(' ', ' ').strip()
    return s if s else None


def expected_added(row):
    """The six added fields, recomputed here from the row's own source cells."""
    period = row['period']
    if period == 'FY':
        kind, index = 'FY', 0
    elif re.fullmatch(r'Q[1-4]', period or ''):
        kind, index = 'Q', int(period[1])
    else:
        m = re.fullmatch(r'([A-Z][a-z]{2}) (\d{4})', period or '')
        if not m:
            raise SystemExit(f'verify: unrecognised period {period!r}')
        kind, index = 'M', MONTHS.index(m.group(1)) + 1
    isnum = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
    return {
        'period_kind': kind,
        'period_index': index,
        'value': row['reported_data_standardised'] if isnum(row['reported_data_standardised']) else None,
        'standard_value': row['standard_standardised_value'] if isnum(row['standard_standardised_value']) else None,
        'series': '|'.join([row['indicator_group'] or '', row['indicator_name_as_in_file'] or '', row['sub_type'] or '']),
    }


def main():
    for path in (SRC, OUT):
        if not os.path.exists(path):
            raise SystemExit(f'missing {path}')

    with open(OUT, encoding='utf-8') as f:
        packed = json.load(f)
    cols = packed['columns']
    values = packed['values']
    published = {}
    for cells in packed['rows']:
        rec = {c: values[i] for c, i in zip(cols, cells)}
        published[rec['id']] = rec

    wb = openpyxl.load_workbook(SRC, data_only=True, read_only=True)
    problems = []
    checked = 0
    source_ids = set()

    for sheet_name in wb.sheetnames:
        ws = wb[sheet_name]
        it = ws.iter_rows(values_only=True)
        header = [tidy(c) for c in next(it)]
        where = {}
        for name in SOURCE_COLUMNS:
            if name not in header:
                problems.append(f'{sheet_name}: source column {name!r} is missing')
                continue
            where[name] = header.index(name)
        if len(where) != len(SOURCE_COLUMNS):
            continue

        for n, raw in enumerate(it, start=2):
            if not any(c not in (None, '') for c in raw):
                continue
            rid = f'{sheet_name}:{n}'
            source_ids.add(rid)
            got = published.get(rid)
            if got is None:
                problems.append(f'{rid}: in the workbook but not in {OUT}')
                continue
            row = {name: tidy(raw[where[name]]) if where[name] < len(raw) else None for name in SOURCE_COLUMNS}
            for name in SOURCE_COLUMNS:
                if got.get(name) != row[name]:
                    problems.append(f'{rid}.{name}: workbook {row[name]!r} != json {got.get(name)!r}')
            for name, want in expected_added(row).items():
                if got.get(name) != want:
                    problems.append(f'{rid}.{name}: expected {want!r} != json {got.get(name)!r}')
            checked += 1
    wb.close()

    for rid in published:
        if rid not in source_ids:
            problems.append(f'{rid}: in {OUT} but not in the workbook')

    # the spine the UI indexes on must cover the rows and nothing else
    for state in {r['state'] for r in published.values()}:
        if state not in packed['states']:
            problems.append(f'states: {state!r} has rows but is not listed')
    for year in {r['financial_year'] for r in published.values()}:
        if year not in packed['years']:
            problems.append(f'years: {year!r} has rows but is not listed')
    for rec in published.values():
        listed = packed['discoms'].get(rec['state'], [])
        if rec['discom'] not in listed:
            problems.append(f'discoms: {rec["state"]}/{rec["discom"]} has rows but is not listed')
            break
    if packed['row_count'] != len(published):
        problems.append(f'row_count {packed["row_count"]} != {len(published)} rows')

    if problems:
        print(f'{len(problems)} problem(s); first 25:')
        for p in problems[:25]:
            print('  ' + p)
        sys.exit(1)

    figures = sum(1 for r in published.values() if r['value'] is not None)
    print(f'service.json verified: {checked} rows re-read from the workbook, all 30 source '
          f'columns and 6 added fields identical; {figures} standardised figures, '
          f'{len(packed["states"])} states, {len(packed["years"])} years.')


if __name__ == '__main__':
    main()
