'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MAP_HREF } from '@/lib/routes';
import { useData } from '@/lib/DataContext';
import { stateHueMap } from '@/lib/colors';
import { stateAspects, stateIsTracked, stateReportedYears } from '@/lib/computations';
import { fyRunsLabel } from '@/lib/format';
import { REGULATORS } from '@/lib/regulators';
import CompilingState from './CompilingState';
import ServiceLens from './ServiceLens';
import SupplyLens from './SupplyLens';
import StateShape from './StateShape';

/** The State page. Since December 2026 it is a page of two aspects, not one dataset.
 *
 * The two source workbooks record two different things and support two different kinds of
 * claim, so the page keeps them apart instead of blending them into one indicator list:
 *
 *   Quality of Service   measurable. Figures already standardised to one unit against a
 *                        numeric standard -> trends, standard lines, verdicts (ServiceLens).
 *   Quality of Supply    mostly not measurable. A complete grid in which the chain usually
 *                        breaks before a comparable number exists -> the chain itself, and the
 *                        written record behind every cell (SupplyLens).
 *
 * A state is offered only the aspects it is actually in: the service workbook covers 13
 * states, the supply workbook 7. A state in neither gets the "being compiled" page.
 */
type Aspect = 'service' | 'supply';

export default function StateDetail({ name }: { name: string }) {
  const { service, supply, geojson, loading, error } = useData();
  const router = useRouter();
  const [aspect, setAspect] = useState<Aspect>('service');

  const aspects = stateAspects(service, supply, name);
  const available: Aspect[] = [...(aspects.service !== 'none' ? (['service'] as const) : []), ...(aspects.supply !== 'none' ? (['supply'] as const) : [])];

  // A client-side move between two state pages reuses this component, so the chosen aspect has
  // to be re-picked for the new state rather than carried over — the new one may not have it.
  const settledFor = useRef<string | null>(null);
  useEffect(() => {
    if (loading) return;
    if (settledFor.current === name) return;
    settledFor.current = name;
    if (available.length) setAspect(available[0]);
  }, [name, loading, available]);

  if (loading) return <p className="detail-placeholder">Loading…</p>;
  if (error || (!service && !supply)) return <p className="detail-placeholder">Could not load dashboard data.</p>;

  const topbar = (
    <div className="state-topbar">
      <button type="button" className="back-btn" onClick={() => router.push(MAP_HREF)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
        Back to Map
      </button>
      <div className="breadcrumb">
        India Power Supply, Service Quality and Safety Dashboard <span>/</span> <b>{name}</b>
      </div>
    </div>
  );

  if (!stateIsTracked(service, supply, name)) {
    return (
      <div className="state-page state-page--empty">
        {topbar}
        <CompilingState name={name} geojson={geojson} />
      </div>
    );
  }

  const stateOrder = service?.states ?? supply?.states ?? [];
  const color = `var(--state-accent, ${stateHueMap(stateOrder)[name] || '#8B1A1A'})`;
  const shown: Aspect = available.includes(aspect) ? aspect : available[0];

  // plain counts of what the two sheets list for this state, never a score
  const serviceDiscoms = service?.discoms[name] ?? [];
  const supplyDiscoms = supply?.discoms[name] ?? [];
  const discomCodes = [...new Set([...serviceDiscoms, ...supplyDiscoms.map((d) => d.code)])];
  const allYears = [...new Set([...(service?.years ?? []), ...(supply?.years ?? [])])].sort();
  const reportedYears = fyRunsLabel(stateReportedYears(service, supply, name), allYears) || 'N/A';

  return (
    <div className="state-page">
      {topbar}

      <header className="state-hero state-hero--compact" style={{ ['--hero-color' as string]: color }}>
        <div className="state-hero-title">
          {geojson && (
            <div className="state-hero-shape" aria-hidden="true">
              <StateShape geojson={geojson} name={name} size={60} color={color} />
            </div>
          )}
          <div className="state-hero-text">
            <h1>{name}</h1>
            <p className="state-hero-meta">
              {discomCodes.length ? `${discomCodes.length} DISCOM${discomCodes.length === 1 ? '' : 's'}` : 'No DISCOMs tracked'} · Reported data {reportedYears}
            </p>
          </div>
        </div>
        {discomCodes.length > 0 && (
          <div className="state-hero-discoms">
            <div className={`hero-discom-list${discomCodes.length >= 5 ? ' hero-discom-list--split' : ''}`}>
              {REGULATORS[name] && (
                <div className="hero-regulator" role="note" aria-label="Regulator">
                  <b>{REGULATORS[name].abbr}</b>
                  <span>{REGULATORS[name].name}</span>
                </div>
              )}
              {(discomCodes.length >= 5
                ? [discomCodes.slice(0, Math.ceil(discomCodes.length / 2)), discomCodes.slice(Math.ceil(discomCodes.length / 2))]
                : [discomCodes]
              ).map((col, ci) => (
                <ul key={ci} aria-label="DISCOMs">
                  {col.map((code) => {
                    const full = supplyDiscoms.find((d) => d.code === code)?.name;
                    return (
                      <li key={code} className={full ? undefined : 'hero-discom-list-fullonly'}>
                        <b>{code}</b>
                        {full && <span>{full}</span>}
                      </li>
                    );
                  })}
                </ul>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* The two aspects. A switch rather than two tabs of one dataset: picking one changes
          what kind of statement the page can make, not just which rows it filters. */}
      <nav className="asp-switch asp-switch--state" aria-label="Aspect">
        {(['service', 'supply'] as const).map((key) => {
          const on = key === shown;
          const has = available.includes(key);
          return (
            <button key={key} type="button" className={`asp-switch-btn${on ? ' is-on' : ''}`} disabled={!has} aria-current={on} onClick={() => setAspect(key)}>
              <b>{key === 'service' ? 'Quality of Service' : 'Quality of Supply'}</b>
              <span>
                {!has
                  ? 'Not covered for this state yet'
                  : key === 'service'
                    ? 'How quickly and reliably a DISCOM handles the services consumers ask for'
                    : 'Interruptions, voltage and hours of supply'}
              </span>
            </button>
          );
        })}
      </nav>

      {/* keyed on the state: both lenses hold their own picks (group, indicator, open cell) in
          useState, and a client-side move between two state pages reuses the component, so
          without this the new state would open on the old one's selection. */}
      {shown === 'service' && service && <ServiceLens key={name} data={service} state={name} />}
      {shown === 'supply' && supply && <SupplyLens key={name} data={supply} state={name} />}
    </div>
  );
}
