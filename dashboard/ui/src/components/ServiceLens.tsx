'use client';

import '@/lib/chartSetup';
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Line } from 'react-chartjs-2';
import { cssVar, useThemeTick } from '@/lib/chartTheme';
import { fyLabel } from '@/lib/format';
import {
  annualLines,
  displayName,
  figureNote,
  noComparisonReason,
  optionLabels,
  periodKindsIn,
  periodLines,
  periodStandardIsComparable,
  quarterlyOnlyStandard,
  seriesIn,
  serviceDiscoms,
  siblingBenchmarks,
  sortSeries,
  standardIn,
  standardIsComparable,
  wordedStandard,
  type ServiceLine,
} from '@/lib/service';
import type { ServiceData, ServiceRow } from '@/lib/types';

/** The SERVICE aspect of a state: the services a consumer deals with directly, measured
 * against the time limits the state's regulation sets.
 *
 * EVERYTHING SHOWN HERE IS THE SOURCE SHEET'S OWN CONTENT (user, 11 Dec 2026): the indicator
 * names, definitions, standards, figures and verdicts are printed as the sheet writes them,
 * never paraphrased, and the page derives no statistics of its own about them. A chart point
 * is one row's own figure; nothing is summed, averaged or annualised.
 *
 * The sheet's working columns are deliberately NOT published (user, 11 Dec 2026: this is a
 * public-facing dashboard): the clause-and-page references, source file names and Drive
 * paths, in-document locations, standardisation and annualisation notes, and the compilers'
 * review notes are all internal. Of the sheet's 30 columns the page shows the eight that
 * carry no working references at all (verified field by field, see CLAUDE.md).
 */
