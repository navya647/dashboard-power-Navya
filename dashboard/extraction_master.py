"""Build ui/public/data/sop_master.json from the December 2026 source workbooks.

Replaces the build from DISCOM_SoP_master.xlsx (Oct 2026). Two sources, one output — the
schema the UI already reads (`MasterData` in lib/types.ts), so no page needed changing:

  service  data/<state> - quality of service.xlsx   13 states, 'Tidy data' sheet
  supply   data/Data_04.12.26_Quality of Supply_Navya.xlsm   7 states, 'Master Sheet'

NOTHING IS RECONCILED AGAINST THE OLD MASTER SHEET. The previous file grouped rows into a
curated 177-family taxonomy; only 12 of the 117 service indicator names matched it exactly, so
carrying it over would have meant re-deciding 105 of them by hand. Instead each row keeps its
own source's wording, and `indicator_family` is the coarsest level the sources themselves share
across states:

  service  the sheet's own `indicator_group`  (Release of new connection, Metering,
           Billing complaints, Change of name)
  supply   the indicator's short name          (SAIDI, SAIFI, MAIFI, VOLTAGE VARIATION,
           HOURS OF SUPPLY)

That is what makes Compare work across states, which word the same indicator differently. The
specific wording is never lost — it stays in `indicator`, verbatim, with the row's `sub_type`
appended where the sheet splits urban/rural and similar.

`indicator_family_id` is generated (F001…) in family order; nothing in the UI reads it.
`interpretation` and `standard_met_detail` have no column in either source and are null for
service rows; the supply sheet's own per-period compliance wording fills `standard_met_detail`.

Quarterly rows are used: a service row's `standard_met_q1..q4` come from that DISCOM-year-
indicator's own Q1–Q4 rows where the sheet reports them. No figure is ever summed, averaged or
annualised — see `standardised_num`.
"""
import glob
import json
import os
import re
from collections import OrderedDict

import openpyxl

SERVICE_GLOB = 'data/*quality of service.xlsx'
SUPPLY_SRC = 'data/Data_04.12.26_Quality of Supply_Navya.xlsm'
OUT = 'ui/public/data/sop_master.json'

COLUMNS = [
    'id', 'state', 'discom_code', 'discom_name', 'financial_year', 'category',
    'indicator_family_id', 'indicator_family', 'unit', 'indicator', 'definition',
    'standard', 'reported_data', 'standardised_data', 'comparison_possible',
    'standard_met', 'standard_met_q1', 'standard_met_q2', 'standard_met_q3',
    'standard_met_q4', 'standard_met_detail', 'why_not_comparable',
    'interpretation', 'documentation', 'source_file', 'applicable_regulation',
    'reported_data_source',
]

# Display order: the states the previous build used, then anything new, first-seen.
PREFERRED_STATES = [
    'Maharashtra', 'Gujarat', 'Rajasthan', 'Madhya Pradesh', 'Odisha', 'Telangana',
    'Karnataka', 'Tamil Nadu', 'Bihar', 'West Bengal', 'Uttar Pradesh', 'Andhra Pradesh',
]

BLANKS = {'', 'N/A', 'NA', 'NIL', '-', '--', 'NONE', 'NOT APPLICABLE'}
NUM_TEXT = re.compile(r'^-?[\d,]+(?:\.\d+)?%?$')
HHMM = re.compile(r'^(\d{1,3}):([0-5]\d)(?!\d)')
QUARTER_TOKEN = re.compile(r'\bQ([1-4])\s*:\s*([^;]+?)(?=\s*;|\s*\.\s|$)')
ANNUAL_RE = re.compile(r'\bAnnual\b[^:]*:\s*(\d{1,3}:[0-5]\d|-?[\d,]+(?:\.\d+)?)')

