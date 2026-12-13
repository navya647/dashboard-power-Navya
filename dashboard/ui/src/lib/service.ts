import { CATEGORICAL } from './colors';
import type { ServiceData, ServiceRow } from './types';

/** Lookups and series building over the service dataset (service.json, the tidy workbook).
 *
 * This is the aspect the site is allowed to plot: 1,788 of its rows carry a figure the source
 * itself standardised to one unit, almost always "% of cases within time limit". Nothing here
 * aggregates, annualises or averages — a chart point is one row's own figure, and a row with
 * no figure simply isn't drawn. The sheet's verdict columns are read, never recomputed.
 */

export function serviceRowsForState(data: ServiceData | null, state: string): ServiceRow[] {
  return data ? data.rows.filter((r) => r.state === state) : [];
}

export interface ServiceDiscom {
  code: string;
  color: string;
}

/** A state's DISCOMs in sheet order, each with its fixed categorical hue. */
export function serviceDiscoms(data: ServiceData | null, state: string): ServiceDiscom[] {
  return (data?.discoms[state] ?? []).map((code, i) => ({ code, color: CATEGORICAL[i % CATEGORICAL.length] }));
}

/** A series is one indicator as the sheet words it, at one sub-type: the thing a line on the
 * chart follows. `key` is the row's own `series` field. */
export interface ServiceSeries {
  key: string;
  group: string;
  name: string;
  subType: string | null;
  /** the unit its figures are standardised to, when its rows agree on one */
  unit: string | null;
  /** The numeric standard set for the WHOLE YEAR, from the series' own FY rows, or null when
   * the regulation sets none for a year. Deliberately not borrowed from the quarterly rows:
   * 15 Rajasthan series are held to a per-quarter level (90% or 95% each quarter) with no
   * yearly level at all, and drawing that line across an annual chart would be judging a year
   * against a standard written for a quarter. Use `standardIn` for the quarterly strip. */
  standard: number | null;
  /** how the standard is worded as a unit ("% of cases within the time limit") */
  standardUnit: string | null;
  /** DISCOM codes that have at least one row of this series */
  discoms: string[];
  /** financial years in which some DISCOM has a figure */
  yearsWithFigures: string[];
  /** every financial year the series appears in, figure or not */
  years: string[];
  /** periods other than FY the sheet reports this series at ('Q1', 'Apr 2022'…) */
  extraPeriods: string[];
  rows: ServiceRow[];
}

const onlyOne = <T,>(values: Set<T>): T | null => (values.size === 1 ? [...values][0] : null);

/** Every series in `rows`, in the order the sheet first lists them. */
export function seriesIn(rows: ServiceRow[]): ServiceSeries[] {
  const bucket = new Map<string, ServiceRow[]>();
  for (const r of rows) {
    const got = bucket.get(r.series);
    if (got) got.push(r);
    else bucket.set(r.series, [r]);
  }
  return [...bucket.values()].map((group) => {
    const first = group[0];
    const withFigures = group.filter((r) => r.value != null);
    const annual = group.filter((r) => r.period_kind === 'FY');
    return {
      key: first.series,
      group: first.indicator_group,
      name: first.indicator_name_as_in_file,
      subType: first.sub_type,
      unit: onlyOne(new Set(withFigures.map((r) => r.reported_data_standardised_unit).filter(Boolean) as string[])),
      standard: onlyOne(new Set(annual.map((r) => r.standard_value).filter((v): v is number => v != null))),
      standardUnit: onlyOne(new Set(annual.map((r) => r.standard_standardised_unit).filter(Boolean) as string[])),
      discoms: [...new Set(group.map((r) => r.discom))],
      yearsWithFigures: [...new Set(withFigures.map((r) => r.financial_year))].sort(),
      years: [...new Set(group.map((r) => r.financial_year))].sort(),
      extraPeriods: [...new Set(group.filter((r) => r.period_kind !== 'FY').map((r) => r.period))],
      rows: group,
    };
  });
}