export default function ServiceLens({ data, state }: { data: ServiceData; state: string }) {
  const tick = useThemeTick();
  const discomsAll = useMemo(() => serviceDiscoms(data, state), [data, state]);
  const stateRows = useMemo(() => data.rows.filter((r) => r.state === state), [data, state]);

  const allSeries = useMemo(() => sortSeries(seriesIn(stateRows)), [stateRows]);
  const groups = useMemo(() => data.groups.filter((g) => allSeries.some((s) => s.group === g)), [data.groups, allSeries]);

  const [group, setGroup] = useState<string>(() => allSeries[0]?.group ?? groups[0] ?? '');
  const inGroup = useMemo(() => allSeries.filter((s) => s.group === group), [allSeries, group]);
  const [seriesKey, setSeriesKey] = useState<string>(() => allSeries[0]?.key ?? '');
  const series = inGroup.find((s) => s.key === seriesKey) ?? inGroup[0];

  const [offDiscoms, setOffDiscoms] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The chart drills from the years into one year's quarters (or months) and back. null is the
  // yearly view; a year is that year's finer periods, never added into or mixed with the FY line.
  // undefined is "not chosen yet": the series' own default applies (see `autoDrill` below).
  const [drillYear, setDrillYear] = useState<string | null | undefined>(undefined);
  const [drillKind, setDrillKind] = useState<'Q' | 'M'>('Q');

  // Dropdown labels: readable on their own, the full text on hover (see `optionLabels`).
  const options = useMemo(() => optionLabels(inGroup), [inGroup]);

  function pickGroup(next: string) {
    setGroup(next);
    const first = allSeries.find((s) => s.group === next);
    setSeriesKey(first?.key ?? '');
    setSelectedId(null);
    setDrillYear(undefined);
  }

  if (!series) return <p className="detail-placeholder">No service standards are listed for this state.</p>;

  const discoms = discomsAll.filter((d) => series.discoms.includes(d.code) && !offDiscoms.includes(d.code));
  const years = data.years.filter((y) => series.years.includes(y));
  const lines = annualLines(series, years, discoms);


  // What the regulation sets, and whether it can honestly be drawn on this chart.
  //
  // Two words, kept apart (user review, 13 Dec 2026): the STANDARD is the rule the regulation
  // writes ("inspect within 7 days in urban areas…"); the BENCHMARK is the numeric level a
  // share of cases is held to (99%). A series can have the first without the second. Cases:
  //  1. a benchmark in the figures' own unit         -> drawn as the dotted line
  //  2. a benchmark on a different basis              -> named in a note, never drawn
  //  3. a benchmark set per quarter, none for the year-> the chart opens on the quarters
  //  4. a standard whose benchmarks are set only for other sub-types -> those are named
  //  5. a standard in words with no benchmark at all  -> said so, rather than "none"
  const comparable = standardIsComparable(series);
  const drawStandard = series.standard != null && comparable;
  const quarterOnly = quarterlyOnlyStandard(series);
  const worded = wordedStandard(series);
  const siblings = siblingBenchmarks(series, allSeries);
  const pct = series.standardUnit?.trim().startsWith('%') ? '%' : '';
  // With nothing reported, the axis takes the benchmark's own unit so the chart still reads
  // against it (user review, 13 Dec 2026: show the benchmark even with no reported data).
  const shownUnit = series.unit ?? (series.yearsWithFigures.length ? null : series.standardUnit);

  const standardLabel =
    series.standard != null
      ? `Benchmark: ${series.standard}${pct}`
      : quarterOnly != null
        ? `Benchmark set per quarter, not for the year`
        : siblings.length
          ? `Standard set, with benchmarks for other sub-types only`
          : worded
            ? `Standard set, with no numeric benchmark`
            : 'No standard specified';

  // The unit phrase already opens with "%" ("% of meters in service that are defective"), so
  // the number is joined straight onto it rather than carrying its own "%" as well.
  const standardPhrase =
    series.standardUnit == null
      ? `${series.standard}${pct}`
      : series.standardUnit.trim().startsWith('%')
        ? `${series.standard}${series.standardUnit.trim()}`
        : `${series.standard}${pct} ${series.standardUnit.trim()}`;

  const standardNote =
    series.standard != null && !comparable
      ? series.standardUnit && series.unit
        ? `The benchmark is ${standardPhrase}, a different measure from the figures above (${series.unit}), so it is not drawn on the chart.`
        : series.standardUnit
          ? `The benchmark is ${standardPhrase}. The figures above are not recorded in that unit, so it is not drawn on the chart.`
          : `The benchmark is ${standardPhrase}, on a basis that is not stated, so it is not drawn on the chart.`
      : quarterOnly != null
        ? `The regulation sets a benchmark of ${quarterOnly}% for each quarter and none for the full year, so the yearly chart carries no benchmark line and no verdict. Select a year to see its quarters, which are judged against it.`
        : siblings.length
          ? `The regulation sets a standard for this indicator, but its benchmarks are set only for other sub-types: ${siblings
              .map((b) => `${b.subType} (${b.standard}${b.unit?.trim().startsWith('%') ? '%' : ''})`)
              .join('; ')}. There is no benchmark for this sub-type, so no verdict is shown.`
          : series.standard == null && worded
            ? `The regulation sets a standard for this indicator, but no numeric benchmark for this sub-type, so no verdict is shown.`
            : null;

  // A series held to a benchmark per quarter only (Rajasthan, 15 series) is judged quarter by
  // quarter, so its chart opens on the latest year's quarters rather than on a yearly line that
  // can carry no verdict (user review, 13 Dec 2026). The yearly view is one click away.
  const autoDrill =
    quarterOnly != null
      ? ([...series.years].reverse().find((y) => series.rows.some((r) => r.financial_year === y && r.period_kind === 'Q' && r.value != null)) ?? null)
      : null;
  const shownYear = drillYear === undefined ? autoDrill : drillYear;

  // ── the drilled-in view: one year, by quarter or by month ──
  const drillKinds = shownYear ? periodKindsIn(series, shownYear) : [];
  const kind: 'Q' | 'M' | null = drillKinds.includes(drillKind) ? drillKind : (drillKinds[0] ?? null);
  const finer = shownYear && kind ? periodLines(series, shownYear, kind, discoms) : null;
  const periodStandard = kind ? standardIn(series, kind) : null;

  // the selected row drives the detail panel; default to the latest figure on the chart as it
  // is shown, so a chart that opens on its quarters opens that quarter's record beside it
  const shownLines = shownYear ? (finer?.lines ?? []) : lines;
  const selected: ServiceRow | null =
    (selectedId && series.rows.find((r) => r.id === selectedId)) ||
    [...shownLines].reverse().flatMap((l) => l.points.filter(Boolean)).slice(-1)[0]?.row ||
    [...lines].reverse().flatMap((l) => l.points.filter(Boolean)).slice(-1)[0]?.row ||
    series.rows[0] ||
    null;
  const drawPeriodStandard = !!shownYear && !!kind && periodStandardIsComparable(series, shownYear, kind);
  const kindWord = kind === 'M' ? 'month' : 'quarter';
  const hasFinerAnywhere = series.rows.some((r) => r.period_kind !== 'FY');

  const axisLabel = !shownYear
    ? standardLabel
    : !kind
      ? null
      : periodStandard != null
        ? `Benchmark: ${periodStandard}${shownUnit?.trim().startsWith('%') ? '%' : ''} each ${kindWord}`
        : `No benchmark set per ${kindWord}`;

  const drillNote = !shownYear || !kind
    ? null
    : periodStandard == null
      ? `No benchmark is set for a single ${kindWord}, so the ${kindWord}s carry no verdict.`
      : !drawPeriodStandard
        ? `The benchmark set for each ${kindWord} (${periodStandard}) is not in the same unit as these figures, so it is not drawn on the chart.`
        : null;

  // a click on a year's point opens that year's record and drills into its quarters; a click
  // on a quarter's point opens that quarter's record
  function pickPoint(id: string) {
    setSelectedId(id);
    if (shownYear) return;
    const row = series.rows.find((r) => r.id === id);
    if (row && row.period_kind === 'FY') setDrillYear(row.financial_year);
  }

  return (
    <div className="asp asp--service">
      <AspectHead
        title="Quality of Service"
        lede={[
          'The services a consumer deals with directly: getting a new connection, metering, billing and changing the name on an account.',
          'Each standard sets a time limit, and the figures show the share of cases handled within it.',
        ]}
      />

      <div className="asp-groups" role="tablist" aria-label="Indicator group">
        {groups.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={g === group} className={g === group ? 'is-on' : ''} onClick={() => pickGroup(g)}>
            <GroupIcon group={g} />
            {g}
          </button>
        ))}
      </div>

      <div className="asp-pick">
        <label htmlFor="svc-series">Indicator</label>
        <select
          id="svc-series"
          value={series.key}
          onChange={(e) => {
            setSeriesKey(e.target.value);
            setSelectedId(null);
            setDrillYear(undefined);
          }}
        >
          {options.map(({ key, label, full }) => (
            <option key={key} value={key} title={full}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="asp-body">
        <section className="asp-chartcard">
          <header className="asp-chartcard-head">
            <h3>{displayName(series.name)}</h3>
            {series.subType && <p className="asp-subtype">{series.subType}</p>}
            <p className="asp-axis">
              {shownUnit ?? 'Unit not specified'}
              {axisLabel && ` · ${axisLabel}`}
            </p>
          </header>

          <DrillBar
            years={years}
            drillYear={shownYear}
            kinds={drillKinds}
            kind={kind}
            showYearly={hasFinerAnywhere}
            onYear={setDrillYear}
            onKind={setDrillKind}
          />

          {!shownYear ? (
            // The chart is drawn even with nothing reported, so the standard the licensee is
            // held to is still visible against an empty year axis (user, 11 Dec 2026).
            <TrendChart
              key={`${series.key}-FY-${tick}`}
              labels={years.map(fyLabel)}
              lines={lines}
              standard={drawStandard ? series.standard : null}
              hasVerdicts={series.standard != null}
              unit={shownUnit}
              selectedId={selected?.id ?? null}
              onSelect={pickPoint}
            />
          ) : finer && finer.lines.length > 0 ? (
            <TrendChart
              key={`${series.key}-${shownYear}-${kind}-${tick}`}
              labels={finer.periods}
              lines={finer.lines}
              standard={drawPeriodStandard ? periodStandard : null}
              hasVerdicts={periodStandard != null}
              unit={shownUnit}
              selectedId={selected?.id ?? null}
              onSelect={pickPoint}
            />
          ) : (
            <p className="asp-chart asp-chart--empty">No quarterly data available for {fyLabel(shownYear)}.</p>
          )}

          {!shownYear ? standardNote && <p className="asp-standard-note">{standardNote}</p> : drillNote && finer?.lines.length ? <p className="asp-standard-note">{drillNote}</p> : null}

          <Legend
            discoms={discomsAll.filter((d) => series.discoms.includes(d.code))}
            off={offDiscoms}
            onToggle={(code) => setOffDiscoms((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]))}
            hasVerdicts={shownYear ? periodStandard != null : series.standard != null}
            lineDrawn={shownYear ? drawPeriodStandard : drawStandard}
          />
        </section>

        <ServiceRecord row={selected} color={discomsAll.find((d) => d.code === selected?.discom)?.color ?? null} />

        {selected && <ServiceRecordTabs row={selected} />}
      </div>
    </div>
  );
}