SUPPLY_INDICATORS = ['SAIDI', 'SAIFI', 'MAIFI', 'VOLTAGE VARIATION', 'HOURS OF SUPPLY']
# Fallback only — the unit is read from each row's own reported text first (see supply_unit).
# A per-indicator default is NOT safe here: Gujarat reports SAIDI as hh:mm while Odisha reports
# it in minutes, so labelling every SAIDI row "hours" put 5.98 and 10,140 on one axis.
SUPPLY_UNIT_FALLBACK = {
    'SAIDI': 'hours', 'SAIFI': 'interruptions', 'MAIFI': 'interruptions',
    'VOLTAGE VARIATION': '%', 'HOURS OF SUPPLY': 'hours',
}


def supply_unit(key, reported):
    """The unit a supply row's figure is actually in, taken from its own reported text.

    hh:mm values are converted to decimal hours by parse_measure, so they are 'hours'; a cell
    that says "minutes" stays minutes and gets its own chart rather than being rescaled.
    """
    t = (reported or '').lower()
    if 'hh:mm' in t:
        return 'hours'
    if 'minute' in t:
        return 'minutes'
    if 'interruption' in t:
        return 'interruptions'
    if '%' in t:
        return '%'
    if 'hour' in t:
        return 'hours'
    return SUPPLY_UNIT_FALLBACK.get(key)


def txt(v):
    if v is None:
        return ''
    return re.sub(r'\s+', ' ', str(v)).strip()


def clean(v):
    s = txt(v)
    return None if s.upper() in BLANKS else s


def code_of(full):
    m = re.search(r'\(([^()]+)\)\s*$', full or '')
    return m.group(1).strip() if m else (full or '').strip()


def name_of(full):
    return re.sub(r'\s*\([^()]*\)\s*$', '', full or '').strip() or (full or '').strip()


def standardised_num(value):
    """A plain number for plotting, only when the cell is itself a number or a bare
    number/percentage. Numbers are never pulled out of sentences."""
    if value is None:
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    s = txt(value)
    if not NUM_TEXT.match(s):
        return None
    try:
        return float(s.replace(',', '').rstrip('%'))
    except ValueError:
        return None


# ---------------------------------------------------------------- service
def read_service():
    rows = []
    for path in sorted(glob.glob(SERVICE_GLOB)):
        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
        if 'Tidy data' not in wb.sheetnames:
            raise SystemExit(f'{os.path.basename(path)}: no "Tidy data" sheet')
        it = wb['Tidy data'].iter_rows(values_only=True)
        header = [txt(c) for c in next(it)]
        at = {h: i for i, h in enumerate(header)}
        need = ['state', 'discom', 'financial_year', 'period', 'indicator_group',
                'indicator_name_as_in_file']
        missing = [c for c in need if c not in at]
        if missing:
            raise SystemExit(f'{os.path.basename(path)}: missing {missing}')
        src = os.path.basename(path)

        # Pass 1: collect every row, FY and quarterly alike, keyed by indicator identity.
        bucket = OrderedDict()
        for raw in it:
            if not any(c is not None and txt(c) for c in raw):
                continue
            cell = lambda k: raw[at[k]] if k in at and at[k] < len(raw) else None
            g = lambda k: txt(cell(k))
            state, discom, fy = g('state'), g('discom'), g('financial_year')
            if not (state and discom and fy):
                continue
            sub = clean(cell('sub_type'))
            nm = g('indicator_name_as_in_file')
            key = (state, code_of(discom), fy, g('indicator_group'), nm, sub or '')
            bucket.setdefault(key, {'fy': None, 'q': {}, 'discom': discom, 'src': src})
            period = g('period').upper()
            if period == 'FY':
                bucket[key]['fy'] = {k: cell(k) for k in at}
            elif period in ('Q1', 'Q2', 'Q3', 'Q4'):
                bucket[key]['q'][period] = {k: cell(k) for k in at}
        wb.close()

        # Pass 2: one output row per FY record; quarters fill standard_met_q1..q4.
        for (state, dcode, fy, group, nm, sub), rec in bucket.items():
            fyrow = rec['fy']
            if fyrow is None:
                continue
            get = lambda k: clean(fyrow.get(k))
            indicator = f'{nm} — {sub}' if sub else nm
            # The service sheets put the figure in one column and its unit in another
            # ("100" + "% of cases within time limit"). The master convention is that a
            # percentage cell carries its own "%" (the old sheet wrote "68.8%"), which is
            # what tells the chart layer the unit — so re-attach it when the sheet's own
            # unit column says the figure is a percentage. Nothing is converted.
            std_unit = get('reported_data_standardised_unit') or ''
            std_val = fyrow.get('reported_data_standardised')
            std_text = clean(std_val)
            if std_text is not None and std_unit.strip().startswith('%') and not std_text.endswith('%'):
                std_text = f'{std_text}%'
            qv = {}
            for q in ('Q1', 'Q2', 'Q3', 'Q4'):
                qr = rec['q'].get(q)
                qv[q] = clean(qr.get('standard_met')) if qr else None
            rows.append({
                'state': state,
                'discom_code': dcode,
                'discom_name': name_of(rec['discom']),
                'financial_year': fy,
                'category': get('indicator_category') or 'Quality of Service',
                'indicator_family': group,
                'unit': get('reported_data_standardised_unit') or get('standard_standardised_unit'),
                'indicator': indicator,
                'definition': get('indicator_definition'),
                'standard': get('standard_in_regulation'),
                'reported_data': get('reported_data_as_reported'),
                'standardised_data': std_text,
                '_std_raw': std_text,
                'comparison_possible': get('comparison_possible'),
                'standard_met': get('standard_met'),
                'standard_met_q1': qv['Q1'], 'standard_met_q2': qv['Q2'],
                'standard_met_q3': qv['Q3'], 'standard_met_q4': qv['Q4'],
                'standard_met_detail': None,
                'why_not_comparable': get('if_comparison_not_possible_why'),
                'interpretation': None,
                'documentation': get('documentation_of_standardisation'),
                'source_file': rec['src'],
                'applicable_regulation': get('applicable_regulation'),
                'reported_data_source': get('reported_data_source_file'),
            })
    return rows


