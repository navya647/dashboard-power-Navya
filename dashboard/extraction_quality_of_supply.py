"""Extract data/Data_04.12.26_Quality of Supply_Navya.xlsm into ui/public/data/discoms2.json.

Replaces the old extraction_common.py (Common Indicators.xlsx, now deleted). That workbook had
one sheet per DISCOM with repeated per-year blocks; this one is a single flat "Master Sheet",
one row per (DISCOM, financial year, indicator) — 500 rows, 20 DISCOMs, 7 states, 5 FYs,
5 indicators, a complete rectangular grid.

NO SCORE IS COMPUTED. The old pipeline derived a weighted composite score and an A/B/C grade
per DISCOM/year; that has been removed (nothing in the UI ever read it, and this workbook could
not support it — only 55 of 500 rows are marked comparable at all).

Reported values arrive in three shapes in a single column, all preserved verbatim in
`reported_meaning`:
  1. plain annual  -> "9304 minutes"                      -> value = 9304, unit_note = "minutes"
  2. per-quarter   -> "Q1: 326.66; Q2: 302.82; ... minutes" -> subtypes = {Q1:..., Q2:...}, value = None
  3. narrative     -> "Annual SoP report: LV - 8,617 samples, NIL deviations; ..." -> value = None

Case 2 is deliberately NOT summed into an annual figure. The workbook's own "Annualised Reported
Data" column is N/A on all 500 rows, i.e. the project team has not annualised these, and
inventing the arithmetic here would be exactly the derived calculation CLAUDE.md forbids without
explicit sign-off. The quarterly numbers are kept in `subtypes` so the decision stays open.
"""
import json
import re
import openpyxl

SRC = 'data/Data_04.12.26_Quality of Supply_Navya.xlsm'
OUT = ['ui/public/data/discoms2.json', 'data/discoms2.json']

# Column headers are long sentences in this workbook; map them to short internal keys by exact
# header text so a reordered column can never silently shift the data.
COLS = {
    'state': 'State',
    'discom': 'DISCOM',
    'fy': 'Financial Year',
    'category': 'Indicator Category',
    'indicator': 'Indicator Name (with full form)',
    'applicable': 'Applicable? (Y/N)',
    'not_applicable_why': 'If not applicable, why?',
    'definition': 'Indicator Definition (as per applicable SoP Regulations)',
    'scope': 'Scope',
    'regulation': 'Applicable SoP Regulation(s), including amendments (for the relevant FY)',
    'standard': 'What does the SoP standard specify?',
    'reporting_mandated': 'Is reporting explicitly mandated under the SoP Regulations? (Y/N/N/A)',
    'reported': 'Reported Data for the Indicator along with unit (exactly as reported, at original granularity)',
    'annualised': 'Annualised Reported Data (FY value, if not already reported for the entire year)',
    'comparison_possible': 'Is comparison between standard and reported data possible? (Y/N/N/A)',
    'standard_met': 'If comparison is possible, was the standard met? (Y/N/N/A, for each applicable assessment period)',
    'why_not_comparable': 'If comparison is not possible, why?',
    'observations': 'Additional Observations',
}

# The workbook spells each indicator as "SAIDI - System Average Interruption Duration Index";
# the app keys on the short form. `group`/`unit` mirror the old canonical_indicators metadata.
# 'unit' here only drives whether the UI appends a "%" suffix (see unifiedIndicators.ts) — the
# real unit always travels with the value text in reported_meaning/unit_note, because this
# workbook reports SAIDI in MINUTES, not hours.
INDICATORS = {
    'SAIDI': {'group': 'Reliability', 'unit': 'hours'},
    'SAIFI': {'group': 'Reliability', 'unit': 'count'},
    'MAIFI': {'group': 'Reliability', 'unit': 'count'},
    'VOLTAGE VARIATION': {'group': 'Power Quality', 'unit': 'pct'},
    'HOURS OF SUPPLY': {'group': 'Reliability', 'unit': 'hours'},
}
CANONICAL_ORDER = ['SAIDI', 'SAIFI', 'MAIFI', 'VOLTAGE VARIATION', 'HOURS OF SUPPLY']

# State display order: the 12 from the previous dataset first (so the map/sidebar ordering the
# team is used to is preserved), then anything new appended in first-seen order.
PREFERRED_STATE_ORDER = [
    'Maharashtra', 'Gujarat', 'Rajasthan', 'Madhya Pradesh', 'Odisha', 'Telangana',
    'Karnataka', 'Tamil Nadu', 'Bihar', 'West Bengal', 'Uttar Pradesh', 'Andhra Pradesh',
]

