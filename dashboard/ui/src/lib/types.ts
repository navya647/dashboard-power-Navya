export type IndicatorUnit = 'hours' | 'count' | 'pct';

export interface CanonicalIndicatorMeta {
  group: string;
  unit: IndicatorUnit;
}

/** One Urban or Rural figure of an indicator the sheet reports separately, with its own standard and verdict. */
export interface SubtypeRecord {
  value: number | null;
  benchmark: string | null;
  benchmark_meaning: string | null;
  standard_specified: string | null;
  reported_meaning: string | null;
  unit_note: string | null;
  comparison_possible: boolean | null;
  standard_met: boolean | null;
  reason_not_comparable: string | null;
}

export interface IndicatorEntry {
  value: number | null;
  subtypes: Record<string, number | null>;
  /** present only where the sheet gives Urban and Rural as separate rows (Transformer Failure) */
  subtype_records?: { Urban: SubtypeRecord; Rural: SubtypeRecord };
  indicator_meaning: string | null;
  standard_specified: string | null;
  benchmark: string | null;
  benchmark_meaning: string | null;
  reported_meaning: string | null;
  unit_note: string | null;
  comparison_possible: boolean;
  standard_met: boolean | null;
  reason_not_comparable: string | null;
}

export interface Scoring {
  total_indicators: number;
  standards_available_pct: number | null;
  data_reported_pct: number;
  comparable_pct: number | null;
  compliance_pct: number | null;
  composite_score: number;
  grade: 'A' | 'B' | 'C';
  phantom_comparable_count: number;
  indicators_reported: number;
}

export interface YearData {
  regulation: string;
  indicators: Record<string, IndicatorEntry>;
  scoring: Scoring;
}

export interface Discom {
  sheet: string;
  full_name: string;
  short_name: string;
  state: string;
  years: Record<string, YearData>;
}

export interface DiscomsData {
  state_order: string[];
  canonical_indicators: Record<string, CanonicalIndicatorMeta>;
  canonical_order: string[];
  years: string[];
  discoms: Discom[];
}

export interface GeoFeature {
  type: string;
  properties: { st_nm: string };
  geometry: unknown;
}

export interface IndiaGeoJSON {
  type: string;
  features: GeoFeature[];
}

export type MapStatus = 'full' | 'partial' | 'none' | undefined;

/** Whether a state's SERC has published its standards-of-performance regulation online, not
 * what the regulation says, just whether it's findable at all. From ACCESSIBILITY.xlsx's
 * REGULATION sheet. `null` means the source data didn't have a Yes/No answer for this row. */
export interface StateAccessibility {
  state: string;
  regulation_available: boolean | null;
  /** Google Drive copies of the principal regulation / its amendments (cell hyperlinks). */
  regulation_link: string | null;
  /** the link cell's display text (document file names), tidied */
  regulation_label: string | null;
  amendment_link: string | null;
  amendment_label: string | null;
  /** every regulation document with its own direct link, in the links sheet's order */
  regulation_documents: RegulationDocument[];
}

/** Whether a licensee's reported performance data is published on its state SERC's website, and
 * whether that publication is machine-readable (vs. e.g. a scanned PDF). From
 * ACCESSIBILITY.xlsx's REPORTED DATAPERFORMANCE sheet. `machine_readable` is `null` whenever the
 * source marked it "N/A", in practice, whenever `available_on_serc` is false, since a format
 * question doesn't apply to data that isn't published at all. */
export interface DiscomAccessibility {
  discom: string;
  abbreviation: string;
  state: string;
  available_on_serc: boolean | null;
  machine_readable: boolean | null;
  drive_link: string | null;
  /** the SERC web page the data was found on (a cell comment in the source workbook) */
  serc_link: string | null;
  /** one link per financial year of reported data (data/hyperlinks.xlsx), sorted by year; empty
   * when none was found. `scope: 'state'` = a state-level year folder shared by every DISCOM in
   * the state (Madhya Pradesh, Odisha). */
  data_links: ReportedDataLink[];
}

export interface ReportedDataLink {
  /** '2021-22' */
  year: string;
  url: string;
  kind: 'file' | 'folder';
  scope: 'discom' | 'state';
}

/** One regulation document (principal regulation, amendment, consolidated version) as listed in
 * data/hyperlinks.xlsx, `title` and `year` exactly as the sheet gives them. */
export interface RegulationDocument {
  title: string;
  year: string | null;
  url: string;
}

export interface AccessibilitySummary {
  states_total: number;
  states_regulation_available: number;
  discoms_total: number;
  discoms_available_on_serc: number;
  discoms_machine_readable: number;
}

export interface AccessibilityData {
  state_order: string[];
  states: StateAccessibility[];
  discoms: DiscomAccessibility[];
  summary: AccessibilitySummary;
}