/** The four service groups' pill icons, keyed on the sheet's own group names. A group with no
 * icon here simply shows its label alone. */
const GROUP_ICON: Record<string, ReactNode> = {
  'Release of new connection': <path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5" />,
  Metering: (
    <>
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="M12 17l4-5" />
      <circle cx="12" cy="17" r="1" />
    </>
  ),
  'Billing complaints': (
    <>
      <path d="M6 2h12v20l-3-2-3 2-3-2-3 2z" />
      <path d="M9 7h6M9 11h6M9 15h4" />
    </>
  ),
  'Change of name': (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6 16c.6-1.4 1.7-2 3-2s2.4.6 3 2M14 10h4M14 14h3" />
    </>
  ),
};

function GroupIcon({ group }: { group: string }) {
  const icon = GROUP_ICON[group];
  if (!icon) return null;
  return (
    <svg className="asp-groups-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {icon}
    </svg>
  );
}

/** The heading each aspect opens with. `stats` is optional and is used only where the counts
 * are the content itself (the supply chain); the service view shows none, because counting
 * rows of a spreadsheet is not a finding about a licensee (user, 11 Dec 2026). */
export function AspectHead({
  title,
  lede,
  stats,
}: {
  title: string;
  /** one string per sentence; each starts on its own line */
  lede: string[];
  stats?: { n: number; of?: number; label: string }[];
}) {
  return (
    <header className="asp-head">
      <h2>{title}</h2>
      <p className="asp-lede">
        {lede.map((s, i) => (
          <span key={i} className="asp-lede-line">
            {s}
          </span>
        ))}
      </p>
      {stats && stats.length > 0 && (
        <ul className="asp-stats">
          {stats.map((s) => (
            <li key={s.label}>
              <b>
                {s.n}
                {s.of != null && <span> / {s.of}</span>}
              </b>
              <span>{s.label}</span>
            </li>
          ))}
        </ul>
      )}
    </header>
  );
}