# ---------------------------------------------------------------- supply
def parse_measure(token):
    if not token:
        return None
    t = txt(token).rstrip('.').strip()
    m = HHMM.match(t)
    if m:
        return round(int(m.group(1)) + int(m.group(2)) / 60.0, 6)
    m = re.match(r'^(-?[\d,]+(?:\.\d+)?)', t)
    if not m:
        return None
    try:
        return float(m.group(1).replace(',', ''))
    except ValueError:
        return None


def supply_key(name):
    head = re.split(r'[–—-]', name or '', maxsplit=1)[0].strip().upper()
    return head if head in SUPPLY_INDICATORS else (name or '').strip().upper()


def read_supply():
    wb = openpyxl.load_workbook(SUPPLY_SRC, data_only=True)
    ws = wb['Master Sheet']
    raw_rows = list(ws.iter_rows(values_only=True))
    header = [txt(c) for c in raw_rows[0]]
    at = {h: i for i, h in enumerate(header)}
    C = {
        'state': 'State', 'discom': 'DISCOM', 'fy': 'Financial Year',
        'category': 'Indicator Category', 'indicator': 'Indicator Name (with full form)',
        'applicable': 'Applicable? (Y/N)', 'na_why': 'If not applicable, why?',
        'definition': 'Indicator Definition (as per applicable SoP Regulations)',
        'regulation': 'Applicable SoP Regulation(s), including amendments (for the relevant FY)',
        'standard': 'What does the SoP standard specify?',
        'reported': 'Reported Data for the Indicator along with unit (exactly as reported, at original granularity)',
        'annualised': 'Annualised Reported Data (FY value, if not already reported for the entire year)',
        'ann_doc': 'Documentation of Annualisation (with reasoning)',
        'cmp': 'Is comparison between standard and reported data possible? (Y/N/N/A)',
        'met': 'If comparison is possible, was the standard met? (Y/N/N/A, for each applicable assessment period)',
        'why': 'If comparison is not possible, why?',
        'source': 'Sources for Reported Data (document title, reporting period and Google Drive link)',
    }
    missing = [h for h in C.values() if h not in at]
    if missing:
        raise SystemExit(f'Master Sheet missing column(s): {missing}')

    src = os.path.basename(SUPPLY_SRC)
    out = []
    for raw in raw_rows[1:]:
        if not any(c is not None and txt(c) for c in raw):
            continue
        g = lambda k: txt(raw[at[C[k]]]) if at[C[k]] < len(raw) else ''
        state, discom, fy = g('state'), g('discom'), g('fy')
        if not (state and discom and fy):
            continue
        key = supply_key(g('indicator'))
        reported = clean(g('reported'))

        # the FY figure, only where the source states one; quarters are never summed
        value = parse_measure(clean(g('annualised')) or '')
        if value is None and reported:
            ann = ANNUAL_RE.search(reported)
            if ann:
                value = parse_measure(ann.group(1))
            elif not QUARTER_TOKEN.search(reported):
                value = parse_measure(reported)

        met_text = clean(g('met'))
        why = clean(g('why'))
        if txt(g('applicable')).upper() in ('N', 'NO'):
            why = clean(g('na_why')) or why
        out.append({
            'state': state,
            'discom_code': code_of(discom),
            'discom_name': name_of(discom),
            'financial_year': fy,
            'category': clean(g('category')) or 'Quality and Reliability of Supply',
            'indicator_family': key,
            'unit': supply_unit(key, reported),
            'indicator': clean(g('indicator')) or key,
            'definition': clean(g('definition')),
            'standard': clean(g('standard')),
            'reported_data': reported,
            'standardised_data': None if value is None else f'{value:g}',
            '_std_raw': value,
            'comparison_possible': clean(g('cmp')),
            'standard_met': met_text if met_text in ('Y', 'N', 'Yes', 'No') else 'N/A',
            'standard_met_q1': None, 'standard_met_q2': None,
            'standard_met_q3': None, 'standard_met_q4': None,
            'standard_met_detail': met_text,
            'why_not_comparable': why,
            'interpretation': None,
            'documentation': clean(g('ann_doc')),
            'source_file': src,
            'applicable_regulation': clean(g('regulation')),
            'reported_data_source': clean(g('source')),
        })
    return out