/** Internal ordering only, never shown. Which series a state page should open on and how the
 * picker lists them, by how much each can actually show: figures in two or more years with a
 * numeric standard to read them against, then figures in two or more years, then the rest;
 * then the number of years, DISCOMs covered, and whether a standard exists at all. The sheet's
 * own Met/Not met verdicts are deliberately not part of this — ranking by them would put the
 * best-performing series first rather than the best-evidenced one. */
export function seriesStrength(s: ServiceSeries): number {
  const years = s.yearsWithFigures.length;
  const tier = years >= 2 && s.standard != null ? 2 : years >= 2 ? 1 : 0;
  return tier * 10000 + years * 100 + s.discoms.length * 5 + (s.standard != null ? 2 : 0) + (s.unit ? 1 : 0);
}

export function sortSeries(list: ServiceSeries[]): ServiceSeries[] {
  return [...list].sort((a, b) => seriesStrength(b) - seriesStrength(a));
}

/** One DISCOM's figures for a series at one period kind, year by year — a chart line.
 * `points` has one entry per year of `years`, null where that DISCOM has no figure. */
export interface ServiceLine {
  discom: string;
  color: string;
  points: (ServicePoint | null)[];
}

export interface ServicePoint {
  year: string;
  period: string;
  value: number;
  /** the sheet's own verdict for this row: 'Yes' | 'No' | 'N/A' | null */
  met: string | null;
  comparable: boolean;
  row: ServiceRow;
}

/** The FY lines of one series, one per DISCOM that has figures, over `years`. Only rows whose
 * `period` is the whole financial year are used: a quarter is never summed into a year. */
export function annualLines(series: ServiceSeries, years: string[], discoms: ServiceDiscom[]): ServiceLine[] {
  return discoms
    .map(({ code, color }) => {
      const mine = series.rows.filter((r) => r.discom === code && r.period_kind === 'FY');
      const points = years.map((y) => {
        const row = mine.find((r) => r.financial_year === y && r.value != null);
        return row ? pointOf(row) : null;
      });
      return { discom: code, color, points };
    })
    .filter((line) => line.points.some(Boolean));
}

/** The same, within one financial year, across whichever finer periods the sheet reports
 * (Q1–Q4, or the twelve months). Never mixed with the FY figure and never totalled. */
export function periodLines(
  series: ServiceSeries,
  year: string,
  kind: 'Q' | 'M',
  discoms: ServiceDiscom[],
): { periods: string[]; lines: ServiceLine[] } {
  const inYear = series.rows.filter((r) => r.financial_year === year && r.period_kind === kind);
  const periods = [...new Set(inYear.sort((a, b) => a.period_index - b.period_index).map((r) => r.period))];
  const lines = discoms
    .map(({ code, color }) => ({
      discom: code,
      color,
      points: periods.map((p) => {
        const row = inYear.find((r) => r.discom === code && r.period === p && r.value != null);
        return row ? pointOf(row) : null;
      }),
    }))
    .filter((line) => line.points.some(Boolean));
  return { periods, lines };
}

function pointOf(row: ServiceRow): ServicePoint {
  return {
    year: row.financial_year,
    period: row.period,
    value: row.value as number,
    met: row.standard_met,
    comparable: row.comparison_possible === 'Yes',
    row,
  };
}

/** The numeric standard set for one period kind of a series — 'FY' for the year, 'Q' or 'M'
 * for the periods the licensee reported separately. A figure is only ever judged against a
 * standard written for its own period (user rule: never annualise), so each view asks for the
 * one that matches what it is drawing. null where the regulation sets none for that period,
 * or where the series' rows disagree. */
export function standardIn(series: ServiceSeries, kind: 'FY' | 'Q' | 'M'): number | null {
  return onlyOne(new Set(series.rows.filter((r) => r.period_kind === kind).map((r) => r.standard_value).filter((v): v is number => v != null)));
}

