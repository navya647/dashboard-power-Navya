'use client';

import '@/lib/chartSetup';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Line } from 'react-chartjs-2';
import { MAP_HREF } from '@/lib/routes';
import { useData } from '@/lib/DataContext';
import { CATEGORICAL } from '@/lib/colors';
import { cssVar, useThemeTick } from '@/lib/chartTheme';
import { fyLabel } from '@/lib/format';
import { seriesIn, seriesStrength, type ServiceSeries, displayName } from '@/lib/service';
import { STAGE_LABEL, STAGE_ORDER, stageTally } from '@/lib/supply';
import type { ServiceRow, SupplyData } from '@/lib/types';

/** Compare (/compare?states=…), rebuilt December 2026 for the two-aspect architecture.
 *
 * Comparing states is where the difference between the two aspects bites hardest, so the page
 * compares them differently rather than pretending to one method:
 *
 *   Service   states word their indicators differently, but the workbook files every one of
 *             them under four shared groups and standardises the figure to one unit. So the
 *             comparison is at group level: every state's series is drawn as its own line,
 *             labelled with the state, the DISCOM and that state's own wording. Nothing is
 *             averaged across states and no two states' wordings are treated as the same
 *             indicator — they are simply laid side by side in one unit.
 *
 *   Supply    there is nothing to lay side by side: a comparable figure exists in two of the
 *             seven states. What does compare is how far each state's regulation and reporting
 *             get, so the comparison is the chain itself, state by state and indicator by
 *             indicator.
 */
interface Props {
  states: string[];
}

type Aspect = 'service' | 'supply';

export default function CompareView({ states }: Props) {
  const { service, supply, loading, error } = useData();
  const router = useRouter();
  const [aspect, setAspect] = useState<Aspect>('service');

  const back = (
    <button type="button" className="back-btn" onClick={() => router.push(MAP_HREF)}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 12H5M12 19l-7-7 7-7" />
      </svg>
      Back to Map
    </button>
  );

  if (loading) return <p className="detail-placeholder">Loading…</p>;
  if (error || (!service && !supply)) return <p className="detail-placeholder">Could not load dashboard data.</p>;

  if (states.length < 2) {
    return (
      <div className="state-page">
        <p className="detail-placeholder">Pick at least two states to compare from the map.</p>
        {back}
      </div>
    );
  }

  const inService = states.filter((s) => service?.rows.some((r) => r.state === s));
  const inSupply = states.filter((s) => supply?.rows.some((r) => r.state === s));
  const shown: Aspect = aspect === 'supply' && inSupply.length >= 2 ? 'supply' : 'service';

  return (
    <div className="state-page">
      <div className="state-topbar">
        {back}
        <div className="breadcrumb">
          India Power Supply, Service Quality and Safety Dashboard <span>/</span> <b>Compare</b>
        </div>
      </div>

      <header className="state-hero state-hero--compact">
        <div className="state-hero-title">
          <div className="state-hero-text">
            <h1>Comparing {states.join(', ')}</h1>
            <p className="state-hero-meta">
              The two aspects compare differently: one by the figures reported, one by how far each state’s rules and reporting reach.
            </p>
          </div>
        </div>
      </header>

      <nav className="asp-switch" aria-label="Aspect">
        <button type="button" className={`asp-switch-btn${shown === 'service' ? ' is-on' : ''}`} disabled={inService.length < 2} onClick={() => setAspect('service')}>
          <b>Quality of Service</b>
          <span>{inService.length < 2 ? 'Fewer than two of the selected states are covered here' : `Reported figures side by side · ${inService.length} of ${states.length} states`}</span>
        </button>
        <button type="button" className={`asp-switch-btn${shown === 'supply' ? ' is-on' : ''}`} disabled={inSupply.length < 2} onClick={() => setAspect('supply')}>
          <b>Quality of Supply</b>
          <span>{inSupply.length < 2 ? 'Fewer than two of the selected states are covered here' : `How far the rules and reporting reach · ${inSupply.length} of ${states.length} states`}</span>
        </button>
      </nav>

      {shown === 'service' && service && inService.length >= 2 && <ServiceCompare states={inService} />}
      {shown === 'supply' && supply && inSupply.length >= 2 && <SupplyCompare data={supply} states={inSupply} />}
      {shown === 'service' && inService.length < 2 && (
        <p className="detail-placeholder">Fewer than two of the chosen states are covered yet. Pick two tracked states to compare.</p>
      )}
    </div>
  );
}

/* ── service: one group, every state's own series as its own line ───────────────────────── */

interface CompareLine {
  key: string;
  label: string;
  state: string;
  color: string;
  standard: number | null;
  unit: string | null;
  points: (ServiceRow | null)[];
}

