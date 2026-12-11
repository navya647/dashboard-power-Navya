"use client";

import { useMemo } from "react";
import { useData } from "@/lib/DataContext";
import { buildGlossary } from "@/lib/glossary";
import { useNoScrollbar } from "@/lib/useNoScrollbar";
import GlossaryList from "./GlossaryList";

/** The Glossary page (/about/glossary, reached from the About page): every indicator in both
 * source workbooks, under its own aspect — service indicators (an obligation with a time limit)
 * and supply indicators (a computed index) are listed apart, because the same word does not
 * mean the same thing on the two sides. Definitions are each source's own. Typography is the
 * Methodology page's (.methodology-page/.kicker/.method-hero-title); one searchable list. */
export default function GlossaryView() {
  const { service, supply, loading, error } = useData();
  const glossary = useMemo(() => buildGlossary(service, supply), [service, supply]);
  useNoScrollbar();

  return (
    <div className="methodology-page about-page">
      <h1 className="method-hero-title abt-title gl-title">Glossary</h1>
      <p className="gl-lede">Every indicator on this dashboard, in the words of the regulation it comes from, and the states whose rules carry it.</p>

      <div id="glossary" className="glossary-body">
        {loading ? (
          <p className="detail-placeholder">Loading dashboard data…</p>
        ) : error ? (
          <p className="detail-placeholder">Could not load dashboard data: {error}</p>
        ) : (
          <GlossaryList entries={glossary} />
        )}
      </div>
    </div>
  );
}
