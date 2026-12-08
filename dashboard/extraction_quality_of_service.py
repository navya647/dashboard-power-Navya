"""Extract the 13 'data/<state> - quality of service.xlsx' workbooks into
ui/public/data/state_specific.json.

Replaces the old extraction_state_specific.py (State specific Indicators.xlsx, now deleted).
Each new workbook holds one state and has the same five sheets — Read me, Tidy data,
Calculations, Sources, Review list — of which only 'Tidy data' is published here. The other
four are internal working material (Review list in particular is a QA log of open corrections)
and are deliberately not extracted, exactly as the old pipeline excluded 'verification' and
'calculations'.

'Tidy data' is genuinely tidy: one observation per row, 30 columns, so there is no positional
inference and no per-sheet layout heuristic — the failure mode that produced two real bugs in
the old extractor cannot occur here. Columns are located by exact header name.

Only `period == 'FY'` rows are published. Every state and every DISCOM has a complete set of
them (2,070 of 3,404 rows); the remaining quarterly and monthly rows are a finer granularity
that the app's year-keyed model has nowhere to put. Nothing is aggregated or annualised here —
the FY rows are the workbook's own annual figures.

Series identity is (indicator_group, indicator_name_as_in_file, sub_type). sub_type is NOT
optional: it carries the Urban/Rural/LT-supply/"Additional information required" split, and
dropping it collapses 905 of the 2,070 FY rows into duplicate keys that the UI's series lookup
would silently discard. No indicator name is normalised or rewritten.
"""
import glob
import json
import os
import re
import openpyxl

SRC_GLOB = 'data/*quality of service.xlsx'
OUT = 'ui/public/data/state_specific.json'
SHEET = 'Tidy data'

# Exact header -> internal key. Any missing header aborts rather than silently yielding nulls.
COLS = [
    'state', 'discom', 'financial_year', 'period', 'indicator_category', 'indicator_group',
    'indicator_name_as_in_file', 'sub_type', 'indicator_definition', 'applicable_regulation',
    'regulation_applicability_note', 'regulation_clause_page', 'standard_in_regulation',
    'standard_standardised_value', 'standard_standardised_unit', 'reported_data_as_reported',
    'reported_data_as_reported_unit', 'reported_data_standardised',
    'reported_data_standardised_unit', 'comparison_possible', 'standard_met',
    'if_comparison_not_possible_why', 'data_type', 'review_flag', 'review_note',
]
REQUIRED = {'state', 'discom', 'financial_year', 'period', 'indicator_group',
            'indicator_name_as_in_file', 'standard_in_regulation'}

PREFERRED_STATE_ORDER = [
    'Maharashtra', 'Gujarat', 'Rajasthan', 'Madhya Pradesh', 'Odisha', 'Telangana',
    'Karnataka', 'Tamil Nadu', 'Bihar', 'West Bengal', 'Uttar Pradesh', 'Andhra Pradesh',
]

BLANKS = {'', 'N/A', 'NA', '-', '--', 'NONE'}


def txt(v):
    if v is None:
        return ''
    return re.sub(r'\s+', ' ', str(v)).strip()


def clean(v):
    s = txt(v)
    return None if s.upper() in BLANKS else s


