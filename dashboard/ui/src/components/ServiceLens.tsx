'use client';

import '@/lib/chartSetup';
import { useMemo, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { cssVar, useThemeTick } from '@/lib/chartTheme';
import { fyLabel } from '@/lib/format';
import {
  annualLines,
  periodKindsIn,
  periodLines,
  seriesIn,
  serviceDiscoms,
  sortSeries,
  standardIn,
  type ServiceLine,
  type ServiceSeries,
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

  function pickGroup(next: string) {
    setGroup(next);
    const first = allSeries.find((s) => s.group === next);
    setSeriesKey(first?.key ?? '');
    setSelectedId(null);
  }

  if (!series) return <p className="detail-placeholder">No service standards are listed for this state.</p>;

  const discoms = discomsAll.filter((d) => series.discoms.includes(d.code) && !offDiscoms.includes(d.code));
  const years = data.years.filter((y) => series.years.includes(y));
  const lines = annualLines(series, years, discoms);

  // the selected row drives the detail panel; default to the latest figure on the chart
  const selected: ServiceRow | null =
    (selectedId && series.rows.find((r) => r.id === selectedId)) ||
    [...lines].reverse().flatMap((l) => l.points.filter(Boolean)).slice(-1)[0]?.row ||
    series.rows[0] ||
    null;

  return (
    <div className="asp asp--service">
      <AspectHead
        title="Quality of Service"
        lede="The services a consumer deals with directly: getting a new connection, metering, billing and changing the name on an account. Each standard sets a time limit, and the figures show the share of cases handled within it."
      />

      <div className="asp-groups" role="tablist" aria-label="Indicator group">
        {groups.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={g === group} className={g === group ? 'is-on' : ''} onClick={() => pickGroup(g)}>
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
          }}
        >
          {inGroup.map((s) => (
            <option key={s.key} value={s.key}>
              {s.name}
              {s.subType ? ` — ${s.subType}` : ''}
              {s.yearsWithFigures.length ? '' : ' — no figures reported'}
            </option>
          ))}
        </select>
      </div>

      <div className="asp-body">
        <section className="asp-chartcard">
          <header className="asp-chartcard-head">
            <h3>{series.name}</h3>
            {series.subType && <p className="asp-subtype">{series.subType}</p>}
            <p className="asp-axis">
              {series.unit ?? 'Unit not specified'}
              {series.standard != null ? ` · Standard: ${series.standard}${series.standardUnit?.trim().startsWith('%') ? '%' : ''}` : ' · No standard specified'}
            </p>
          </header>

          {lines.length === 0 ? (
            <p className="asp-nochart">No figures reported for this indicator. The standard it is held to is shown alongside.</p>
          ) : (
            <TrendChart
              key={`${series.key}-${tick}`}
              labels={years.map(fyLabel)}
              lines={lines}
              standard={series.standard}
              unit={series.unit}
              selectedId={selected?.id ?? null}
              onSelect={setSelectedId}
            />
          )}

          <Legend
            discoms={discomsAll.filter((d) => series.discoms.includes(d.code))}
            off={offDiscoms}
            onToggle={(code) => setOffDiscoms((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]))}
            hasStandard={series.standard != null}
          />

          <FinerPeriods series={series} discoms={discoms} selectedId={selected?.id ?? null} onSelect={setSelectedId} />
        </section>

        <ServiceRecord row={selected} />
      </div>
    </div>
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
  lede: string;
  stats?: { n: number; of?: number; label: string }[];
}) {
  return (
    <header className="asp-head">
      <h2>{title}</h2>
      <p className="asp-lede">{lede}</p>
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
  unit,
  selectedId,
  onSelect,
}: {
  labels: string[];
  lines: ServiceLine[];
  standard: number | null;
  unit: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const grid = cssVar('--chart-grid', 'rgba(18,23,42,0.05)');
  const tooltipBg = cssVar('--chart-tooltip-bg', '#1c2127');
  const benchColor = cssVar('--chart-benchmark', 'rgba(17,17,17,0.72)');
  const isPct = !!unit && unit.trim().startsWith('%');
  const hasStandard = standard != null;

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
            ...(hasStandard
              ? [
                  {
                    label: 'Standard',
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
                  if (!p) return `Standard: ${standard}${isPct ? '%' : ''}`;
                  return `${p.value}${isPct ? '%' : ''}`;
                },
                afterLabel: (c) => {
                  const p = lines[c.datasetIndex]?.points[c.dataIndex];
                  if (!p) return '';
                  return hasStandard ? `Standard met: ${p.met ?? 'N/A'}` : 'No standard specified';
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
  hasStandard,
}: {
  discoms: { code: string; color: string }[];
  off: string[];
  onToggle: (code: string) => void;
  hasStandard: boolean;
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
        {hasStandard ? (
          <>
            <i className="asp-dot asp-dot--met" /> Standard met · <i className="asp-dot asp-dot--miss" /> not met · dotted line: the standard
          </>
        ) : (
          <>No standard is specified for this indicator, so no verdict is shown.</>
        )}
      </p>
    </div>
  );
}

const PERIOD_HEADING: Record<'Q' | 'M', string> = { Q: 'Reported by quarter', M: 'Reported by month' };

/** The quarters or months the licensee reported separately, shown as reported and kept apart
 * from the annual figure above (never added into it). */
function FinerPeriods({
  series,
  discoms,
  selectedId,
  onSelect,
}: {
  series: ServiceSeries;
  discoms: { code: string; color: string }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const yearsWithExtra = series.years.filter((y) => periodKindsIn(series, y).length > 0);
  const [year, setYear] = useState<string>(yearsWithExtra[yearsWithExtra.length - 1] ?? '');
  if (!yearsWithExtra.length) return null;
  const activeYear = yearsWithExtra.includes(year) ? year : yearsWithExtra[yearsWithExtra.length - 1];
  const kinds = periodKindsIn(series, activeYear);

  return (
    <div className="asp-finer">
      <div className="asp-finer-head">
        <h4>
          {kinds.map((k) => PERIOD_HEADING[k]).join(' and ')}
          {kinds.length === 1 && standardIn(series, kinds[0]) != null && <em> · Standard: {standardIn(series, kinds[0])}%</em>}
        </h4>
        <div className="asp-years">
          {yearsWithExtra.map((y) => (
            <button key={y} type="button" className={y === activeYear ? 'is-on' : ''} onClick={() => setYear(y)}>
              {fyLabel(y)}
            </button>
          ))}
        </div>
      </div>
      {kinds.map((kind) => {
        const { periods, lines } = periodLines(series, activeYear, kind, discoms);
        if (!lines.length) return null;
        // a quarter is judged against the level set for a quarter, never the year's
        const periodStandard = standardIn(series, kind);
        return (
          <div key={kind} className="asp-strip">
            <div className="asp-strip-grid" style={{ gridTemplateColumns: `90px repeat(${periods.length}, minmax(0, 1fr))` }}>
              <span />
              {periods.map((p) => (
                <span key={p} className="asp-strip-col">
                  {p}
                </span>
              ))}
              {lines.map((l) => (
                <Row key={l.discom} line={l} periods={periods} hasStandard={periodStandard != null} selectedId={selectedId} onSelect={onSelect} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Row({
  line,
  periods,
  hasStandard,
  selectedId,
  onSelect,
}: {
  line: ServiceLine;
  periods: string[];
  hasStandard: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <span className="asp-strip-name" style={{ color: line.color }}>
        {line.discom}
      </span>
      {periods.map((p, i) => {
        const point = line.points[i];
        if (!point) return <span key={p} className="asp-cell is-empty">N/A</span>;
        const mod = !hasStandard ? '' : point.met === 'Yes' ? ' is-met' : point.met === 'No' ? ' is-miss' : '';
        return (
          <button
            key={p}
            type="button"
            className={`asp-cell${mod}${point.row.id === selectedId ? ' is-on' : ''}`}
            onClick={() => onSelect(point.row.id)}
            title={`${line.discom} · ${point.period}: ${point.value}`}
          >
            {point.value}
          </button>
        );
      })}
    </>
  );
}

const show = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? 'N/A' : String(v));

/** The selected figure, with the standard and the definition behind it, all as the source
 * states them. Only the sheet's publishable columns appear: the working references it also
 * carries (clause and page numbers, document and file names, in-document locations,
 * standardisation and annualisation notes, review notes) are internal and stay off the page. */
function ServiceRecord({ row }: { row: ServiceRow | null }) {
  if (!row) return null;
  const met = row.standard_met;
  // the row's own standard, for the row's own period — not the series' or the year's
  const hasStandard = row.standard_value != null;
  const verdict = met === 'Yes' ? 'Standard met' : met === 'No' ? 'Standard not met' : 'No verdict';
  const verdictClass = met === 'Yes' ? 'is-met' : met === 'No' ? 'is-miss' : 'is-na';

  return (
    <aside className="asp-record">
      <header>
        <h3>
          {row.discom} · {fyLabel(row.financial_year)}
          {row.period !== 'FY' && <span className="asp-record-period">{row.period}</span>}
        </h3>
        <p className={`asp-verdict ${verdictClass}`}>{hasStandard ? verdict : 'No standard specified'}</p>
      </header>

      <h4>Reported</h4>
      <Field
        label="Share within the time limit"
        value={row.reported_data_standardised != null ? `${row.reported_data_standardised} ${row.reported_data_standardised_unit ?? ''}`.trim() : null}
        strong
      />
      <Field
        label="As reported"
        value={row.reported_data_as_reported != null ? `${row.reported_data_as_reported} ${row.reported_data_as_reported_unit ?? ''}`.trim() : null}
      />

      <h4>The standard</h4>
      <Field label="As set out in the regulation" value={row.standard_in_regulation} />
      <Field
        label="Required level"
        value={row.standard_standardised_value != null ? `${row.standard_standardised_value} ${row.standard_standardised_unit ?? ''}`.trim() : null}
      />

      <h4>About this indicator</h4>
      <Field label="What it covers" value={row.indicator_definition} />
      <Field label="Regulation in force" value={row.applicable_regulation} />
    </aside>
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