BLANKS = {'', 'N/A', 'NA', 'NIL', '-', '--', 'NOT APPLICABLE', 'NONE'}
LEADING_NUM_RE = re.compile(r'^\s*(-?[\d,]+(?:\.\d+)?)\s*(.*)$', re.S)
# Gujarat's licensees report SAIDI as hh:mm ("Q1: 14:05" = 14 h 05 m). Reading that as the
# decimal 14.05 is precisely the error the workbook itself flags one licensee for making
# ("Annual: 2.14 (as reported; inconsistent with the underlying figures)"), so hh:mm is detected
# and converted to decimal hours, with the conversion recorded in unit_note.
# Anchored at the start but NOT to end-of-string: a quarter token routinely carries its unit
# after the figure ("07:31 (hh:mm)"), and requiring a full match there silently degrades 07:31
# to the leading integer 7.
HHMM_RE = re.compile(r'^(\d{1,3}):([0-5]\d)(?!\d)')
QUARTER_TOKEN_RE = re.compile(r'\bQ([1-4])\s*:\s*([^;]+?)(?=\s*;|\s*\.\s|$)')
# Several rows state the licensee's own annual figure inline after the monthly/quarterly
# breakdown ("... Annual (annual SoP report): 06:20 (hh:mm)."). That is a reported value, not a
# derivation, so it is used as the FY figure wherever it appears.
ANNUAL_RE = re.compile(r'\bAnnual\b[^:]*:\s*(\d{1,3}:[0-5]\d|-?[\d,]+(?:\.\d+)?)')
TRAILING_UNIT_RE = re.compile(r'\(([^()]*)\)\s*\.?\s*$')


def txt(v):
    """Cell -> trimmed string, or '' for blanks. Never returns None, so callers can use `or`."""
    if v is None:
        return ''
    return re.sub(r'\s+', ' ', str(v)).strip()


def clean(v):
    """Cell -> string, or None when the source means 'nothing here'."""
    s = txt(v)
    return None if s.upper() in BLANKS else s


def parse_measure(token):
    """One reported figure -> (number, 'hh:mm' if it was a clock value else None).

    '14:05' -> (14.0833, 'hh:mm');  '4.61' -> (4.61, None);  '9,304 minutes' -> (9304.0, None).
    """
    if not token:
        return None, None
    t = token.strip().rstrip('.').strip()
    m = HHMM_RE.match(t)
    if m:
        return int(m.group(1)) + int(m.group(2)) / 60.0, 'hh:mm'
    m = LEADING_NUM_RE.match(t)
    if not m:
        return None, None
    try:
        return float(m.group(1).replace(',', '')), None
    except ValueError:
        return None, None


def unit_of(raw, was_hhmm):
    """Best-effort unit label for a reported value, or None when it can't be read confidently.

    The full source text always survives in `reported_meaning`, so declining to guess here only
    omits a short label — it never loses information.
    """
    if was_hhmm:
        return 'hours (converted from hh:mm)'
    if not raw:
        return None
    m = TRAILING_UNIT_RE.search(raw)
    if m and m.group(1).strip() and not re.search(r'\d', m.group(1)):
        return m.group(1).strip()
    m = LEADING_NUM_RE.match(raw)
    if m:
        tail = m.group(2).strip().rstrip('.')
        if tail and len(tail) <= 40 and not re.search(r'[;:]', tail):
            return tail
    return None


def yn(s):
    """'Y'/'Yes' -> True, 'N'/'No' -> False, anything else (N/A, blank) -> None."""
    if not s:
        return None
    u = s.strip().upper()
    if u in ('Y', 'YES'):
        return True
    if u in ('N', 'NO'):
        return False
    return None


def parse_standard_met(s):
    """Collapse the compound per-period compliance text to a boolean, conservatively.

    The source writes plain 'Y'/'N' on some rows and a per-quarter string on others, sometimes
    carrying an explicit caveat:
        "Q1: Y; Q2: Y; Q3: Y; Q4: Y"
        "Q1: Y (assuming hours); Q2: Y (assuming hours); ..."
        "Q1: N/A (regulatory transition); Q2: Y; Q3: Y; Q4: Y"
    True only when every stated period is a bare Y with no parenthetical qualification; False if
    any period is N. Everything else -> None, so a caveated or mixed verdict is never flattened
    into a clean pass. The verbatim string is always kept in `standard_met_detail`.
    """
    if not s:
        return None
    direct = yn(s)
    if direct is not None:
        return direct
    verdicts = re.findall(r'\bQ[1-4]\s*:\s*([^;]+)', s)
    if not verdicts:
        return None
    seen = []
    for v in verdicts:
        v = v.strip()
        if '(' in v:                      # any qualification -> not a clean verdict
            return None
        u = v.upper().rstrip('.').strip()
        if u in ('N', 'NO'):
            return False
        if u in ('Y', 'YES'):
            seen.append(True)
        else:
            return None                   # N/A or anything unrecognised
    return True if seen else None


def short_name(full):
    """'TP Central Odisha Distribution Limited (TPCODL)' -> 'TPCODL'; else the full string."""
    m = re.search(r'\(([^()]+)\)\s*$', full)
    return m.group(1).strip() if m else full


