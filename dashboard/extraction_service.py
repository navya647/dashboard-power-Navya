"""Build ui/public/data/service.json from data/All states - tidy data.xlsx.

ONE OF TWO ASPECTS. The site now carries the two source workbooks as two separate datasets,
because they answer two different questions and cannot honestly share one representation:

  service  (this file)        "Did the licensee do the thing within the time the rule gives?"
  supply   extraction_supply  "Is there even a rule, and did anyone report against it?"

The service workbook is a measurement dataset. 1,755 of its 3,416 rows carry a figure already
standardised to one comparable unit, "% of cases within time limit", against a numeric standard
of 90 / 95 / 98 / 99 / 99.5 / 100. That is plottable and comparable, so the UI plots it.

WHAT THIS SCRIPT DOES NOT DO
  - It does not aggregate, annualise, average or sum anything. Quarterly and monthly rows are
    published as they are, alongside the FY rows, and the UI keeps them apart.
  - It does not normalise, merge or rename indicators. `indicator_group` (the sheet's own
    4-value column) is the only cross-state grouping; the specific wording stays in
    `indicator_name_as_in_file`, and `sub_type` is never dropped — it carries the
    urban/rural/LT/"additional information required" split that makes a row a distinct series.
  - It does not decide whether a standard was met. `comparison_possible` and `standard_met` are
    the sheet's own columns, copied across.

ADDED FIELDS (mechanical only, each derived from one column, nothing reinterpreted)
  id            row identity, "<sheet>:<row number>" — traceable straight back to the workbook
  period_kind   'FY' | 'Q' | 'M', from the shape of `period` alone
  period_index  sort order inside a year: FY 0, Q1-Q4 1-4, Apr-Mar 1-12
  value         `reported_data_standardised` when the cell is a number, else null
  standard_value  `standard_standardised_value` when the cell is a number, else null
  series        '<indicator_group>|<indicator_name_as_in_file>|<sub_type>', the series identity
                (state, discom, series, financial_year, period) is unique across all 3,416 rows

ON-DISK SHAPE. Written out as named rows the file is 15 MB, because the long regulation,
clause and standard texts repeat up to 66x across a state's rows and every row would repeat
all 35 field names. It is therefore packed: `columns` names the fields in order, `values` is a
de-duplicated table of every distinct cell value in the sheet, and each row is a list of
integer indexes into it. Nothing is lost or changed — lib/packed.ts unpacks it back to the
same objects on load (15.3 MB -> ~2 MB).

Run: cd dashboard && python extraction_service.py
Then: python verify_service.py   (independent re-read, must exit 0)
"""
import json
import os
import re
from collections import OrderedDict

import openpyxl

from pack_rows import packed_dataset

SRC = 'data/All states - tidy data.xlsx'
OUT = 'ui/public/data/service.json'

# Exact header text -> internal key. A header that moves, changes or disappears aborts the run
# rather than silently shifting a column (CLAUDE.md: cross-check field by field).
COLUMNS = [
    'state', 'discom', 'financial_year', 'period', 'indicator_category', 'indicator_group',
    'indicator_name_as_in_file', 'sub_type', 'indicator_definition', 'applicable_regulation',
    'regulation_applicability_note', 'regulation_clause_page', 'standard_in_regulation',
    'standard_standardised_value', 'standard_standardised_unit', 'reported_data_as_reported',
    'reported_data_as_reported_unit', 'reported_data_source_file', 'reported_data_source_link',
    'reported_data_location', 'documentation_of_annualisation', 'reported_data_standardised',
    'reported_data_standardised_unit', 'documentation_of_standardisation', 'comparison_possible',
    'standard_met', 'if_comparison_not_possible_why', 'data_type', 'review_flag', 'review_note',
]

# Display order for the map and every state list; any state the workbook adds later is appended
# in sheet order rather than dropped.
PREFERRED_STATES = [
    'Maharashtra', 'Gujarat', 'Rajasthan', 'Madhya Pradesh', 'Odisha', 'Telangana',
    'Karnataka', 'Tamil Nadu', 'Bihar', 'West Bengal', 'Uttar Pradesh', 'Andhra Pradesh',
    'Jharkhand',
]

# The sheet's four indicator groups, in the order a consumer meets them: getting connected,
# being metered, being billed, changing the name on the account.
PREFERRED_GROUPS = [
    'Release of new connection', 'Metering', 'Billing complaints', 'Change of name',
]

MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar']
MONTH_RE = re.compile(r'^([A-Z][a-z]{2})\s+(\d{4})$')
QUARTER_RE = re.compile(r'^Q([1-4])$')


def clean(v):
    """A cell as the sheet holds it: text trimmed, blank -> None, numbers left as numbers.

    Nothing is reinterpreted. The literal strings the sheet writes ("N/A", "Not specified")
    are real reported content and are kept exactly as typed.
    """
    if v is None:
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v
    s = str(v).replace(' ', ' ').strip()
    return s or None