def main():
    rows = read_supply() + read_service()

    # state / discom ordering
    present = []
    for r in rows:
        if r['state'] not in present:
            present.append(r['state'])
    state_order = [s for s in PREFERRED_STATES if s in present]
    state_order += [s for s in present if s not in state_order]

    states = {}
    for s in state_order:
        seen = OrderedDict()
        for r in rows:
            if r['state'] == s and r['discom_code'] not in seen:
                seen[r['discom_code']] = r['discom_name']
        states[s] = {'discoms': [{'code': c, 'name': n} for c, n in seen.items()]}

    # families, in first-seen order; ids are generated and unused by the UI
    fam_ids, families = {}, {}
    for r in rows:
        f = r['indicator_family']
        if f not in fam_ids:
            fam_ids[f] = f'F{len(fam_ids) + 1:03d}'
            families[fam_ids[f]] = {'name': f, 'unit': r.get('unit')}

    counters = {}
    final = []
    for r in rows:
        k = (r['discom_code'], r['financial_year'])
        counters[k] = counters.get(k, 0) + 1
        row = {'id': f"{r['discom_code']}-{r['financial_year']}-{counters[k]}"}
        row['indicator_family_id'] = fam_ids[r['indicator_family']]
        for c in COLUMNS:
            if c in ('id', 'indicator_family_id'):
                continue
            row[c] = r.get(c)
        row['standardised_num'] = standardised_num(r.pop('_std_raw', None))
        final.append({c: row.get(c) for c in COLUMNS} | {'standardised_num': row['standardised_num']})

    out = {
        'source': 'December 2026 source workbooks (13 × quality of service, 1 × quality of supply)',
        'columns': COLUMNS,
        'state_order': state_order,
        'states': states,
        'families': families,
        'rows': final,
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=1, ensure_ascii=False)

    plot = sum(1 for r in final if r['standardised_num'] is not None)
    print(json.dumps({
        'rows': len(final),
        'states': len(state_order),
        'discoms': sum(len(v['discoms']) for v in states.values()),
        'families': {fid: v['name'] for fid, v in families.items()},
        'rows_with_plottable_number': plot,
        'written': OUT,
    }, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