/** Which finer period kinds the sheet reports for a series in a given year. */
export function periodKindsIn(series: ServiceSeries, year: string): ('Q' | 'M')[] {
  const kinds = new Set(series.rows.filter((r) => r.financial_year === year).map((r) => r.period_kind));
  return (['Q', 'M'] as const).filter((k) => kinds.has(k));
}

/** A plain count of what a state's service rows hold, for the page header. Counts only, never
 * a score: how many rows, how many carry a figure, how many the sheet could compare, and of
 * those how many it marked met. */
export interface ServiceTally {
  rows: number;
  withFigures: number;
  comparable: number;
  met: number;
  notMet: number;
  discoms: number;
  years: string[];
}

export function serviceTally(rows: ServiceRow[]): ServiceTally {
  return {
    rows: rows.length,
    withFigures: rows.filter((r) => r.value != null).length,
    comparable: rows.filter((r) => r.comparison_possible === 'Yes').length,
    met: rows.filter((r) => r.standard_met === 'Yes').length,
    notMet: rows.filter((r) => r.standard_met === 'No').length,
    discoms: new Set(rows.map((r) => r.discom)).size,
    years: [...new Set(rows.filter((r) => r.value != null).map((r) => r.financial_year))].sort(),
  };
}

/** Whether a state has anything at all in this aspect, and whether any of it is a figure —
 * the two questions the map asks. */
export function serviceHasRows(data: ServiceData | null, state: string): boolean {
  return !!data && data.rows.some((r) => r.state === state);
}

export function serviceHasFigures(data: ServiceData | null, state: string): boolean {
  return !!data && data.rows.some((r) => r.state === state && r.value != null);
}

// ---------------------------------------------------------------------------
// Display helpers (user feedback, 11 Dec 2026). None of these change a stored
// value — they only decide what is shown and whether a line may be drawn.
// ---------------------------------------------------------------------------

/** Regulation clause markers some names are prefixed with: "C(i) Meters: …",
 * "F(IV) Service connections: …", "E(ii) Bills: …". A citation is not part of the
 * indicator's name, so it is dropped from every label. 17 of the 118 names carry one.
 * The sheet's own text is untouched — `indicator_name_as_in_file` still holds it, and
 * the record panel still prints it verbatim. */
const CLAUSE_PREFIX = /^\s*[A-Za-z]{1,3}\s*\(\s*[ivxlcIVXLC\d]+\s*\)\s*[:.\-\u2013]?\s*/;

export function displayName(name: string): string {
  return name.replace(CLAUSE_PREFIX, '').trim() || name.trim();
}

const NAME_MAX = 64;

/** Cut at a word boundary to at most `n` characters, with an ellipsis when anything is cut. */
function wordsUpTo(s: string, n: number): string {
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  const space = cut.lastIndexOf(' ');
  return (space > n * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:/(\u2013\u2014-]+$/, '') + '\u2026';
}

/** Dropdown labels for one group's series: "<name> — <sub-type>", each readable on its own.
 *
 * Eliding everything the options share (the earlier approach) left labels such as "… Rural
 * areas", which say nothing once the list is closed (user review, 13 Dec 2026). Now every label
 * keeps an anchor from the start of the indicator name, and a long name keeps that anchor plus
 * the words that set it apart from its siblings ("New Service connection … requires network
 * expansion"). The sub-type is always kept whole, since it is what separates options that share
 * a name. Nothing is reworded: only cut, at word boundaries, and the full text stays on hover. */