function fillFor(met: string | null, hasStandard: boolean, color: string): string {
  if (!hasStandard) return 'transparent';
  if (met === 'Yes') return cssVar('--good', '#0ca30c');
  if (met === 'No') return cssVar('--critical', '#d03b3b');
  return color;
}

function TrendChart({
  labels,
  lines,
  standard,
  hasVerdicts,
  unit,
  selectedId,
  onSelect,
}: {
  labels: string[];
  lines: ServiceLine[];
  /** the standard to draw, or null when there is none to draw on this chart */
  standard: number | null;
  /** whether the sheet judged this series — point fill follows the sheet's own verdict even
   * when the standard itself is on a different basis and so is not drawn */
  hasVerdicts: boolean;
  unit: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const grid = cssVar('--chart-grid', 'rgba(18,23,42,0.05)');
  const tooltipBg = cssVar('--chart-tooltip-bg', '#1c2127');
  const benchColor = cssVar('--chart-benchmark', 'rgba(17,17,17,0.72)');
  const isPct = !!unit && unit.trim().startsWith('%');
  const hasStandard = hasVerdicts;

  return (
    <div className="asp-chart">
      <Line
        data={{
          labels,
          datasets: [
            ...lines.map((l) => ({
              label: l.discom,
              data: l.points.map((p) => p?.value ?? null),
              borderColor: l.color,
              backgroundColor: l.color,
              borderWidth: 2,
              spanGaps: true,
              pointRadius: l.points.map((p) => (p && p.row.id === selectedId ? 8 : 5)),
              pointHoverRadius: 8,
              pointBorderWidth: 2,
              pointBorderColor: l.color,
              pointBackgroundColor: l.points.map((p) => (p ? fillFor(p.met, hasStandard, l.color) : 'transparent')),
            })),
            // the standard, where the regulation sets a number: one dotted line across every
            // year, never a per-point value and never drawn when there is no number
            ...(standard != null
              ? [
                  {
                    label: 'Benchmark',
                    data: labels.map(() => standard),
                    borderColor: benchColor,
                    backgroundColor: benchColor,
                    borderWidth: 1.5,
                    borderDash: [5, 4],
                    pointRadius: 0,
                    pointHoverRadius: 0,
                  },
                ]
              : []),
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 400 },
          interaction: { mode: 'nearest', intersect: true },
          onClick: (_e, els) => {
            const el = els.find((x) => x.datasetIndex < lines.length);
            const p = el ? lines[el.datasetIndex]?.points[el.index] : null;
            if (p) onSelect(p.row.id);
          },
          onHover: (e, els) => {
            const t = e.native?.target as HTMLElement | undefined;
            if (t) t.style.cursor = els.some((x) => x.datasetIndex < lines.length) ? 'pointer' : 'default';
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: tooltipBg,
              displayColors: false,
              callbacks: {
                title: (items) => `${items[0]?.dataset.label} · ${items[0]?.label}`,
                label: (c) => {
                  const p = lines[c.datasetIndex]?.points[c.dataIndex];
                  if (!p) return `Benchmark: ${standard}${isPct ? '%' : ''}`;
                  return `${p.value}${isPct ? '%' : ''}`;
                },
                afterLabel: (c) => {
                  const p = lines[c.datasetIndex]?.points[c.dataIndex];
                  if (!p) return '';
                  return hasStandard ? `Standard met: ${p.met ?? 'N/A'}` : 'No benchmark for this figure';
                },
              },
            },
          },
          scales: {
            y: {
              border: { display: false },
              grid: { color: grid },
              beginAtZero: true,
              min: 0,
              ...(isPct ? { suggestedMax: 100 } : {}),
              ticks: { font: { size: 11 }, maxTicksLimit: 6, callback: (v) => `${v}${isPct ? '%' : ''}` },
            },
            x: { border: { display: false }, grid: { display: false }, offset: true, ticks: { font: { size: 11.5, weight: 600 } } },
          },
        }}
      />
    </div>
  );
}