def period_kind(period):
    """'FY' | 'Q' | 'M' from the period string alone."""
    if period == 'FY':
        return 'FY'
    if QUARTER_RE.match(period or ''):
        return 'Q'
    if MONTH_RE.match(period or ''):
        return 'M'
    raise SystemExit(f'unrecognised period {period!r} — add it to period_kind()')


def period_index(period):
    """Sort order inside one financial year. FY 0, Q1-Q4 1-4, Apr 1 ... Mar 12."""
    if period == 'FY':
        return 0
    q = QUARTER_RE.match(period)
    if q:
        return int(q.group(1))
    m = MONTH_RE.match(period)
    return MONTHS.index(m.group(1)) + 1


def num(v):
    """The cell as a number when it is one, else None. Numbers are never parsed out of text
    here — the sheet's standardised columns are already numeric where a figure exists."""
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def main():
    if not os.path.exists(SRC):
        raise SystemExit(f'missing source workbook: {SRC}')
    wb = openpyxl.load_workbook(SRC, data_only=True, read_only=True)

    rows = []
    sheet_order = []
    for sheet_name in wb.sheetnames:
        ws = wb[sheet_name]
        it = ws.iter_rows(values_only=True)
        header = [clean(c) for c in next(it)]
        if header[:len(COLUMNS)] != COLUMNS:
            missing = [c for c in COLUMNS if c not in header]
            raise SystemExit(f'{sheet_name}: header does not match. missing={missing} got={header}')
        sheet_order.append(sheet_name)

        for n, raw in enumerate(it, start=2):
            if not any(c not in (None, '') for c in raw):
                continue
            rec = OrderedDict()
            rec['id'] = f'{sheet_name}:{n}'
            for i, key in enumerate(COLUMNS):
                rec[key] = clean(raw[i]) if i < len(raw) else None
            if not rec['state'] or not rec['discom'] or not rec['financial_year']:
                raise SystemExit(f'{rec["id"]}: row is missing state/discom/financial_year')
            rec['period_kind'] = period_kind(rec['period'])
            rec['period_index'] = period_index(rec['period'])
            rec['value'] = num(rec['reported_data_standardised'])
            rec['standard_value'] = num(rec['standard_standardised_value'])
            rec['series'] = '|'.join([
                rec['indicator_group'] or '', rec['indicator_name_as_in_file'] or '', rec['sub_type'] or '',
            ])
            rows.append(rec)
    wb.close()

    # (state, discom, series, year, period) must identify one row — the UI looks rows up by it.
    seen = {}
    for r in rows:
        key = (r['state'], r['discom'], r['series'], r['financial_year'], r['period'])
        if key in seen:
            raise SystemExit(f'duplicate series key {key}: rows {seen[key]} and {r["id"]}')
        seen[key] = r['id']

    states = [s for s in PREFERRED_STATES if any(r['state'] == s for r in rows)]
    states += [s for s in sheet_order if s not in states and any(r['state'] == s for r in rows)]
    groups = [g for g in PREFERRED_GROUPS if any(r['indicator_group'] == g for r in rows)]
    groups += sorted({r['indicator_group'] for r in rows if r['indicator_group'] not in groups})

    # DISCOMs in sheet order within each state; the UI adds the full name (lib/discomNames).
    discoms = OrderedDict()
    for r in rows:
        discoms.setdefault((r['state'], r['discom']), None)
    by_state = OrderedDict((s, []) for s in states)
    for state, code in discoms:
        by_state[state].append(code)

    years = sorted({r['financial_year'] for r in rows})

    meta = OrderedDict()
    meta['aspect'] = 'service'
    meta['title'] = 'Quality of Service'
    meta['source'] = os.path.basename(SRC)
    meta['row_count'] = len(rows)
    meta['states'] = states
    meta['years'] = years
    meta['groups'] = groups
    meta['discoms'] = {s: by_state[s] for s in states}
    meta['units'] = sorted({r['reported_data_standardised_unit'] for r in rows if r['value'] is not None})
    data = packed_dataset(meta, rows, ['id'] + COLUMNS + ['period_kind', 'period_index', 'value', 'standard_value', 'series'])

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))

    figures = sum(1 for r in rows if r['value'] is not None)
    comparable = sum(1 for r in rows if r['comparison_possible'] == 'Yes')
    print(f'{OUT}: {len(rows)} rows, {len(states)} states, {len(discoms)} DISCOMs, '
          f'{len(years)} years, {figures} with a standardised figure, {comparable} comparable '
          f'({os.path.getsize(OUT) / 1e6:.2f} MB)')


if __name__ == '__main__':
    main()