def indicator_key(name):
    """'SAIDI - System Average Interruption Duration Index' -> 'SAIDI'."""
    head = re.split(r'[–—-]', name, maxsplit=1)[0].strip().upper()
    return head if head in INDICATORS else name.strip().upper()


def main():
    wb = openpyxl.load_workbook(SRC, data_only=True)
    ws = wb['Master Sheet']
    rows = list(ws.iter_rows(values_only=True))
    header = [txt(c) for c in rows[0]]

    missing = [h for h in COLS.values() if h not in header]
    if missing:
        raise SystemExit(f'Master Sheet is missing expected column(s): {missing}')
    at = {key: header.index(h) for key, h in COLS.items()}

    discoms = {}          # (state, short) -> record
    years = set()
    order = []

    for raw in rows[1:]:
        if not any(c is not None and txt(c) for c in raw):
            continue
        get = lambda k: txt(raw[at[k]]) if at[k] < len(raw) else ''

        state, discom_full, fy = get('state'), get('discom'), get('fy')
        if not (state and discom_full and fy):
            continue
        years.add(fy)
        key = indicator_key(get('indicator'))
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
        year_block = discoms[ident]['years'].setdefault(
            fy, {'regulation': clean(get('regulation')) or '', 'indicators': {}})
        if not year_block['regulation']:
            year_block['regulation'] = clean(get('regulation')) or ''

        applicable = yn(get('applicable'))
        reported_raw = clean(get('reported'))
        annualised_raw = clean(get('annualised'))

        # Three shapes, in priority order, none of them derived:
        #   1. the workbook's own "Annualised Reported Data" column (always N/A today),
        #   2. an annual figure the licensee states inline inside the reported text,
        #   3. a cell that is simply "<number> <unit>".
        # A per-quarter cell with no stated annual figure yields no FY value at all — the four
        # quarters are kept in `subtypes` and nothing is summed (see module docstring).
        value, was_hhmm = parse_measure(annualised_raw or '')
        subtypes = {}

        if reported_raw:
            quarters = QUARTER_TOKEN_RE.findall(reported_raw)
            for q, token in quarters:
                qv, qh = parse_measure(token)
                subtypes[f'Q{q}'] = qv
                was_hhmm = was_hhmm or bool(qh)

            if value is None:
                annual = ANNUAL_RE.search(reported_raw)
                if annual:
                    value, ah = parse_measure(annual.group(1))
                    was_hhmm = was_hhmm or bool(ah)
                elif not quarters:
                    value, ph = parse_measure(reported_raw)
                    was_hhmm = was_hhmm or bool(ph)

        unit_note = unit_of(reported_raw, was_hhmm)
        if not subtypes:
            subtypes = {'default': value}

        reason = clean(get('why_not_comparable'))
        if applicable is False:
            reason = clean(get('not_applicable_why')) or reason

        met_text = clean(get('standard_met'))
        year_block['indicators'][key] = {
            'value': value,
            'subtypes': subtypes,
            'indicator_meaning': clean(get('definition')),
            'standard_specified': clean(get('standard')),
            'benchmark': None,            # this workbook states standards in prose, not as a number
            'benchmark_meaning': clean(get('scope')),
            'reported_meaning': reported_raw,
            'unit_note': unit_note,
            'comparison_possible': yn(get('comparison_possible')) is True,
            'standard_met': parse_standard_met(met_text),
            'standard_met_detail': met_text,
            'reason_not_comparable': reason,
            'applicable': applicable,
            'reporting_mandated': yn(get('reporting_mandated')),
            'observations': clean(get('observations')),
        }

    years_desc = sorted(years, reverse=True)
    present = {s for s, _ in order}
    state_order = [s for s in PREFERRED_STATE_ORDER if s in present]
    state_order += [s for s, _ in order if s not in state_order]

    rank = {s: i for i, s in enumerate(state_order)}
    ordered = sorted(order, key=lambda k: (rank[k[0]], k[1]))

    out = {
        'state_order': state_order,
        'canonical_indicators': {k: INDICATORS[k] for k in CANONICAL_ORDER},
        'canonical_order': CANONICAL_ORDER,
        'years': years_desc,
        'discoms': [discoms[k] for k in ordered],
    }

    for path in OUT:
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(out, f, indent=2, ensure_ascii=False)

    plottable = sum(
        1
        for d in out['discoms']
        for y in d['years'].values()
        for i in y['indicators'].values()
        if i['value'] is not None
    )
    quarterly = sum(
        1
        for d in out['discoms']
        for y in d['years'].values()
        for i in y['indicators'].values()
        if 'Q1' in i['subtypes']
    )
    print(json.dumps({
        'states': len(state_order),
        'discoms': len(out['discoms']),
        'years': years_desc,
        'indicators': CANONICAL_ORDER,
        'indicator_rows': sum(len(y['indicators']) for d in out['discoms'] for y in d['years'].values()),
        'with_annual_value': plottable,
        'with_quarterly_subtypes': quarterly,
        'written': OUT,
    }, indent=2))


if __name__ == '__main__':
    main()
