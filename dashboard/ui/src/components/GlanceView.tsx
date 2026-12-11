'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useData } from '@/lib/DataContext';
import { fyLabel } from '@/lib/format';
import { slugify } from '@/lib/slug';
import { seriesIn, displayName } from '@/lib/service';
import { STAGE_LABEL, STAGE_ORDER, stageTally } from '@/lib/supply';
import type { ServiceRow, SupplyData } from '@/lib/types';

/** Quick comparison (/glance): the whole country at once, in both aspects.
 *
 * Rebuilt December 2026. The previous version compared SAIDI, SAIFI and transformer-failure
 * figures across DISCOMs from a hand-picked shortlist. Those indicators now live in the supply
 * workbook, which records for each of them whether a comparison is possible at all — and for
 * most of them, in most states, it is not. Comparing them on one axis is exactly what that
 * workbook's text rules out, so this page no longer does it.
 *
 * What it does instead:
 *   Service  one chart per indicator group and year: every DISCOM's figure in the one unit the
 *            workbook standardises them to, grouped by state, each bar against its own state's
 *            standard. Sorted by value; a DISCOM with no figure that year is simply absent.
 *   Supply   the national chain: for each reliability indicator, how many of the 500 cells
 *            reach each step, broken down by state. No figures, by design.
 */
interface Props {
  initialIndicator: string | null;
  initialYear: string | null;
}

type Aspect = 'service' | 'supply';

export default function GlanceView({ initialIndicator, initialYear }: Props) {
  const { service, supply, loading, error } = useData();
  const [aspect, setAspect] = useState<Aspect>('service');

  return (
    <div className="methodology-page about-page qcn-page">
      <h1 className="method-hero-title abt-title">Quick comparison</h1>
      <p className="gl-lede">
        Every tracked licensee on one screen. The two aspects answer different questions, because what is published about each one supports different questions.
      </p>

      <nav className="asp-switch" aria-label="Aspect">
        <button type="button" className={`asp-switch-btn${aspect === 'service' ? ' is-on' : ''}`} onClick={() => setAspect('service')}>
          <b>Quality of Service</b>
          <span>Who handled the most cases within the time limit</span>
        </button>
        <button type="button" className={`asp-switch-btn${aspect === 'supply' ? ' is-on' : ''}`} onClick={() => setAspect('supply')}>
          <b>Quality of Supply</b>
          <span>How far the rules and the reporting reach</span>
        </button>
      </nav>

      {loading && <p className="detail-placeholder">Loading dashboard data…</p>}
      {error && <p className="detail-placeholder">Could not load dashboard data: {error}</p>}
      {!loading && !error && aspect === 'service' && service && <ServiceGlance initialIndicator={initialIndicator} initialYear={initialYear} />}
      {!loading && !error && aspect === 'supply' && supply && <SupplyGlance data={supply} />}
    </div>
  );
}

interface Bar {
  state: string;
  discom: string;
  value: number;
  standard: number | null;
  met: string | null;
  label: string;
  row: ServiceRow;
}

