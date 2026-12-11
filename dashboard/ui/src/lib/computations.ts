import { CATEGORICAL, MAP_STATUS } from './colors';
import { serviceHasFigures, serviceHasRows } from './service';
import { supplyHasReported, supplyHasRows } from './supply';
import type { AccessibilityData, DiscomAccessibility, ServiceData, SupplyData } from './types';

/** Color assigned to a state currently in the comparison set, by selection order (null if not selected). */
export function compareColor(compareSet: string[], name: string): string | null {
  const idx = compareSet.indexOf(name);
  return idx === -1 ? null : CATEGORICAL[idx % CATEGORICAL.length];
}

/** What a state has in each of the two aspects, asked separately and never merged. The two
 * datasets cover different states (service 13, supply 7), so "is this state tracked" has two
 * answers, and the state page shows only the aspects the state actually has.
 *
 *   'none'      the dataset has no row for the state
 *   'listed'    it has rows, but nothing that counts as reported data
 *   'reported'  it has at least one reported figure (service) or reported cell (supply) */
export type AspectStatus = 'none' | 'listed' | 'reported';

export interface StateAspects {
  service: AspectStatus;
  supply: AspectStatus;
}

export function stateAspects(service: ServiceData | null, supply: SupplyData | null, state: string): StateAspects {
  return {
    service: serviceHasFigures(service, state) ? 'reported' : serviceHasRows(service, state) ? 'listed' : 'none',
    supply: supplyHasReported(supply, state) ? 'reported' : supplyHasRows(supply, state) ? 'listed' : 'none',
  };
}

/** Whether either dataset carries this state at all — gates whether the map shows it as
 * anything but "Coming soon". */
export function stateIsTracked(service: ServiceData | null, supply: SupplyData | null, state: string): boolean {
  const a = stateAspects(service, supply, state);
  return a.service !== 'none' || a.supply !== 'none';
}

/** Whether either dataset carries reported data for this state. */
export function stateHasReportedData(service: ServiceData | null, supply: SupplyData | null, state: string): boolean {
  const a = stateAspects(service, supply, state);
  return a.service === 'reported' || a.supply === 'reported';
}

/** The financial years in which the state has a reported service figure or a reported supply
 * cell, across both datasets. */
export function stateReportedYears(service: ServiceData | null, supply: SupplyData | null, state: string): string[] {
  const years = new Set<string>();
  for (const r of service?.rows ?? []) if (r.state === state && r.value != null) years.add(r.financial_year);
  for (const r of supply?.rows ?? []) {
    if (r.state === state && (r.stage === 'not_comparable' || r.stage === 'compared')) years.add(r.financial_year);
  }
  return [...years].sort();
}

export type StateMapStatus = 'tracked' | 'no-data' | 'idle';

/** The one wording for each map status, the home map legend and the state search list (visible
 * swatch labels and screen-reader text) both read from here so they can never drift apart. */
export const MAP_STATUS_LABEL: Record<StateMapStatus, string> = {
  tracked: 'Tracked, Data Reported',
  'no-data': 'Tracked, Data Not Reported',
  idle: 'Coming soon',
};

const statusCache = new WeakMap<ServiceData, Map<string, StateMapStatus>>();

/** Three-way map status for a state, over both datasets: 'idle' (in neither, "Coming soon",
 * not clickable), 'no-data' (in one or both but with nothing reported — still clickable, its
 * standards and the sheets' notes are real content), 'tracked' (something is reported).
 *
 * Cached per service dataset: the map asks for every state on every render, and the scan is
 * over ~3,900 rows. */
export function stateMapStatus(service: ServiceData | null, supply: SupplyData | null, state: string): StateMapStatus {
  if (!service && !supply) return 'idle';
  let byState = service ? statusCache.get(service) : undefined;
  if (!byState) {
    byState = new Map<string, StateMapStatus>();
    for (const r of service?.rows ?? []) {
      if (r.value != null) byState.set(r.state, 'tracked');
      else if (!byState.has(r.state)) byState.set(r.state, 'no-data');
    }
    for (const r of supply?.rows ?? []) {
      if (r.stage === 'not_comparable' || r.stage === 'compared') byState.set(r.state, 'tracked');
      else if (!byState.has(r.state)) byState.set(r.state, 'no-data');
    }
    if (service) statusCache.set(service, byState);
  }
  return byState.get(state) ?? 'idle';
}