export function optionLabels(series: { key: string; name: string; subType: string | null }[]): { key: string; label: string; full: string }[] {
  const names = [...new Set(series.map((s) => displayName(s.name)))];
  const short = new Map<string, string>();
  for (const n of names) {
    if (n.length <= NAME_MAX) {
      short.set(n, n);
      continue;
    }
    // the longest run this name shares with any other name in the group, at a word boundary
    let p = 0;
    for (const o of names) {
      if (o === n) continue;
      let k = 0;
      while (k < n.length && k < o.length && n[k] === o[k]) k++;
      p = Math.max(p, k);
    }
    while (p > 0 && !/\s/.test(n[p - 1])) p--;
    if (p >= 24) {
      const head = wordsUpTo(n.slice(0, p).trim(), 28).replace(/\u2026$/, '');
      short.set(n, `${head} \u2026 ${wordsUpTo(n.slice(p).trim(), Math.max(24, NAME_MAX - head.length - 3))}`);
    } else {
      short.set(n, wordsUpTo(n, NAME_MAX));
    }
  }
  return series.map((s) => {
    const name = displayName(s.name);
    return {
      key: s.key,
      label: (short.get(name) ?? name) + (s.subType ? ` \u2014 ${s.subType}` : ''),
      full: name + (s.subType ? ` \u2014 ${s.subType}` : ''),
    };
  });
}

/** The benchmarks the same regulation sets for OTHER sub-types of an indicator, for a series
 * that has none of its own. Bihar's "Meter Complaints — All consumers" is the case in point:
 * Regulation 25(1)(g) is a standard for every consumer, but its benchmark is set separately for
 * urban (99%) and rural (98%) areas, so the combined figure has nothing to be read against. That
 * is "a standard with benchmarks for sub-types only", not "no standard specified" (user review,
 * 13 Dec 2026). Siblings are the state's series in the same group whose regulation text is the
 * same clause; each is named by its own sub-type, as written.
 *
 * "The same clause" is the same opening 200 characters of quoted regulation, not identical text:
 * the combined row quotes the whole clause while each sub-type row quotes only its own part of
 * it, so the texts are never equal. Across all 13 states this pairs exactly the one series it was
 * written for (13 Dec 2026); re-check after a data refresh. */
const SAME_CLAUSE = 200;
export function siblingBenchmarks(series: ServiceSeries, all: ServiceSeries[]): { subType: string; standard: number; unit: string | null }[] {
  if (series.standard != null) return [];
  const text = wordedStandard(series);
  if (!text) return [];
  const opening = text.slice(0, SAME_CLAUSE);
  return all
    .filter((s) => {
      if (s.key === series.key || s.group !== series.group || s.standard == null || !s.subType) return false;
      const other = wordedStandard(s);
      return !!other && other.length >= SAME_CLAUSE && other.slice(0, SAME_CLAUSE) === opening;
    })
    .map((s) => ({ subType: s.subType as string, standard: s.standard as number, unit: s.standardUnit }));
}

/** Working references a public sentence must not carry. The first pattern is the site-wide audit
 * in CLAUDE.md; the second catches the compilers' own trail that the audit was not written for
 * (dates something was checked, the previous version, the documents folder, a source tab, a
 * cross-reference to another row). */