function ServiceGlance({ initialIndicator, initialYear }: Props) {
  const { service } = useData();
  const groups = service?.groups ?? [];
  const [group, setGroup] = useState(() => groups.find((g) => g === initialIndicator) ?? groups[0] ?? '');

  // only years in which this group actually has figures (user rule: never offer an empty year)
  const years = useMemo(
    () => [...new Set((service?.rows ?? []).filter((r) => r.indicator_group === group && r.period_kind === 'FY' && r.value != null).map((r) => r.financial_year))].sort(),
    [service, group],
  );
  const [yearPick, setYear] = useState(initialYear);
  const year = yearPick && years.includes(yearPick) ? yearPick : years[years.length - 1];

  // One bar per reported figure — where a DISCOM reports several indicators in a group, each
  // gets its own bar rather than an average. Only figures the workbook standardised to a share
  // are drawn: a figure in any other unit (Andhra Pradesh counts consumers eligible for
  // automatic compensation, not a percentage) is held back rather than put on the same axis.
  const { bars, otherUnit } = useMemo(() => {
    const out: Bar[] = [];
    const other = new Map<string, string[]>();
    if (!service || !year) return { bars: out, otherUnit: other };
    for (const r of service.rows) {
      if (r.indicator_group !== group || r.financial_year !== year || r.period_kind !== 'FY' || r.value == null) continue;
      if (!r.reported_data_standardised_unit?.startsWith('%')) {
        const unit = r.reported_data_standardised_unit ?? 'no unit recorded';
        const list = other.get(r.state) ?? other.set(r.state, []).get(r.state)!;
        if (!list.includes(unit)) list.push(unit);
        continue;
      }
      out.push({
        state: r.state,
        discom: r.discom,
        value: r.value,
        standard: r.standard_value,
        met: r.standard_met,
        label: `${displayName(r.indicator_name_as_in_file)}${r.sub_type ? ` — ${r.sub_type}` : ''}`,
        row: r,
      });
    }
    out.sort((a, b) => b.value - a.value);
    return { bars: out, otherUnit: other };
  }, [service, group, year]);

  const byState = useMemo(() => {
    const map = new Map<string, Bar[]>();
    for (const b of bars) (map.get(b.state) ?? map.set(b.state, []).get(b.state)!).push(b);
    return [...map.entries()];
  }, [bars]);

  // three different situations, kept apart: drawn above, reported in another unit, nothing at all
  const noFigures = (service?.states ?? []).filter((s) => !byState.some(([st]) => st === s) && !otherUnit.has(s));
  const elsewhere = [...otherUnit.entries()].filter(([s]) => !byState.some(([st]) => st === s));

  if (!groups.length) return <p className="detail-placeholder">No service data loaded.</p>;

  return (
    <div className="qcn">
      <div className="asp-groups" role="tablist" aria-label="Indicator group">
        {groups.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={g === group} className={g === group ? 'is-on' : ''} onClick={() => { setGroup(g); setYear(null); }}>
            {g}
          </button>
        ))}
      </div>

      <div className="qcn-yearbar">
        <span>Financial year</span>
        {years.map((y) => (
          <button key={y} type="button" className={y === year ? 'is-on' : ''} onClick={() => setYear(y)}>
            {fyLabel(y)}
          </button>
        ))}
        {!years.length && <em>No figures reported for this group in any year.</em>}
      </div>

      {bars.length > 0 && (
        <p className="asp-legend-note qcn-note">
          Each figure is the share of cases handled within the time limit the regulation sets. A bar is green or red only where that state’s regulation sets a required level and a verdict follows from it; otherwise the bar is plain and carries no judgement.
        </p>
      )}

      <div className="qcn-blocks">
        {byState.map(([state, list]) => (
          <section key={state} className="qcn-block">
            <h3>
              <Link href={`/state/${slugify(state)}`}>{state}</Link>
              <span>{list.length} reported figure{list.length === 1 ? '' : 's'}</span>
            </h3>
            {list.map((b, i) => (
              <div key={i} className="qcn-bar">
                <span className="qcn-bar-name" title={`${b.discom} — ${b.label}`}>
                  <b>{b.discom}</b>
                  <em>{b.label}</em>
                </span>
                <span className="qcn-bar-track">
                  <span
                    className={`qcn-bar-fill${b.standard == null ? '' : b.met === 'Yes' ? ' is-met' : b.met === 'No' ? ' is-miss' : ''}`}
                    style={{ width: `${Math.max(0, Math.min(100, b.value))}%` }}
                  />
                  {b.standard != null && <span className="qcn-bar-std" style={{ left: `${Math.max(0, Math.min(100, b.standard))}%` }} title={`Standard: ${b.standard}%`} />}
                </span>
                <span className="qcn-bar-value">{b.value}%</span>
              </div>
            ))}
          </section>
        ))}
      </div>

      {elsewhere.length > 0 && (
        <p className="qcn-missing">
          <b>Reported, but not in a share:</b>{' '}
          {elsewhere.map(([state, units]) => `${state} (${units.join('; ')})`).join(', ')}. These are left off the chart rather than converted onto the same scale; they are on those states’ own pages.
        </p>
      )}
      {noFigures.length > 0 && (
        <p className="qcn-missing">
          <b>Nothing reported here:</b> {noFigures.join(', ')}. The standards these states set are on their own pages.
        </p>
      )}
    </div>
  );
}

function SupplyGlance({ data }: { data: SupplyData }) {
  const total = data.rows.length;
  const overall = stageTally(data.rows);

  return (
    <div className="qcn">
      <p className="asp-chain-read">
        These five reliability indicators are not charted, here or anywhere on the site. Across {data.states.length} states, {Object.keys(data.discoms).reduce((n, s) => n + data.discoms[s].length, 0)} licensees and {data.years.length} years, a reported figure can be measured against a standard in {overall.compared} of {total} indicator-years. How far each one reaches is shown below.
      </p>

      <div className="asp-chainbar">
        {STAGE_ORDER.map((s) =>
          overall[s] ? (
            <span key={s} className={`asp-chainseg stage-${s}`} style={{ flexGrow: overall[s] }}>
              <b>{overall[s]}</b>
              <i>{STAGE_LABEL[s]}</i>
            </span>
          ) : null,
        )}
      </div>

      <h3 className="asp-matrix-title">By indicator</h3>
      <div className="asp-compare-grid" style={{ gridTemplateColumns: `minmax(120px, 170px) repeat(${data.states.length}, minmax(0, 1fr))` }}>
        <span />
        {data.states.map((s) => (
          <span key={s} className="asp-grid-col">
            <Link href={`/state/${slugify(s)}`}>{s}</Link>
          </span>
        ))}
        {data.indicators.map((ind) => (
          <Row key={ind} indicator={ind} data={data} />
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

function Row({ indicator, data }: { indicator: string; data: SupplyData }) {
  return (
    <>
      <span className="asp-grid-name">{indicator}</span>
      {data.states.map((state) => {
        const mine = data.rows.filter((r) => r.state === state && r.indicator === indicator);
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

export { seriesIn };
