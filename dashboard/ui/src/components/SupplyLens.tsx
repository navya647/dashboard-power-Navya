'use client';

import { useMemo, useState } from 'react';
import { fyLabel } from '@/lib/format';
import {
  STAGE_BLURB,
  STAGE_LABEL,
  STAGE_ORDER,
  VERDICT_LABEL,
  gridFor,
  mandateTally,
  metParts,
  stageTally,
  supplyDiscoms,
  urlsIn,
  indicatorsNotInRegulation,
} from '@/lib/supply';
import type { SupplyData, SupplyRow } from '@/lib/types';
import { AspectHead, Field } from './ServiceLens';

/** The SUPPLY aspect of a state: "is there a rule for this at all, and did anyone report
 * against it?", drawn as an accountability chain.
 *
 * DELIBERATELY NOT A CHART. The source workbook is a complete grid — every DISCOM, every year,
 * all five reliability indicators, 500 cells, no gaps — and what it mostly records is where
 * the chain stops: 101 cells where the indicator is not in the state's regulation, 184 where
 * it is but nothing was reported, 160 where something was reported but no numerical benchmark
 * exists to read it against, and 55, in two states only, where a comparison is possible. The
 * figures that do exist are written in whatever the source used ("9304 minutes", "Q1: 2.71 …
 * (hours/consumer assumed; unit not printed)"), so putting them on one axis would manufacture
 * a comparability the workbook spends its text denying.
 *
 * So this view shows the grid as a grid: one cell per DISCOM-year-indicator, coloured by how
 * far the chain got, and the full written record of whichever cell you click. Every number
 * stays inside the sentence it arrived in.
 */
