import type { SupplyData, SupplyRow, SupplyStage, SupplyVerdict } from './types';

/** Lookups over the supply dataset (supply.json, the Quality of Supply workbook).
 *
 * There is deliberately no series builder and no figure here. The workbook is a complete
 * 20 x 5 x 5 grid of reliability indicators in which a comparable number exists in 55 of its
 * 500 cells, and only in two states; the other 445 record where the accountability chain
 * stopped. So the page draws the chain, not a trend, and every number stays inside the written
 * record it came with. Everything below is filtering, grouping and counting of the sheet's own
 * answers.
 */

export const STAGE_ORDER: SupplyStage[] = ['not_applicable', 'not_reported', 'not_comparable', 'compared'];

/** One short line per stage, for the matrix legend and the cell tooltips. The wording stays as
 * careful as the source: "no data reported" means none was found recorded for that year, not
 * that the licensee is being accused of failing to report. */
export const STAGE_LABEL: Record<SupplyStage, string> = {
  not_applicable: 'Not in the regulation',
  not_reported: 'No data reported',
  not_comparable: 'Reported, not comparable',
  compared: 'Compared with the standard',
};

export const STAGE_BLURB: Record<SupplyStage, string> = {
  not_applicable: 'The state’s Standards of Performance regulation does not carry this indicator for this year.',
  not_reported: 'The indicator is in the regulation, but no reported data for it was found.',
  not_comparable: 'Data was reported, but it cannot be measured against the standard — usually because the regulation sets no numerical benchmark.',
  compared: 'Reported data and a standard that can be read against each other.',
};

export const VERDICT_LABEL: Record<SupplyVerdict, string> = {
  met: 'Standard met',
  not_met: 'Standard not met',
  mixed: 'Met in some periods, not in others',
  na: 'No verdict recorded',
};

export function supplyRowsForState(data: SupplyData | null, state: string): SupplyRow[] {
  return data ? data.rows.filter((r) => r.state === state) : [];
}

export interface SupplyDiscom {
  code: string;
  name: string;
}

export function supplyDiscoms(data: SupplyData | null, state: string): SupplyDiscom[] {
  return data?.discoms[state] ?? [];
}

/** The grid for one DISCOM: a row per indicator, a cell per year, in the dataset's own order.
 * Every cell exists — the workbook has no gaps — so a missing one is a data error, not a blank. */
export function gridFor(rows: SupplyRow[], discom: string, indicators: string[], years: string[]): (SupplyRow | null)[][] {
  const byKey = new Map(rows.filter((r) => r.discom_code === discom).map((r) => [`${r.indicator}\u0000${r.financial_year}`, r]));
  return indicators.map((ind) => years.map((y) => byKey.get(`${ind}\u0000${y}`) ?? null));
}

/** How many cells sit at each stage, for a set of rows. A count of the sheet's own answers,
 * never weighted and never turned into a score. */
export type StageTally = Record<SupplyStage, number>;

export function stageTally(rows: SupplyRow[]): StageTally {
  const out: StageTally = { not_applicable: 0, not_reported: 0, not_comparable: 0, compared: 0 };
  for (const r of rows) out[r.stage] += 1;
  return out;
}

export function verdictTally(rows: SupplyRow[]): Record<SupplyVerdict, number> {
  const out: Record<SupplyVerdict, number> = { met: 0, not_met: 0, mixed: 0, na: 0 };
  for (const r of rows) if (r.stage === 'compared') out[r.verdict] += 1;
  return out;
}

/** The second axis the sheet records: whether reporting is explicitly required by the
 * regulation at all. Returned as the sheet writes it ('Y' | 'N' | 'N/A'), counted. */
export function mandateTally(rows: SupplyRow[]): { mandated: number; notMandated: number; na: number } {
  let mandated = 0;
  let notMandated = 0;
  let na = 0;
  for (const r of rows) {
    const v = (r.reporting_mandated ?? '').trim().toUpperCase();
    if (v === 'Y') mandated += 1;
    else if (v === 'N') notMandated += 1;
    else na += 1;
  }
  return { mandated, notMandated, na };
}

/** The sheet's per-period compliance cell, split on its own semicolons so each period can be
 * shown on its own line. Verbatim: the split is the only change, and joining the parts back
 * with '; ' gives the cell again. `label` is the 'Q1' style prefix when the part has one. */
export interface MetPart {
  label: string | null;
  text: string;
}

export function metParts(row: SupplyRow): MetPart[] {
  const text = row.standard_met?.trim();
  if (!text || text.toUpperCase() === 'N/A') return [];
  return text
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = /^(Q[1-4]|H[12]|FY)\s*:\s*(.*)$/i.exec(part);
      return m ? { label: m[1].toUpperCase(), text: m[2] } : { label: null, text: part };
    });
}

/** Links out of a cell. The sheet keeps regulation and reported-data web pages in two columns,
 * sometimes several to a cell with labels around them; every http(s) URL is pulled out in the
 * order written, de-duplicated, and nothing else in the cell is changed or dropped — the full
 * text is shown alongside. */
export function urlsIn(text: string | null): string[] {
  if (!text) return [];
  return [...new Set(text.match(/https?:\/\/[^\s,;)"']+/g) ?? [])];
}

/** Whether a state is in this aspect at all, and whether any of its cells got past "nothing
 * reported" — the two questions the map asks of this dataset. */
export function supplyHasRows(data: SupplyData | null, state: string): boolean {
  return !!data && data.rows.some((r) => r.state === state);
}

export function supplyHasReported(data: SupplyData | null, state: string): boolean {
  return !!data && data.rows.some((r) => r.state === state && (r.stage === 'not_comparable' || r.stage === 'compared'));
}

/** Indicators a state's regulation never carries in any year, named for the page's summary
 * line — the sheet's most common finding and the one worth saying out loud. */
export function indicatorsNotInRegulation(rows: SupplyRow[], indicators: string[]): string[] {
  return indicators.filter((ind) => {
    const mine = rows.filter((r) => r.indicator === ind);
    return mine.length > 0 && mine.every((r) => r.stage === 'not_applicable');
  });
}