/** One raw Standards-of-Performance indicator row, from State specific Indicators.xlsx, the SoP
 * (consumer-service) counterpart to the SAIDI/SAIFI-style Common Indicators dataset. Unlike that
 * dataset, raw indicator names here are too varied (dozens, state-specific, fuse-off calls,
 * meter complaints, billing mistakes...) to normalize into a small canonical set, so they're kept
 * as-is rather than mapped to `canonical_order`. */
export interface SopIndicator {
  type: string | null;
  indicator: string | null;
  meaning: string | null;
  standard_specified: string | null;
  benchmark: number | null;
  benchmark_meaning: string | null;
  reported: number | null;
  reported_meaning: string | null;
  comparison_possible: boolean | null;
  standard_met: boolean | null;
  reason_not_comparable: string | null;
}

export interface SopYearData {
  regulation: string | null;
  indicators: SopIndicator[];
}

export interface SopDiscom {
  sheet: string;
  full_name: string | null;
  short_name: string;
  state: string;
  years: Record<string, SopYearData>;
}

/** A state whose SERC publishes a Standards-of-Performance regulation with named indicators and
 * benchmarks, but for which no licensee reported figures were available to check against them,
 * so no compliance score can be computed. Kept separate from `SopDiscom` rather than folded in
 * with an all-zero score, which would misleadingly read as "failing" rather than "no data". */
export interface SopFramework {
  state: string;
  regulation: string;
  indicators: SopIndicator[];
}

export interface StateSpecificData {
  state_order: string[];
  years: string[];
  discoms: SopDiscom[];
  frameworks: SopFramework[];
}

/** One row of DISCOM_SoP_master.xlsx (sop_master.json, written by extraction_master.py), the
 * single source for the State page. Every field is the cell exactly as Excel displays it (number
 * formats applied, text untouched); `null` only where the cell is blank. `standardised_num` is the
 * one added field: `standardised_data` as a plain number, present only when that cell is itself a
 * number or a bare number/percentage, used for plotting and nothing else. */
export interface MasterRow {
  id: string;
  state: string;
  discom_code: string;
  discom_name: string;
  financial_year: string;
  category: string;
  indicator_family_id: string;
  indicator_family: string;
  unit: string | null;
  indicator: string;
  definition: string | null;
  standard: string | null;
  reported_data: string | null;
  standardised_data: string | null;
  standardised_num: number | null;
  comparison_possible: string | null;
  standard_met: string | null;
  standard_met_q1: string | null;
  standard_met_q2: string | null;
  standard_met_q3: string | null;
  standard_met_q4: string | null;
  standard_met_detail: string | null;
  why_not_comparable: string | null;
  interpretation: string | null;
  documentation: string | null;
  source_file: string | null;
  applicable_regulation: string | null;
  reported_data_source: string | null;
}

export interface MasterData {
  source: string;
  columns: (keyof MasterRow)[];
  /** states in the order they first appear in the sheet */
  state_order: string[];
  states: Record<string, { discoms: { code: string; name: string }[] }>;
  families: Record<string, { name: string; unit: string | null }>;
  rows: MasterRow[];
}

/* ────────────────────────────────────────────────────────────────────────────────────────────
 * The two aspects (December 2026). The site reads two source workbooks and keeps them as two
 * datasets with two shapes, because they answer two different questions and one schema cannot
 * hold both honestly:
 *
 *   service  "All states - tidy data.xlsx"            a measurement dataset: 1,788 figures
 *            -> service.json, extraction_service.py   already standardised to "% of cases
 *                                                     within time limit" against a numeric
 *                                                     standard. Plotted and compared.
 *
 *   supply   "Data_04.12.26_Quality of Supply.xlsm"   an accountability dataset: a complete
 *            -> supply.json, extraction_supply.py     20x5x5 grid in which the chain breaks
 *                                                     before a number exists in 445 of 500
 *                                                     cells. Shown as a chain, never plotted.
 *
 * Both files arrive packed (see lib/packed.ts) and are unpacked in DataContext.
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/** One row of the service workbook: all 30 of its columns verbatim, blanks as null, plus the
 * six mechanical fields extraction_service.py adds. Nothing here is reworded or aggregated. */