function ServiceCompare({ states }: { states: string[] }) {
  const { service } = useData();
  const tick = useThemeTick();
  const rows = useMemo(() => service?.rows.filter((r) => states.includes(r.state)) ?? [], [service, states]);
  const groups = (service?.groups ?? []).filter((g) => states.every((s) => rows.some((r) => r.state === s && r.indicator_group === g)));
  const [group, setGroup] = useState(groups[0] ?? '');
  const activeGroup = groups.includes(group) ? group : groups[0];

  // one entry per state × series, strongest series of each state ticked by default
  const perState = useMemo(() => {
    return states.map((state) => {
      const all = seriesIn(rows.filter((r) => r.state === state && r.indicator_group === activeGroup))
        .filter((s) => s.yearsWithFigures.length > 0)
        .sort((a, b) => seriesStrength(b) - seriesStrength(a));
      return { state, series: all };
    });
  }, [rows, states, activeGroup]);

  const defaults = useMemo(() => perState.flatMap((p) => (p.series[0] ? [`${p.state}||${p.series[0].key}`] : [])), [perState]);
  const [picked, setPicked] = useState<string[] | null>(null);
  const on = picked ?? defaults;

  if (!activeGroup) {
    return <p className="detail-placeholder">These states have no service in common to compare.</p>;
  }

  const years = service?.years ?? [];
  const lines: CompareLine[] = [];
  let hue = 0;
  for (const { state, series } of perState) {
    for (const s of series) {
      const key = `${state}||${s.key}`;
      if (!on.includes(key)) continue;
      const color = CATEGORICAL[hue % CATEGORICAL.length];
      hue += 1;
      for (const code of s.discoms) {
        const mine = s.rows.filter((r) => r.discom === code && r.period_kind === 'FY');
        const points = years.map((y) => mine.find((r) => r.financial_year === y && r.value != null) ?? null);
        if (points.some(Boolean)) {
          lines.push({
            key: `${key}||${code}`,
            label: `${state} · ${code}`,
            state,
            color: CATEGORICAL[(hue - 1 + lines.filter((l) => l.state === state).length) % CATEGORICAL.length] ?? color,
            standard: s.standard,
            unit: s.unit,
            points,
          });
        }
      }
    }
  }

  const units = [...new Set(lines.map((l) => l.unit).filter(Boolean) as string[])];
  const mainUnit = units[0] ?? null;
  const drawn = lines.filter((l) => l.unit === mainUnit);
  const offUnit = lines.length - drawn.length;
  const standards = [...new Set(drawn.map((l) => l.standard).filter((v): v is number => v != null))];

  return (
    <div className="asp asp--service">
      <div className="asp-groups" role="tablist" aria-label="Indicator group">
        {groups.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={g === activeGroup} className={g === activeGroup ? 'is-on' : ''} onClick={() => { setGroup(g); setPicked(null); }}>
            {g}
          </button>
        ))}
      </div>

      <p className="asp-chain-read">
        States name these services differently, so each one is drawn as its own line, labelled with the state and the licensee. Nothing is averaged across states, and no two states’ indicators are treated as the same thing.
      </p>

      <section className="asp-chartcard">
        <header className="asp-chartcard-head">
          <h3>{activeGroup}</h3>
          <p className="asp-axis">
            {mainUnit ?? 'No standardised unit'}
            {standards.length === 1 ? ` · Standard: ${standards[0]}%` : standards.length > 1 ? ` · Standards differ by state: ${standards.join(', ')}` : ' · No standard specified'}
          </p>
        </header>

        {drawn.length === 0 ? (
          <p className="asp-nochart">None of the selected indicators has a reported figure.</p>
        ) : (
          <CompareChart key={`${activeGroup}-${tick}`} labels={years.map(fyLabel)} lines={drawn} standards={standards} unit={mainUnit} />
        )}

        {offUnit > 0 && (
          <p className="asp-legend-note">
            {offUnit} further line{offUnit === 1 ? ' is' : 's are'} reported in a different unit and {offUnit === 1 ? 'is' : 'are'} left off this chart rather than converted onto the same scale.
          </p>
        )}

        <div className="asp-legend">
          <div className="asp-legend-keys">
            {drawn.map((l) => (
              <span key={l.key} className="asp-legend-static">
                <i style={{ background: l.color }} />
                {l.label}
              </span>
            ))}
          </div>
        </div>
      </section>

      <div className="asp-picklist">
        {perState.map(({ state, series }) => (
          <div key={state}>
            <h4>{state}</h4>
            {series.length === 0 && <p className="asp-legend-note">No reported figures here.</p>}
            {series.map((s) => {
              const key = `${state}||${s.key}`;
              return (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={on.includes(key)}
                    onChange={() => setPicked((prev) => {
                      const base = prev ?? defaults;
                      return base.includes(key) ? base.filter((k) => k !== key) : [...base, key];
                    })}
                  />
                  <span>
                    {s.name}
                    {s.subType ? ` — ${s.subType}` : ''}
                  </span>
                </label>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function CompareChart({ labels, lines, standards, unit }: { labels: string[]; lines: CompareLine[]; standards: number[]; unit: string | null }) {
  const grid = cssVar('--chart-grid', 'rgba(18,23,42,0.05)');
  const tooltipBg = cssVar('--chart-tooltip-bg', '#1c2127');
  const benchColor = cssVar('--chart-benchmark', 'rgba(17,17,17,0.72)');
  const isPct = !!unit && unit.trim().startsWith('%');

  return (
    <div className="asp-chart">
      <Line
        data={{
          labels,
          datasets: [
            ...lines.map((l) => ({
              label: l.label,
              data: l.points.map((r) => r?.value ?? null),
              borderColor: l.color,
              backgroundColor: l.color,
              borderWidth: 2,
              spanGaps: true,
              pointRadius: 4,
              pointHoverRadius: 7,
              pointBackgroundColor: l.points.map((r) => (r && l.standard != null ? (r.standard_met === 'Yes' ? cssVar('--good', '#0ca30c') : r.standard_met === 'No' ? cssVar('--critical', '#d03b3b') : l.color) : 'transparent')),
              pointBorderColor: l.color,
              pointBorderWidth: 2,
            })),
            // each distinct standard among the drawn lines, as its own dotted line
            ...standards.map((v) => ({
              label: `Standard ${v}`,
              data: labels.map(() => v),
              borderColor: benchColor,
              backgroundColor: benchColor,
              borderWidth: 1.5,
              borderDash: [5, 4],
              pointRadius: 0,
              pointHoverRadius: 0,
            })),
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 400 },
          interaction: { mode: 'nearest', intersect: true },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: tooltipBg,
              displayColors: false,
              callbacks: {
                title: (items) => `${items[0]?.dataset.label} · ${items[0]?.label}`,
                label: (c) => {
                  const row = lines[c.datasetIndex]?.points[c.dataIndex];
                  if (!row) return '';
                  return `${row.value}${isPct ? '%' : ''}`;
                },
                afterLabel: (c) => {
                  const row = lines[c.datasetIndex]?.points[c.dataIndex];
                  if (!row) return '';
                  return [displayName(row.indicator_name_as_in_file), row.sub_type ?? '', lines[c.datasetIndex].standard != null ? `Standard met: ${row.standard_met ?? 'N/A'}` : 'No standard specified'].filter(Boolean);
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

/* ── supply: the chain, state by state ──────────────────────────────────────────────────── */

function SupplyCompare({ data, states }: { data: SupplyData; states: string[] }) {
  const rows = data.rows.filter((r) => states.includes(r.state));

  return (
    <div className="asp asp--supply">
      <p className="asp-chain-read">
        There is no like-for-like figure to set side by side here: for most licensees and years, either the indicator is not in the state’s regulation, nothing was reported against it, or the regulation sets no numerical benchmark. What these states can be compared on is how far each one’s rules and reporting reach.
      </p>

      <div className="asp-compare-chains">
        {states.map((state) => {
          const mine = rows.filter((r) => r.state === state);
          const tally = stageTally(mine);
          return (
            <section key={state}>
              <h4>
                {state} <span>{mine.length} indicator-years</span>
              </h4>
              <div className="asp-chainbar">
                {STAGE_ORDER.map((s) =>
                  tally[s] ? (
                    <span key={s} className={`asp-chainseg stage-${s}`} style={{ flexGrow: tally[s] }} title={`${STAGE_LABEL[s]}: ${tally[s]}`}>
                      <b>{tally[s]}</b>
                      <i>{STAGE_LABEL[s]}</i>
                    </span>
                  ) : null,
                )}
              </div>
            </section>
          );
        })}
      </div>

      <h4 className="asp-matrix-title">Indicator by indicator</h4>
      <p className="asp-legend-note">
        Each bar covers one state’s licensees across every year, divided by how far that indicator gets.
      </p>
      <div className="asp-compare-grid" style={{ gridTemplateColumns: `minmax(120px, 160px) repeat(${states.length}, minmax(0, 1fr))` }}>
        <span />
        {states.map((s) => (
          <span key={s} className="asp-grid-col">
            {s}
          </span>
        ))}
        {data.indicators.map((ind) => (
          <IndicatorChainRow key={ind} indicator={ind} states={states} rows={rows} />
        ))}
      </div>

      <ul className="asp-key">
        {STAGE_ORDER.map((s) => (
          <li key={s}>
            <i className={`asp-key-swatch stage-${s}`} />
            <b>{STAGE_LABEL[s]}</b>
            <span />
          </li>
        ))}
      </ul>
    </div>
  );
}

function IndicatorChainRow({ indicator, states, rows }: { indicator: string; states: string[]; rows: SupplyData['rows'] }) {
  return (
    <>
      <span className="asp-grid-name">{indicator}</span>
      {states.map((state) => {
        const mine = rows.filter((r) => r.state === state && r.indicator === indicator);
        const tally = stageTally(mine);
        return (
          <div key={state} className="asp-chainbar asp-chainbar--mini">
            {STAGE_ORDER.map((s) =>
              tally[s] ? (
                <span key={s} className={`asp-chainseg stage-${s}`} style={{ flexGrow: tally[s] }} title={`${state} · ${indicator} — ${STAGE_LABEL[s]}: ${tally[s]} of ${mine.length}`}>
                  <b>{tally[s]}</b>
                </span>
              ) : null,
            )}
          </div>
        );
      })}
    </>
  );
}

export type { ServiceSeries };