function Legend({
  discoms,
  off,
  onToggle,
  hasVerdicts,
  lineDrawn,
}: {
  discoms: { code: string; color: string }[];
  off: string[];
  onToggle: (code: string) => void;
  /** the sheet gives a Met/Not met verdict for this series */
  hasVerdicts: boolean;
  /** the standard is drawn as a line (it is in the figures' own unit) */
  lineDrawn: boolean;
}) {
  return (
    <div className="asp-legend">
      <div className="asp-legend-keys">
        {discoms.map((d) => (
          <button key={d.code} type="button" className={off.includes(d.code) ? 'is-off' : ''} onClick={() => onToggle(d.code)} aria-pressed={!off.includes(d.code)}>
            <i style={{ background: d.color }} />
            {d.code}
          </button>
        ))}
      </div>
      <p className="asp-legend-note">
        {hasVerdicts ? (
          <>
            <i className="asp-dot asp-dot--met" /> Standard met · <i className="asp-dot asp-dot--miss" /> not met
            {lineDrawn ? ' · dotted line: the benchmark' : ''}
          </>
        ) : (
          // why there is no verdict is stated once, in the note above the legend, rather
          // than asserted here as "no standard is specified" — which was often untrue
          <>No verdict is shown for this indicator.</>
        )}
      </p>
    </div>
  );
}