/** Map fill by status, a muted terracotta/clay for states with reported data, a lighter tint of
 * that same clay for states entirely outside ACPET's tracked scope, and an off-white for
 * tracked states still awaiting reported data. */
export function stateFillColor(status: StateMapStatus): string {
  if (status === 'tracked') return MAP_STATUS.tracked;
  if (status === 'no-data') return MAP_STATUS.noData;
  return MAP_STATUS.idle;
}

/** One state's direct aggregation of its licensees' accessibility booleans, a count/percentage
 * summary, never a weighted or composite score. `publishedPct`/`machineReadablePct` are `null`
 * only when the state has zero tracked licensees to divide by. */
export interface StateAccessibilityCoverage {
  state: string;
  regulationAvailable: boolean | null;
  licenseeCount: number;
  publishedCount: number;
  machineReadableCount: number;
  publishedPct: number | null;
  machineReadablePct: number | null;
}

/** The single source of truth for a DISCOM's *displayed* machine-readability, never
 * independently "not machine-readable" when performance data was never published at all, since
 * machine readability is only a meaningful question once something has actually been published.
 * Today's workbook always leaves `machine_readable` null/blank for an unpublished row (see
 * `extraction_accessibility.py`'s `to_bool()`), but nothing in the type system enforces that
 * convention, every place this page shows or filters on machine-readability derives it from this
 * function (which forces `null` whenever `available_on_serc` isn't `true`) rather than trusting
 * `d.machine_readable` directly, so a future data-entry mistake (e.g. `available_on_serc: false,
 * machine_readable: true`) can never surface as a contradictory or misleading status. */
export function machineReadableDisplayStatus(d: DiscomAccessibility): boolean | null {
  return d.available_on_serc === true ? d.machine_readable : null;
}

/** A DISCOM has an accessibility gap when its performance data isn't published at all, OR is
 * published but not machine-readable, an unpublished DISCOM is never counted as a *second*,
 * separate "not machine-readable" gap. */
export function hasAccessibilityGap(d: DiscomAccessibility): boolean {
  return d.available_on_serc !== true || machineReadableDisplayStatus(d) !== true;
}

export function accessibilityByState(accessibility: AccessibilityData): StateAccessibilityCoverage[] {
  const regByState = new Map(accessibility.states.map((s) => [s.state, s.regulation_available]));
  return accessibility.state_order.map((state) => {
    const group = accessibility.discoms.filter((d) => d.state === state);
    const publishedCount = group.filter((d) => d.available_on_serc === true).length;
    const machineReadableCount = group.filter((d) => machineReadableDisplayStatus(d) === true).length;
    return {
      state,
      regulationAvailable: regByState.get(state) ?? null,
      licenseeCount: group.length,
      publishedCount,
      machineReadableCount,
      publishedPct: group.length ? Math.round((100 * publishedCount) / group.length) : null,
      machineReadablePct: group.length ? Math.round((100 * machineReadableCount) / group.length) : null,
    };
  });
}

/** Sorted for the jurisdiction comparison chart only (machine-readable % desc, then published %
 * desc, then jurisdiction name as a deterministic final tie-break), every other view (grid,
 * small-multiples, matrix) keeps `state_order` so it stays directly comparable to the source
 * workbook. */
export function sortStatesForComparison(coverage: StateAccessibilityCoverage[]): StateAccessibilityCoverage[] {
  return [...coverage].sort((a, b) => {
    const machineDelta = (b.machineReadablePct ?? -1) - (a.machineReadablePct ?? -1);
    if (machineDelta !== 0) return machineDelta;
    const publishedDelta = (b.publishedPct ?? -1) - (a.publishedPct ?? -1);
    if (publishedDelta !== 0) return publishedDelta;
    return a.state.localeCompare(b.state);
  });
}

/** Direct counts of where accessibility breaks down across every tracked DISCOM, never a
 * derived score. */
export interface AccessibilityGaps {
  notPublished: number;
  publishedNotMachineReadable: number;
}

export function accessibilityGaps(accessibility: AccessibilityData): AccessibilityGaps {
  return {
    notPublished: accessibility.discoms.filter((d) => d.available_on_serc !== true).length,
    publishedNotMachineReadable: accessibility.discoms.filter((d) => d.available_on_serc === true && machineReadableDisplayStatus(d) !== true).length,
  };
}

export function accessibilityGapCount(accessibility: AccessibilityData): number {
  return accessibility.discoms.filter(hasAccessibilityGap).length;
}