const AUDIT = /Review list|project team|Drive:|PDF p\.|\.pdf|\.xlsx?|workbook|the sheet|drive\.google\.com|row \d+|worksheet|compilers/i;
const WORKING = /checked (on )?\d|previous version|source documents|documents folder|\bfolder\b|checksum|Calculations tab|portal report \d|report \d+ \(|\bsee the '|row '|transcrib|entered as|instruction|https?:\/\/|www\.|\.(in|com|org|gov)\b|\.php|\btab\b|columns? "|item \d+/i;

/** A source sentence fit for the public page: shown whole, or not at all. Never trimmed. */
function publishable(text: string | null | undefined): string | null {
  const t = text?.trim();
  if (!t || t.toUpperCase() === 'N/A') return null;
  return AUDIT.test(t) || WORKING.test(t) ? null : t;
}

/** Why this record cannot be read against its benchmark: the sheet's own
 * `if_comparison_not_possible_why`, where that sentence carries no working references (13 of
 * its 49 distinct texts at 13 Dec 2026; the rest name files, review items or folders and stay
 * internal). */
export function noComparisonReason(row: ServiceRow): string | null {
  return publishable(row.if_comparison_not_possible_why);
}

/** A note about the figure itself, from the sheet's own `data_type`: only where it records that
 * the figure covers part of the year ("Reported (part year: Q1 and Q2)"). Method and calculation
 * notes (`review_note`, `documentation_of_annualisation`) are not figure notes and stay off. */
export function figureNote(row: ServiceRow): string | null {
  const t = row.data_type?.trim();
  return t && /^Reported \(part year/i.test(t) ? t : null;
}

/** Two unit phrases describe the same measure. The sheet writes the standard's unit and the
 * reported figure's unit separately and they differ in wording even when they agree
 * ("% of cases within the time limit" / "% of cases within time limit"), so they are compared
 * with articles, bracketed asides and punctuation removed. */
const normUnit = (u: string | null | undefined): string =>
  (u ?? '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(the|a|an|of|in|that|are|is|be)\b/g, ' ')
    .replace(/[^a-z%]+/g, ' ')
    .trim();

/** Whether the standard may be drawn as a line on the figures' own chart.
 *
 * It may not when the two are measured on different bases — a "max 3% of meters in service
 * are defective" ceiling against figures that are "% of cases handled within the time limit"
 * puts a line at 3 under points at ~100 and reads as a failure when it is simply a different
 * quantity. Those are shown as a note instead (user, 11 Dec 2026). With no figures at all
 * there is nothing to contradict, so the standard is drawn on its own. */
export function standardIsComparable(series: ServiceSeries): boolean {
  if (series.standard == null) return false;
  // Nothing is plotted, so the standard stands on its own and can contradict nothing.
  if (!series.yearsWithFigures.length) return true;
  // With figures on the chart, draw the line only where both units are known AND describe the
  // same measure. An unknown unit is not treated as a match: Andhra Pradesh's defective-meter
  // series plots shares near 100 with its unit column blank, against a "max 3% of meters in
  // service" ceiling — assuming agreement there puts a line at 3 under points at ~100.
  if (!series.unit || !series.standardUnit) return false;
  return normUnit(series.standardUnit) === normUnit(series.unit);
}

/** The same test for the standard set per quarter or per month, read from those rows alone (a
 * standard only ever judges its own period): drawn as a line on one year's quarterly chart only
 * when it is a single number in the same unit as that year's quarterly figures. */
export function periodStandardIsComparable(series: ServiceSeries, year: string, kind: 'Q' | 'M'): boolean {
  if (standardIn(series, kind) == null) return false;
  const rows = series.rows.filter((r) => r.period_kind === kind);
  const stdUnit = onlyOne(new Set(rows.map((r) => r.standard_standardised_unit).filter(Boolean) as string[]));
  const figs = rows.filter((r) => r.financial_year === year && r.value != null);
  if (!figs.length) return true;
  const unit = onlyOne(new Set(figs.map((r) => r.reported_data_standardised_unit).filter(Boolean) as string[]));
  if (!unit || !stdUnit) return false;
  return normUnit(stdUnit) === normUnit(unit);
}

/** The standard as the regulation words it, for series whose standard is set in prose with no
 * number attached to this sub-type. Lets the page say "a standard is set, but no numeric
 * benchmark for this sub-type" rather than the flatly wrong "No standard specified". */
export function wordedStandard(series: ServiceSeries): string | null {
  for (const r of series.rows) {
    const s = r.standard_in_regulation;
    if (s && s.trim() && s.trim().toUpperCase() !== 'N/A') return s.trim();
  }
  return null;
}

/** A standard set per quarter with none set for the year. 15 Rajasthan series are like this:
 * the annual chart correctly draws no line, but saying "no standard is specified" alongside a
 * quarterly strip headed "Standard: 90%" reads as a contradiction. */
export function quarterlyOnlyStandard(series: ServiceSeries): number | null {
  return series.standard == null ? standardIn(series, 'Q') : null;
}