/** The bar above the chart that moves between the yearly view and one year's quarters. In the
 * yearly view it lists the years (a click on a year's point does the same); drilled in, it
 * offers the way back, the other years, and quarter/month where a year reports both. */
function DrillBar({
  years,
  drillYear,
  kinds,
  kind,
  showYearly,
  onYear,
  onKind,
}: {
  years: string[];
  drillYear: string | null;
  kinds: ('Q' | 'M')[];
  kind: 'Q' | 'M' | null;
  /** whether the series has any finer periods at all; with none, the yearly view shows no bar */
  showYearly: boolean;
  onYear: (y: string | null) => void;
  onKind: (k: 'Q' | 'M') => void;
}) {
  if (!drillYear && !showYearly) return null;
  return (
    <div className="asp-drill">
      {drillYear ? (
        <>
          <button type="button" className="asp-drill-back" onClick={() => onYear(null)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
            Yearly view
          </button>
          <span className="asp-drill-title">
            {fyLabel(drillYear)} by {kind === 'M' ? 'month' : 'quarter'}
          </span>
          {kinds.length > 1 && (
            <div className="asp-years" role="group" aria-label="Period">
              {kinds.map((k) => (
                <button key={k} type="button" className={k === kind ? 'is-on' : ''} aria-pressed={k === kind} onClick={() => onKind(k)}>
                  {k === 'Q' ? 'Quarters' : 'Months'}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <span className="asp-drill-title asp-drill-title--hint">Select a year to see it by quarter</span>
      )}
      <div className="asp-years asp-drill-years" role="group" aria-label="Year">
        {years.map((y) => (
          <button key={y} type="button" className={y === drillYear ? 'is-on' : ''} aria-pressed={y === drillYear} onClick={() => onYear(y)}>
            {fyLabel(y)}
          </button>
        ))}
      </div>
    </div>
  );
}

const show = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? 'N/A' : String(v));

/** The selected figure, with the standard and the definition behind it, all as the source
 * states them. Only the sheet's publishable columns appear: the working references it also
 * carries (clause and page numbers, document and file names, in-document locations,
 * standardisation and annualisation notes, review notes) are internal and stay off the page. */
function ServiceRecord({ row, color }: { row: ServiceRow | null; color: string | null }) {
  if (!row) return null;
  const met = row.standard_met;
  // the row's own standard, for the row's own period — not the series' or the year's
  const hasStandard = row.standard_value != null;
  const verdict = met === 'Yes' ? 'Standard met' : met === 'No' ? 'Standard not met' : 'No verdict';
  const verdictClass = met === 'Yes' ? 'is-met' : met === 'No' ? 'is-miss' : 'is-na';
  const reason = noComparisonReason(row);
  const notes = figureNote(row);
  // a standard in words with no numeric benchmark is not "no standard"
  const worded = !!row.standard_in_regulation?.trim() && row.standard_in_regulation.trim().toUpperCase() !== 'N/A';

  // the same strings the record has always shown under "Share within the time limit" and
  // "Required level", unchanged: no shorter form can be made from the sheet's own words
  // without rewording them
  const reported = row.reported_data_standardised != null ? `${row.reported_data_standardised} ${row.reported_data_standardised_unit ?? ''}`.trim() : null;
  const required = row.standard_standardised_value != null ? `${row.standard_standardised_value} ${row.standard_standardised_unit ?? ''}`.trim() : null;

  return (
    <aside className="asp-record">
      <header>
        {/* the DISCOM's own series colour, from the same list the chart and legend draw with */}
        <h3 style={color ? { color } : undefined}>
          {row.discom} · {fyLabel(row.financial_year)}
          {row.period !== 'FY' && <span className="asp-record-period">{row.period}</span>}
        </h3>
        <div className="asp-verdict-line">
          <span className="asp-verdict-label">Standard met?</span>
          <p className={`asp-verdict ${verdictClass}`}>{hasStandard ? verdict : worded ? 'No benchmark set' : 'No standard specified'}</p>
        </div>
      </header>

      <dl className="asp-summary">
        <div>
          <dt>Reported</dt>
          <dd>{show(reported)}</dd>
        </div>
        <div>
          <dt>Required</dt>
          <dd>{show(required)}</dd>
        </div>
      </dl>

      {verdictClass === 'is-na' && reason && (
        <div className="asp-callout asp-callout--why">
          <p className="asp-callout-head">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M5.6 5.6l12.8 12.8" />
            </svg>
            Why no comparison is possible
          </p>
          <p className="asp-callout-body">{reason}</p>
        </div>
      )}

      {notes && (
        <div className="asp-callout asp-callout--note">
          <p className="asp-callout-head">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8h.01M11 11.5h1v5" />
            </svg>
            Note
          </p>
          <p className="asp-callout-body">{notes}</p>
        </div>
      )}
    </aside>
  );
}

const RECORD_TABS = [
  { key: 'about', label: 'About this indicator' },
  { key: 'standard', label: 'The standard' },
] as const;
type RecordTab = (typeof RECORD_TABS)[number]['key'];

/** The full-width card under the chart: the indicator's definition and the standard as the
 * regulation writes it, one tab at a time. */
function ServiceRecordTabs({ row }: { row: ServiceRow }) {
  const [tab, setTab] = useState<RecordTab>('about');
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const last = RECORD_TABS.length - 1;
    const next = e.key === 'ArrowRight' ? (i === last ? 0 : i + 1) : e.key === 'ArrowLeft' ? (i === 0 ? last : i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
    if (next == null) return;
    e.preventDefault();
    setTab(RECORD_TABS[next].key);
    tabRefs.current[next]?.focus();
  }

  return (
    <section className="asp-record-tabs">
      <div className="asp-tablist" role="tablist" aria-label="Indicator details">
        {RECORD_TABS.map((t, i) => (
          <button
            key={t.key}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`asp-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`asp-tabpanel-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1}
            className={`asp-tab${tab === t.key ? ' is-on' : ''}`}
            onClick={() => setTab(t.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {RECORD_TABS.map((t) => (
        <div key={t.key} role="tabpanel" id={`asp-tabpanel-${t.key}`} aria-labelledby={`asp-tab-${t.key}`} hidden={tab !== t.key} tabIndex={0} className="asp-tabpanel">
          {t.key === 'about' ? (
            <>
              <Field label="What it covers" value={row.indicator_definition} />
              <Field label="Regulation in force" value={row.applicable_regulation} />
            </>
          ) : (
            <>
              <Field label="As set out in the regulation" value={row.standard_in_regulation} />
              <Field
                label="Required level"
                value={row.standard_standardised_value != null ? `${row.standard_standardised_value} ${row.standard_standardised_unit ?? ''}`.trim() : null}
              />
            </>
          )}
        </div>
      ))}
    </section>
  );
}

export function Field({ label, value, strong }: { label: string; value: string | number | null | undefined; strong?: boolean }) {
  return (
    <p className={`asp-field${strong ? ' asp-field--strong' : ''}`}>
      <span>{label}</span>
      <b>{show(value)}</b>
    </p>
  );
}