export interface ServiceRow {
  /** '<sheet>:<row number>' in the workbook */
  id: string;
  state: string;
  discom: string;
  financial_year: string;
  /** 'FY', 'Q1'–'Q4', or a month ('Apr 2022') — the row's own reporting period */
  period: string;
  indicator_category: string;
  /** one of the sheet's four groups; the only cross-state grouping there is */
  indicator_group: string;
  indicator_name_as_in_file: string;
  /** the urban/rural/LT/"additional information required" split; part of the series identity */
  sub_type: string | null;
  indicator_definition: string | null;
  applicable_regulation: string | null;
  regulation_applicability_note: string | null;
  regulation_clause_page: string | null;
  standard_in_regulation: string | null;
  standard_standardised_value: number | null;
  standard_standardised_unit: string | null;
  reported_data_as_reported: string | number | null;
  reported_data_as_reported_unit: string | null;
  reported_data_source_file: string | null;
  reported_data_source_link: string | null;
  reported_data_location: string | null;
  documentation_of_annualisation: string | null;
  reported_data_standardised: number | null;
  reported_data_standardised_unit: string | null;
  documentation_of_standardisation: string | null;
  /** the sheet's own 'Yes'/'No' */
  comparison_possible: string | null;
  /** the sheet's own 'Yes'/'No'/'N/A' — never re-derived here */
  standard_met: string | null;
  if_comparison_not_possible_why: string | null;
  /** OPTIONAL, publishable: why this record's figure cannot be judged against the standard,
   * written for the public page. Not filled by any extractor yet — the sheet's own
   * `if_comparison_not_possible_why` is internal (it carries working references) and is not
   * used for this. Shown on the state page only when the record has no verdict. */
  no_comparison_reason?: string | null;
  /** OPTIONAL, publishable: a note about the figures themselves (e.g. partial-year coverage),
   * never a calculation or method. Not filled by any extractor yet; nothing shows when empty. */
  notes?: string | null;
  data_type: string | null;
  review_flag: string | null;
  review_note: string | null;
  period_kind: 'FY' | 'Q' | 'M';
  /** sort order inside one year: FY 0, Q1–Q4 1–4, Apr–Mar 1–12 */
  period_index: number;
  /** `reported_data_standardised` when that cell is a number, else null */
  value: number | null;
  /** `standard_standardised_value` when that cell is a number, else null */
  standard_value: number | null;
  /** '<group>|<name>|<sub_type>'; (state, discom, series, year, period) is unique */
  series: string;
}

export interface ServiceData {
  aspect: 'service';
  title: string;
  source: string;
  row_count: number;
  states: string[];
  years: string[];
  groups: string[];
  /** DISCOM codes per state, in sheet order */
  discoms: Record<string, string[]>;
  units: string[];
  rows: ServiceRow[];
}

/** How far the accountability chain got for one supply cell. Each step is read off one named
 * column of the sheet (`stage_column`), never inferred from prose. */
export type SupplyStage = 'not_applicable' | 'not_reported' | 'not_comparable' | 'compared';

/** The verdict colour for a `compared` cell, from the Y and N tokens in the sheet's own
 * "was the standard met?" cell (N/A ignored). The cell's wording is what the page shows;
 * this only picks a colour. */
export type SupplyVerdict = 'met' | 'not_met' | 'mixed' | 'na';

/** One cell of the supply grid: all 23 source columns verbatim plus six mechanical fields. */
export interface SupplyRow {
  id: string;
  state: string;
  /** the name as written, code and all: 'TP Central Odisha Distribution Limited (TPCODL)' */
  discom: string;
  financial_year: string;
  indicator_category: string;
  /** 'SAIDI – System Average Interruption Duration Index' */
  indicator_name: string;
  applicable: string | null;
  not_applicable_why: string | null;
  definition: string | null;
  scope: string | null;
  regulation: string | null;
  regulation_sources: string | null;
  standard_specifies: string | null;
  reporting_mandated: string | null;
  /** exactly as reported, at the source's own granularity; never parsed into a number */
  reported_data: string | number | null;
  reported_sources: string | null;
  annualised: string | null;
  annualisation_note: string | null;
  comparison_possible: string | null;
  /** the sheet's own wording, often per quarter: 'Q1: Y; Q2: N (non-agricultural); …' */
  standard_met: string | null;
  why_not_comparable: string | null;
  regulation_urls: string | null;
  reported_urls: string | null;
  observations: string | null;
  discom_code: string;
  discom_name: string;
  /** 'SAIDI' | 'SAIFI' | 'MAIFI' | 'Voltage Variation' | 'Hours of Supply' */
  indicator: string;
  stage: SupplyStage;
  /** the header that decided `stage`, so the page can cite it */
  stage_column: string;
  verdict: SupplyVerdict;
}

export interface SupplyStageMeta {
  key: SupplyStage;
  label: string;
  column: string;
}

export interface SupplyData {
  aspect: 'supply';
  title: string;
  source: string;
  row_count: number;
  states: string[];
  years: string[];
  indicators: string[];
  discoms: Record<string, { code: string; name: string }[]>;
  stages: SupplyStageMeta[];
  rows: SupplyRow[];
}