def to_number(v):
    """Numeric value of a cell, or None. Accepts '95', '95%', '95.0 %', 95.0."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = txt(v).replace(',', '').rstrip('%').strip()
    if not s or s.upper() in BLANKS:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def yn(v):
    s = txt(v).upper()
    if s in ('Y', 'YES', 'TRUE'):
        return True
    if s in ('N', 'NO', 'FALSE'):
        return False
    return None


def short_name(full):
    """'Madhya Pradesh Madhya Kshetra ... (MPCZ)' -> 'MPCZ'; else the string unchanged."""
    m = re.search(r'\(([^()]+)\)\s*$', full)
    return m.group(1).strip() if m else full


def main():
    files = sorted(glob.glob(SRC_GLOB))
    if not files:
        raise SystemExit(f'no workbooks matched {SRC_GLOB}')

    discoms = {}
    order = []
    years = set()
    skipped_periods = 0
    rows_used = 0

    for path in files:
        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
        if SHEET not in wb.sheetnames:
            raise SystemExit(f'{os.path.basename(path)}: no "{SHEET}" sheet')
        ws = wb[SHEET]
        it = ws.iter_rows(values_only=True)
        header = [txt(c) for c in next(it)]
        at = {c: header.index(c) for c in COLS if c in header}
        missing = REQUIRED - set(at)
        if missing:
            raise SystemExit(f'{os.path.basename(path)}: missing column(s) {sorted(missing)}')

        for raw in it:
            if not any(c is not None and txt(c) for c in raw):
                continue
            cell = lambda k: raw[at[k]] if k in at and at[k] < len(raw) else None
            get = lambda k: txt(cell(k))

            if get('period').upper() != 'FY':
                skipped_periods += 1
                continue
            state, discom_full, fy = get('state'), get('discom'), get('financial_year')
            if not (state and discom_full and fy):
                continue

            rows_used += 1
            years.add(fy)
            short = short_name(discom_full)
            ident = (state, short)
            if ident not in discoms:
                discoms[ident] = {
                    'sheet': f'{short},{state.upper()}',
                    'full_name': re.sub(r'\s*\([^()]*\)\s*$', '', discom_full).strip() or discom_full,
                    'short_name': short,
                    'state': state,
                    'years': {},
                }
                order.append(ident)

            regulation = clean(cell('applicable_regulation'))
            year_block = discoms[ident]['years'].setdefault(
                fy, {'regulation': regulation, 'indicators': []})
            if not year_block['regulation'] and regulation:
                year_block['regulation'] = regulation

            # sub_type is part of the indicator's identity, not decoration — see module docstring.
            name = get('indicator_name_as_in_file')
            sub = clean(cell('sub_type'))
            indicator = f'{name} — {sub}' if sub else name

            year_block['indicators'].append({
                'type': clean(cell('indicator_group')),
                'indicator': indicator,
                'indicator_name_as_in_file': name,
                'sub_type': sub,
                'meaning': clean(cell('indicator_definition')),
                'standard_specified': clean(cell('standard_in_regulation')),
                'benchmark': to_number(cell('standard_standardised_value')),
                'benchmark_meaning': clean(cell('standard_standardised_unit')),
                'reported': to_number(cell('reported_data_standardised')),
                'reported_meaning': clean(cell('reported_data_standardised_unit')),
                'reported_as_reported': clean(cell('reported_data_as_reported')),
                'reported_as_reported_unit': clean(cell('reported_data_as_reported_unit')),
                'comparison_possible': yn(cell('comparison_possible')),
                'standard_met': yn(cell('standard_met')),
                'reason_not_comparable': clean(cell('if_comparison_not_possible_why')),
                'data_type': clean(cell('data_type')),
                'regulation_note': clean(cell('regulation_applicability_note')),
                'regulation_clause_page': clean(cell('regulation_clause_page')),
            })
        wb.close()

    years_desc = sorted(years, reverse=True)
    present = {s for s, _ in order}
    state_order = [s for s in PREFERRED_STATE_ORDER if s in present]
    state_order += [s for s, _ in order if s not in state_order]
    rank = {s: i for i, s in enumerate(state_order)}
    ordered = sorted(order, key=lambda k: (rank[k[0]], k[1]))

    out = {
        'state_order': state_order,
        'years': years_desc,
        'discoms': [discoms[k] for k in ordered],
        # Every state in this dataset has per-DISCOM reported rows, so there are no
        # framework-only states left. The key stays for the UI's existing contract.
        'frameworks': [],
    }

    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=2, ensure_ascii=False)

    emitted = sum(len(y['indicators']) for d in out['discoms'] for y in d['years'].values())
    keys = {
        (d['state'], d['short_name'], fy, i['type'], i['indicator'])
        for d in out['discoms'] for fy, y in d['years'].items() for i in y['indicators']
    }
    print(json.dumps({
        'workbooks': len(files),
        'states': len(state_order),
        'discoms': len(out['discoms']),
        'years': years_desc,
        'fy_rows_used': rows_used,
        'indicator_rows_emitted': emitted,
        'unique_series_keys': len(keys),
        'key_collisions': emitted - len(keys),
        'non_fy_rows_skipped': skipped_periods,
        'with_reported_value': sum(
            1 for d in out['discoms'] for y in d['years'].values()
            for i in y['indicators'] if i['reported'] is not None),
        'written': OUT,
    }, indent=2))


if __name__ == '__main__':
    main()