export default function SupplyLens({ data, state }: { data: SupplyData; state: string }) {
  const rows = useMemo(() => data.rows.filter((r) => r.state === state), [data, state]);
  const discoms = supplyDiscoms(data, state);
  const [openId, setOpenId] = useState<string | null>(null);

  const selected = (openId && rows.find((r) => r.id === openId)) || null;
  const tally = stageTally(rows);
  const mandate = mandateTally(rows.filter((r) => r.stage !== 'not_applicable'));
  const missing = indicatorsNotInRegulation(rows, data.indicators);

  return (
    <div className="asp asp--supply">
      <AspectHead
        title="Quality and Reliability of Supply"
        lede={[
          'How often supply is interrupted, for how long, and whether voltage and hours of supply hold up.',
          'These indicators are not charted, because for most licensees and years there is no figure that can be measured against a standard — either the indicator is not in the state’s regulation, nothing was reported against it, or the regulation sets no numerical benchmark.',
          'Each square below shows where that indicator stands, year by year.',
        ]}
        stats={[
          { n: tally.not_applicable, of: rows.length, label: 'not in the state’s regulation' },
          { n: tally.not_reported, of: rows.length, label: 'in the regulation, nothing reported' },
          { n: tally.not_comparable, of: rows.length, label: 'reported, no standard to compare with' },
          { n: tally.compared, of: rows.length, label: 'reported and comparable' },
        ]}
      />

      <ChainBar tally={tally} total={rows.length} />

      <p className="asp-chain-read">
        {missing.length > 0 && (
          <>
            <b>{missing.join(', ')}</b> {missing.length === 1 ? 'is' : 'are'} not named in this state’s Standards of Performance regulation in any year covered here.{' '}
          </>
        )}
        Of the {mandate.mandated + mandate.notMandated + mandate.na} indicator-years that do apply here, the regulation explicitly requires reporting for {mandate.mandated}.
      </p>

      <div className="asp-matrices">
        {discoms.map((d) => {
          const grid = gridFor(rows, d.code, data.indicators, data.years);
          return (
            <section key={d.code} className="asp-matrix">
              <header>
                <h3>{d.code}</h3>
                <p>{d.name}</p>
              </header>
              <div className="asp-grid" style={{ gridTemplateColumns: `minmax(118px, 160px) repeat(${data.years.length}, minmax(0, 1fr))` }}>
                <span />
                {data.years.map((y) => (
                  <span key={y} className="asp-grid-col">
                    {fyLabel(y)}
                  </span>
                ))}
                {data.indicators.map((ind, i) => (
                  <GridRow
                    key={ind}
                    indicator={ind}
                    cells={grid[i]}
                    openId={openId}
                    onOpen={(id) => setOpenId((prev) => (prev === id ? null : id))}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <StageKey />

      {selected ? <SupplyRecord row={selected} onClose={() => setOpenId(null)} /> : <p className="asp-hint">Select any square above for the detail behind it — what the regulation requires, what was reported, and whether the two can be compared.</p>}
    </div>
  );
}

/** The four stages as one proportional bar: how the state's cells divide between them. A count
 * rendered to width, not a score. */
function ChainBar({ tally, total }: { tally: Record<string, number>; total: number }) {
  if (!total) return null;
  return (
    <div className="asp-chainbar" role="img" aria-label={STAGE_ORDER.map((s) => `${STAGE_LABEL[s]}: ${tally[s]}`).join(', ')}>
      {STAGE_ORDER.map((s) =>
        tally[s] ? (
          <span key={s} className={`asp-chainseg stage-${s}`} style={{ flexGrow: tally[s] }} title={`${STAGE_LABEL[s]}: ${tally[s]} of ${total}`}>
            <b>{tally[s]}</b>
            <i>{STAGE_LABEL[s]}</i>
          </span>
        ) : null,
      )}
    </div>
  );
}

function GridRow({
  indicator,
  cells,
  openId,
  onOpen,
}: {
  indicator: string;
  cells: (SupplyRow | null)[];
  openId: string | null;
  onOpen: (id: string) => void;
}) {
  return (
    <>
      <span className="asp-grid-name">{indicator}</span>
      {cells.map((cell, i) =>
        cell ? (
          <button
            key={i}
            type="button"
            className={`asp-cellbox stage-${cell.stage}${cell.stage === 'compared' ? ` verdict-${cell.verdict}` : ''}${cell.id === openId ? ' is-on' : ''}`}
            onClick={() => onOpen(cell.id)}
            title={`${indicator} · ${fyLabel(cell.financial_year)} — ${STAGE_LABEL[cell.stage]}${cell.stage === 'compared' ? `, ${VERDICT_LABEL[cell.verdict]}` : ''}`}
          >
            <span className="asp-cellbox-mark" aria-hidden="true" />
            <span className="sr-only">
              {indicator} {fyLabel(cell.financial_year)}: {STAGE_LABEL[cell.stage]}
            </span>
          </button>
        ) : (
          <span key={i} className="asp-cellbox is-missing" />
        ),
      )}
    </>
  );
}

function StageKey() {
  return (
    <ul className="asp-key">
      {STAGE_ORDER.map((s) => (
        <li key={s}>
          <i className={`asp-key-swatch stage-${s}`} />
          <b>{STAGE_LABEL[s]}</b>
          <span>{STAGE_BLURB[s]}</span>
        </li>
      ))}
      <li>
        <i className="asp-key-swatch stage-compared verdict-met" />
        <b>Met / not met</b>
        <span>A dot marks whether the standard was met. Where that differs from quarter to quarter, each quarter is listed in the detail below.</span>
      </li>
    </ul>
  );
}

const show = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? 'N/A' : String(v));

/** One cell's full record. Every column of the sheet, in its own order and its own words: this
 * is the point of the view, because for 445 of the 500 cells the words are all there is. */
function SupplyRecord({ row, onClose }: { row: SupplyRow; onClose: () => void }) {
  const parts = metParts(row);
  const regUrls = urlsIn(row.regulation_urls);
  const dataUrls = urlsIn(row.reported_urls);

  return (
    <section className="asp-record asp-record--wide">
      <header>
        <h3>
          {row.indicator} · {row.discom_code} · {fyLabel(row.financial_year)}
        </h3>
        <p className={`asp-verdict stage-${row.stage}${row.stage === 'compared' ? ` verdict-${row.verdict}` : ''}`}>{STAGE_LABEL[row.stage]}</p>
        <button type="button" className="asp-record-close" onClick={onClose} aria-label="Close record">
          ×
        </button>
      </header>

      <div className="asp-record-cols">
        <div>
          <h4>Is it in the regulation?</h4>
          <Field label="Applicable" value={row.applicable} strong />
          {row.applicable?.toUpperCase() === 'N' ? (
            <Field label="Why not" value={row.not_applicable_why} />
          ) : (
            <>
              <Field label="Indicator, as defined" value={row.definition} />
              <Field label="Scope" value={row.scope} />
              <Field label="Applicable regulation" value={row.regulation} />
              <Field label="What the standard specifies" value={row.standard_specifies} />
              <Field label="Is reporting explicitly mandated?" value={row.reporting_mandated} strong />
            </>
          )}
        </div>

        <div>
          <h4>What was reported</h4>
          <Field label="Reported data, exactly as reported" value={row.reported_data} strong />
          {row.reported_sources && row.reported_sources !== 'N/A' && <Field label="Reporting" value={row.reported_sources} />}
        </div>

        <div>
          <h4>Can it be measured against the standard?</h4>
          <Field label="Comparison possible" value={row.comparison_possible} strong />
          {parts.length > 0 ? (
            <div className="asp-field asp-field--list">
              <span>Was the standard met?</span>
              <ul>
                {parts.map((p, i) => (
                  <li key={i}>
                    {p.label && <b>{p.label}</b>}
                    {p.text}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <Field label="Was the standard met?" value={row.standard_met} />
          )}
          <Field label="If not, why not" value={row.why_not_comparable} />
        </div>
      </div>

      {(regUrls.length > 0 || dataUrls.length > 0) && (
        <div className="asp-links">
          {regUrls.length > 0 && (
            <p>
              <span>Regulation pages</span>
              {regUrls.map((u) => (
                <a key={u} href={u} target="_blank" rel="noreferrer noopener">
                  {new URL(u).hostname}
                </a>
              ))}
            </p>
          )}
          {dataUrls.length > 0 && (
            <p>
              <span>Reported-data pages</span>
              {dataUrls.map((u) => (
                <a key={u} href={u} target="_blank" rel="noreferrer noopener">
                  {new URL(u).hostname}
                </a>
              ))}
            </p>
          )}
        </div>
      )}
      <p className="asp-record-id">{show(row.indicator_name)}</p>
    </section>
  );
}
