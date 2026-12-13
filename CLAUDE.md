# ACPET DISCOM Performance Dashboard

Next.js (App Router, static export) dashboard of Indian electricity distribution
licensees' (DISCOMs') regulatory performance, built from data extracted out of Excel
workbooks. Root repo has the extraction pipeline; the app lives in `dashboard/ui`.

Ignore `dashboard/PROJECT_EXPLANATION.md` and `dashboard/_archive_old_ui/` — they
describe a deleted single-file HTML prototype (`extraction3.py` → `dash.json`), not
this app.

## Pipeline: two workbooks → two datasets → two representations

**Since 11 Dec 2026 the site carries its two source workbooks as two separate datasets,
with two different shapes and two different kinds of page** (user, 11 Dec 2026: "the tidy
data and navya's data are expressing two different aspects so the data has to be
represented in two different ways"). The October build, which merged both into one
`sop_master.json` keyed like the old sheet, is superseded. Do not merge them again.

| Aspect | Workbook | Script → output | Shape | Representation |
|---|---|---|---|---|
| **Service** — "did the licensee do it inside the time the rule gives?" | `data/All states - tidy data.xlsx` (13 state sheets, 30 columns, 3,416 rows) | `extraction_service.py` → `ui/public/data/service.json` | tidy: one row per state × DISCOM × FY × period × indicator × sub_type | **measurement** — trend charts, a dotted standard line, verdicts (`ServiceLens.tsx`) |
| **Supply** — "is there a rule at all, and did anyone report against it?" | `data/Data_04.12.26_Quality of Supply_Navya.xlsm` (`Master Sheet`, 23 columns, 500 rows) | `extraction_supply.py` → `ui/public/data/supply.json` | a complete 20 DISCOM × 5 FY × 5 indicator grid, no gaps | **accountability chain** — a stage matrix and the written record, never a chart (`SupplyLens.tsx`) |

Accessibility is unchanged: `ACCESSIBILITY.xlsx` + `hyperlinks.xlsx` →
`extraction_accessibility.py` → `accessibility.json` → `AccessibilityView.tsx`.

### Why the two are represented differently

The service workbook has already standardised 1,788 of its rows to one comparable unit
("% of cases within time limit") against a numeric standard of 90/95/98/99/99.5/100. That
is plottable, so it is plotted.

The supply workbook is mostly a record of where the chain breaks: of its 500 cells,
**101** have no such indicator in the state's regulation, **184** have one but nothing
reported, **160** have reported data but no numerical benchmark to read it against, and
**55** — in Rajasthan and Gujarat only — can be compared. The 211 figures that exist are
written in whatever the source used ("9304 minutes"; "Q1: 2.71 … (hours/consumer assumed;
unit not printed)"; "LV – 2,300 samples, NIL deviations"). **Never put these on one axis**
and never chart them: doing so manufactures a comparability the workbook spends its text
denying. The chain, and the record behind each cell, is the finding.

### Rules carried over, still binding

- **Show the sheets exactly as written: no imputation, no reinterpretation, no
  reconciling.** Both extractors copy every source column verbatim, blank → null, and add
  only mechanical fields that are each traceable to one named column.
- **Never annualise, sum, average or convert.** Quarterly and monthly service rows are
  published beside the FY rows and shown apart from them ("Within the year, as reported");
  a quarter is never added into a year. The supply sheet's own "Annualised" column is N/A
  on all 500 rows and is left that way.
- **No benchmark → verdict is N/A, never "Not met."** A service series with figures but no
  numeric standard (all of Gujarat, Maharashtra, Odisha, Telangana) draws hollow points and
  no verdict.
- **Never invent a scoring formula or composite metric.** Every number on the two aspect
  pages is a count of the sheets' own answers. The supply `stage` is a categorisation of
  three Y/N columns, not a score, and each cell cites the column that decided it
  (`stage_column`).
- Figures in a different unit are held back from a shared chart and named, never converted
  (e.g. Andhra Pradesh reports "consumers eligible for automatic compensation (number)",
  not a share, so it is listed under the Quick comparison chart rather than drawn on it).
- **A standard only ever judges its own period** (user, 11 Dec 2026, and the standing "never
  annualise" rule). `standard` on a `ServiceSeries` comes from its FY rows alone, and
  `standardIn(series, kind)` gives the quarterly or monthly one. 15 Rajasthan series are held
  to a per-quarter level (90% / 95% each quarter) with no yearly level at all: their annual
  chart draws no standard line and no verdict; their chart opens on the latest year's quarters
  (drill-down inside the chart: click a year's point, or a year button; "Yearly view" goes back),
  which carry both. Never borrow a standard across periods to fill a gap.
- **Standard vs benchmark** (user review, 13 Dec 2026): the *standard* is the rule the regulation
  writes; the *benchmark* is the numeric level (99%). The service page says "Benchmark: 99%", and
  a series with a standard but no benchmark of its own is never labelled "No standard specified".
  Where the same clause sets benchmarks only for other sub-types (Bihar "Meter Complaints — All
  consumers": urban 99% / rural 98%), `siblingBenchmarks()` names them.

### This is a public-facing dashboard (user, 11 Dec 2026)

Three rules, and they bind every page:

1. **Everything shown is the source's own content.** Indicator names, definitions, standards,
   figures and verdicts appear as the sheets write them. Do not paraphrase, summarise or
   "improve" a source sentence — show it whole or not at all.
2. **Invent no statistics.** The service view carries no derived counts at all; counting rows
   of a spreadsheet is not a finding about a licensee. The supply chain tallies stay because
   they *are* the content — each is a straight count of one of the sheet's own Y/N columns.
3. **No internal working material.** Clause-and-page references, source file names, Drive
   paths, in-document locations, standardisation and annualisation notes, review notes,
   "workbook", "the sheet", row numbers and compiler commentary are all internal.

What that leaves on each page was decided by auditing every column for working references,
not by guessing. **Service** shows eight of the sheet's 30 columns, the ones with zero
working references: the figure and its unit, the reported value, the standard as written, the
standardised standard, the definition and the regulation in force. Excluded as internal:
`regulation_clause_page` (100% of rows carry references), `reported_data_location` (100%),
`reported_data_source_file` (98%), `review_note` (97%), `if_comparison_not_possible_why`
(90%), `regulation_applicability_note` (67%), `documentation_of_standardisation` (44%),
`documentation_of_annualisation` (12%), and `reported_data_source_link` (1,807 of 1,828 are
the project's own Drive folder).
**Exception, 13 Dec 2026 (user review: "pull … the comparison not possible column" from the
pipeline):** `if_comparison_not_possible_why` is shown in the record panel's "Why no comparison is
possible" box, *whole or not at all*, only where the sentence passes both the audit regex below and
a stricter screen for the compilers' trail (`publishable()` in `lib/service.ts`): 13 of its 49
distinct texts. The "Note" box shows `data_type` only when it records a part-year figure
("Reported (part year: Q1 and Q2)"). `review_note` stays internal: even its 8 texts that pass the
screen are calculation notes. **Supply** shows every column except `Additional
Observations`, which is the one field there that carries document locations (192 of 399 rows
name a PDF page, worksheet row or file; 62 paste raw URLs mid-sentence) — every other supply
column audits clean. `Annualised` / `Documentation of Annualisation` are blank on all 500
rows and are not rendered.

Re-run that audit after any data refresh: a Playwright pass over every page, opening the
detail panels, matching `/Review list|project team|Drive:|PDF p\.|\.pdf|\.xlsx?|workbook|the
sheet|drive\.google\.com|row \d+|worksheet|compilers/i` against the rendered text. It must
come back with no hits. If a newly-clean column is wanted on the page, check it the same way
first.
- One deliberate non-blank: the single supply reported-data cell holding `-` is a dash the
  published OERC report itself prints (its why-not-comparable cell says so), so it counts
  as reported, not as nothing. Only empty cells and the sheet's own `N/A` are blanks.

### Running the pipeline

```
cd dashboard
python extraction_service.py && python verify_service.py   # must exit 0
python extraction_supply.py  && python verify_supply.py    # must exit 0
```

Each `verify_*.py` is written against the workbook, not against its extractor: it locates
columns by its own header list, re-reads every cell in a second pass, unpacks the JSON and
diffs all 30 (service) / 23 (supply) source columns plus every added field of every row,
and checks the supply grid is complete. Run after every extraction — row counts alone are
not enough (two real bugs on record were only caught by a field-by-field diff).

**On-disk format.** Both files are packed by `pack_rows.py`: `columns` names the fields,
`values` is a de-duplicated table of every distinct cell, and each row is a list of indexes
into it. The long regulation texts repeat up to 66× per state, so this takes service.json
from 15.3 MB to 2.0 MB. `lib/packed.ts`'s `unpackRows` rebuilds the same objects in
`DataContext` (and in `lib/stateParams.ts` at build time). It is a transport format only —
lossless and type-preserving.

### The UI

- `lib/DataContext.tsx` loads both files, unpacks them, and exposes `service` and `supply`
  separately. Nothing merges them and no page reads "whichever has the state".
- `lib/service.ts` (series building, annual/period lines, tallies) and `lib/supply.ts`
  (grid, stage/verdict/mandate tallies, met-cell splitting, URL extraction) are the two
  lookup layers. `lib/types.ts` has `ServiceRow`/`ServiceData` and `SupplyRow`/`SupplyData`.
- **State page** (`StateDetail.tsx`): masthead, then an aspect switch, then one lens. A
  state is offered only the aspects it is in (service covers 13 states, supply 7); in
  neither, it gets `CompilingState`. Both lenses are keyed on the state name, since each
  holds its own picks in `useState` and a client-side move between states reuses them.
- **Compare** (`CompareView.tsx`): the two aspects compare differently. Service compares at
  the sheet's own indicator-group level, drawing every state's series as its own labelled
  line (states word indicators differently, so nothing is merged or averaged across them);
  Supply compares the chain, state by state and indicator by indicator.
- **Quick comparison** (`/glance`, `GlanceView.tsx`): the same two aspects nationally. The
  service tab is one group × one year, every DISCOM's share, grouped by state, each against
  its own standard. The supply tab is the national chain. **The pre-December `/glance`
  compared SAIDI/SAIFI/DT-failure figures across DISCOMs; those indicators are now the
  supply aspect, which records that most of them cannot be compared, so that page is gone
  and `lib/quickCompare.ts`'s shortlist with it.** New classes are `qcn-*`, because the
  retired `glance.css` still owns `qc-*`.
- **Glossary** reads both datasets and keeps them in separate tabs, because a service
  indicator (an obligation with a time limit) and a supply indicator (a computed index) are
  not the same kind of thing.
- **Map** (`lib/computations.ts`): `stateAspects` answers per aspect; `stateIsTracked`,
  `stateHasReportedData`, `stateReportedYears` and `stateMapStatus` all read both. Status
  stays three-way: `idle` (in neither), `no-data` (in one or both, nothing reported),
  `tracked`. `HeroMap`/`HeroSection`/`StateSearch` take `service` and `supply` props.
- Styles for both lenses live in one file, `styles/aspects.css` (`asp-*`), so the two views
  read as two halves of one system and differ only where the data differs.
- The Methodology page is still kept exactly as it was (user, 27 Oct 2026). It loads
  `discoms2.json` and `state_specific.json` itself (`useEarlierData` in
  `MethodologyView.tsx`), so those two files must stay in `ui/public/data/`.

### Superseded, left on disk, not loaded

`extraction_master.py` / `verify_master.py` and `sop_master.json`, plus the now-unreachable
`MasterIndicator.tsx`, `lib/master.ts`, `lib/plotFigures.ts`, `lib/headlineFigure.ts`,
`lib/glance.ts`, `lib/quickCompare.ts` and `lib/priorityIndicators.ts`. They describe the
one-sheet build; nothing imports them, and `MasterIndicator.tsx` has its `useData()` calls
stubbed out so the project still type-checks. Deleting them, and moving `sop_master.json`
(6.7 MB, still shipped in the static export for nothing) out of `ui/public/data/`, is
pending the user's say-so. The sections further down that reference `MasterRow`,
`indicator_family`, `plotFigure`, `MasterIndicator`, Glance's `qc-*` design and the
composite score are **historical**.

---

The sections below describe the **earlier** setups (the one-sheet October build, and the
three-dataset build before it) and are kept for reference only. The extraction scripts and
JSON files still exist (other extractors read `data/discoms2.json` for DISCOM names), but
the UI loads only `service.json`, `supply.json` and `accessibility.json`.

Each dataset is `data/<workbook>.xlsx` → `extraction_*.py` (repo root, run manually,
`cd dashboard && python3 extraction_*.py`) → `dashboard/ui/public/data/*.json` →
fetched client-side in `lib/DataContext.tsx` → consumed via `useData()`.

Three datasets, all keyed by the same 12-state `state_order`:

| Dataset | Workbook | Script | Output | Consumed by |
|---|---|---|---|---|
| Reliability / power quality | `Common Indicators.xlsx` | `extraction_common.py` | `discoms2.json` | `StateDetail.tsx`, `CompareView.tsx`, `HeroMap.tsx` |
| Regulatory transparency | `ACCESSIBILITY.xlsx` + `hyperlinks.xlsx` (per-document / per-FY links) | `extraction_accessibility.py` | `accessibility.json` | `AccessibilityView.tsx` |
| Standards of Performance (consumer service) | `State specific Indicators.xlsx` | `extraction_state_specific.py` | `state_specific.json` | `SopSection.tsx` (rendered inside `StateDetail.tsx`) |

The reliability dataset normalizes ~20 raw indicator names into 8 canonical ones
(`canonical_order`/`canonical_indicators`) with a computed composite score per
DISCOM/year (`scoring` block) — that scoring formula is **pre-existing and
user-approved**, don't extend its pattern to new datasets without asking first (see
Working preferences below).

The SoP dataset (`state_specific.json`) deliberately does **not** normalize indicators
or compute any score — the raw indicator names are too varied. Each DISCOM/year just
keeps its indicator list exactly as reported (`indicator`, `standard_specified`,
`benchmark`, `reported`, `comparison_possible`, `standard_met`). 5 of the 12 states
(Uttar Pradesh, Tamil Nadu, Karnataka, Andhra Pradesh, West Bengal) have no per-DISCOM
sheet at all in the source workbook — only a `frameworks` entry (state's SoP
regulation listed, no reported figures). Bihar has per-DISCOM SoP sheets but happens
to have zero reported figures in any of them.

## Working preferences

- **Never invent a scoring formula, composite metric, or other derived calculation.**
  Show raw data and get explicit sign-off on the exact methodology first, even if a
  superficially similar precedent exists elsewhere in the codebase (this happened
  once: copied the reliability dataset's composite-score weights into the new SoP
  section without asking — don't repeat that).
- **Cross-check any Excel extraction field-by-field against the source workbook**
  before considering it done — row-count matching alone is not enough. Two real bugs
  (`extraction_state_specific.py`) were only caught this way: `MPWZ,MADHYA PRADESH` is
  the one sheet that names its benchmark-meaning column explicitly instead of leaving
  it blank (broke the positional-inference heuristic), and regulation-citation rows
  can spread multiple citations across columns, not just column 0. Re-parse
  independently (fresh code, not copied from the extractor) and diff every field.
- Missing/absent values render as literal `"N/A"` text in the UI, not `"—"` or
  `"Not specified"` — except where the source data itself literally contains a string
  like `"Not specified"` (that's real reported content, leave it alone).
- Financial years display as `FY24` (last 2 digits of the end year), never
  `FY 2023-24` — see `fyLabel()` in `lib/format.ts`. Internal lookups against JSON
  year-keys still use the raw `"2023-24"` string form; only display text uses the
  shorthand.
- Any place that gates map clickability / navigation / "does this state have
  anything to show" must check **all three datasets**, not just the reliability one —
  `stateMapStatus`/`stateIsTracked`/`stateHasReportedData`/`stateHasSopData` in
  `lib/computations.ts` already do this correctly; when adding a 4th dataset, extend
  these rather than adding a parallel check elsewhere. The map's 3-way status:
  `'idle'` (in neither dataset, not clickable, "Coming soon"), `'no-data'` (in scope,
  no reported *figures* anywhere yet, but still clickable — e.g. a SoP framework
  listing), `'tracked'` (has an actual reported figure, clickable).
- The State page's Indicator dropdown offers an indicator only if the state sets a standard for
  it (in words — `standard_specified`; a benchmark alone doesn't count) **or** it has reported
  figures: `withStandardOrFigures()` in `lib/unifiedIndicators.ts`, judged per state (all DISCOMs
  at once). Empty, "N/A" and the sheets' "Not specified…" wording count as no standard
  (`statesStandard()`). Figures-but-no-standard indicators are kept, and their `IndicatorModule`
  box is tinted (`im--no-standard`, accent tint) with a "No standard specified" tag on the label
  row. Applies to the State page only, not Compare.
- Do not start the dev server (`npm run dev`) on your own initiative to verify
  changes. Only run it when the user explicitly asks you to run/test the app (`cd
  dashboard/ui && npm run dev -- -p 3001` if port 3000 is occupied by something else).
  Prefer `npx tsc --noEmit` and reading the diff otherwise.
- Routes use slug params (`/state/madhya-pradesh`, via `slugify()` in `lib/slug.ts`),
  not raw state names — `next dev` + `output: export` needs the exact param match.
- Never push commits to git (e.g. `git push`) unless explicitly asked to do so in that
  moment. Creating local commits when requested is fine; pushing them requires a
  separate, explicit instruction each time.

## Shared UI patterns

- `Collapsible.tsx` — the accordion row used for every per-DISCOM detail drill-down
  (both the reliability report and the SoP section). Slides open/closed via a
  CSS-grid `grid-template-rows` transition (not native `<details>`, which can't
  animate height) plus a translateY+opacity fade on the inner content, with a chevron
  that flips 180°. Supports an optional controlled `open`/`onOpenChange` pair (e.g. so
  a scorecard click can force a specific row open) — omit both for a normal
  self-contained row. When opened, it scroll-animates the page to reveal itself
  (custom `requestAnimationFrame` easing, not `scrollIntoView({behavior:'smooth'})`,
  which hands off timing to the browser and reads as an abrupt snap) — but only
  *after* its own open transition's `transitionend` fires, since scrolling any
  earlier targets a page that hasn't grown tall enough yet and silently clamps short.
- `ScoreCard.tsx` — clickable button (not a static div); in `StateDetail.tsx` its
  `onClick` opens (adds to a `Set`, doesn't force-close others) that DISCOM's own
  `Collapsible` row further down the same section, and the row's own scroll-into-view
  takes it from there.
- `IndicatorModule.tsx` — the state page's analysis area: one self-contained module per
  selected indicator (header grid: bucket · category label with a download button on the same
  row, top right — a placeholder; hover/focus shows "This feature is coming soon", nothing
  downloads yet — then name + definition button + unit, with DISCOM toggle keys (line colour + name
  only; the "Latest · FY" figures were removed at the user's request). No "lower/higher is better" on the
  card — interpretation lives only in the definition pop-up, at the user's request. Body: a ~340px
  side column with the standard/benchmark in force and the source documents, beside the trend
  chart — value labels, points filled Met/Missed/No benchmark from the source's own verdict and
  hollow when there is none, the benchmark as a neutral dotted stepped line (its own
  `--chart-benchmark` token per theme), y-axis from zero for non-negative data,
  and a one-line legend listing only the verdicts present). Redesigned 5 Oct 2026 at the user's request. Standards/benchmarks are state-level, never
  per DISCOM. Where the workbooks' own text dates a regulation change (`lib/regulationTimeline.ts`
  — Gujarat 6 Dec 2023, Maharashtra 5 Jul 2024, Rajasthan in force 15 Apr 2021), the panel has
  one column per regulation with its dates and the x-axis marks the split year with a footnote;
  otherwise one column per distinct standard as recorded, labelled by years. The benchmark line
  (`lib/benchmarkLine.ts`) draws only numbers the source marked comparable for figures in the
  plotted unit, plus explicitly restated text benchmarks (Rajasthan SAIDI/SAIFI per quarter → per
  year, the user-approved ×4 method). Source documents are presented exactly as on the Accessibility page's state card — the
  shared `SourceDocuments.tsx` (`ReportedDataTable`: per-DISCOM year links from `data_links`,
  merged into one cell when every DISCOM shares them; `RegulationDocs`: `regulation_documents`
  titled via `lib/regulationTitles`), styled by the acm-* rules — change both together. Clicking the name opens
  `IndicatorDefinition.tsx`, a pop-up with only: definition with the reporting period stripped,
  bucket, category, interpretation. Display units come from `lib/indicatorUnits.ts`, an
  explicit table keyed on each record's `reported_meaning` text (same pattern as
  `lib/indicatorDirection.ts`) — add any new wording there rather than truncating text. One
  chart per module: when units differ it plots the unit most figures use and leaves the rest
  off the chart (noted in one line; the state and compare pages no longer have a Data Table) — never converted,
  never one axis. Per-point detail (status, movement vs previous year from `lib/yearMovement.ts`,
  standardisation `note`) lives in the chart tooltip — one figure per tooltip (custom
  `imNearestFigure` hover mode: the nearest reported point, never several DISCOMs at once, never
  the benchmark line): "DISCOM · FY", the figure, "status · movement" on one line, the note as
  wrapped small print. Regulation citations are sheet-level (the
  extractors attach a sheet's header citations to its first year block only).
- About (`/about`, `AboutView.tsx`, styles in `styles/about.css`; International page in `styles/international.css`): text condensed from
  `Power_Supply_and_Service_Quality_Dashboard_About_Page.docx`, deliberately **not** reusing the Accessibility or
  Methodology pages' content (the earlier dot panel / 4-step flow / FAQ were removed at the user's request), and with no
  coverage-figure strip (user: "unnecessary stats"). Redesigned 11 Oct 2026: hero (title, lede, dimension tags) beside
  `HowToRead` — a schematic, labelled "Illustrative", of the site's own chart language (dotted standard line, filled
  Met / Not met dots, hollow dots where there is no benchmark; nothing on it is data); then the four cards as one
  hairline-divided strip (Glossary → `/about/glossary`, Quick comparison → `/glance`, International comparison →
  `/about/international`, Explore the map → `MAP_HREF`; the three card pages have no sidebar entry, Sidebar keeps About lit,
  their eyebrow is `AboutKicker`); "Why this dashboard" (five consumer questions); problem chips beside "what you can
  examine"; a six-node evidence trail; closing statement beside the 12 coverage states (read from the data, Odisha JV
  footnote). Every section = small-caps eyebrow + serif heading. International comparison (`InternationalView.tsx`, data in
  `lib/international.ts`) is transcribed from `international saidi_saifi (2).pdf` plus the user's context text (28 Oct 2026: why each comparator; India's weighted benchmark ≈6,600 min / 152 as a tick on its range; no state-by-state list) — India is a range of state
  regulatory benchmarks, the rest observed performance; drawn differently (bar vs dot), log-scale axes, never presented as
  like-for-like.
  Reached from the landing view: scroll down / ArrowDown / swipe up / the Explore button play `to-about` in `HeroSection.tsx`
  (headline lifts, photo darkens, then `router.push('/about')`; About fades up) — the landing view no longer scrolls into the map;
  the map is `MAP_HREF` (About's "Explore the map" card, sidebar Home).
- `GlanceView.tsx` (`/glance`, reached from the About page's "Quick comparison" card — no sidebar entry, page title "Quick Comparison Across DISCOMs",
  data from `lib/glance.ts`) — one reliability indicator × one year, every DISCOM's figure. The chart
  is ONE CSS grid (state | DISCOM | figure | plot, rows via `gridTemplateRows`), so the axis,
  gridlines, bars and each state's benchmark line share the plot column and align by construction —
  don't reintroduce floating value labels or calc()-offset overlays. A state's DISCOMs form one block
  (state written once, spacer row between states); its benchmark is one line through the block
  (value from `benchmarkLine`, shown on hover only). Figures share a chart only when they share
  display unit **and** direction (Transformer Failure splits into % of cases / % failure rate / % of
  DTRs); when there's more than one, only one chart shows at a time, picked from a "Reported as"
  switcher (most-used first, with DISCOM counts). Chart heading = the short display unit; the
  source's full wording is on hover only (the user found it too long on screen); no per-DISCOM
  "Reported as…" line in the card (removed at the user's request). Bar colour only from `standard_met`. Legend (Met /
  Not met / No verdict / Benchmark) is one quiet line under the chart, not in the header. No ranking
  score — just sorted by value. Desktop: no page scroll — `useNoScrollbar` plus rows sized to the
  window (`useFitRowHeight`, 20–28px). The DISCOM card sits beside the chart.
- One-screen pages (Glossary, Accessibility) size themselves to the window on desktop (measure, then
  trim whatever  still overflows) and never draw a scrollbar —
   hides the window's bar, inner panels use .
- Each DISCOM gets a fixed-order categorical hue from `CATEGORICAL` in `lib/colors.ts`
  (`cols[i]` pattern, sliced to however many DISCOMs a state has) — reused consistently
  across scorecard border, chart line, and `Collapsible`'s badge color for that DISCOM.

## Commands

- Type-check: `cd dashboard/ui && npx tsc --noEmit`
- Full build (catches what tsc does not): `cd dashboard/ui && npx next build`
- Rebuild the data (needs `openpyxl`): `cd dashboard` then
  `python extraction_service.py && python verify_service.py` and
  `python extraction_supply.py && python verify_supply.py`. Each verify must exit 0.
  The two are independent — neither reads the other's output, and order does not matter.
- Accessibility only: `cd dashboard && python extraction_accessibility.py` (it takes each
  DISCOM's canonical full name from `data/discoms2.json`, which stays on disk for that).
- Dev server: `cd dashboard/ui && npm run dev` (only when explicitly asked; `-- -p 3001`
  if 3000 is taken)
