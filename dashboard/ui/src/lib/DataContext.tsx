'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { unpackRows, type PackedDataset } from './packed';
import type { AccessibilityData, IndiaGeoJSON, ServiceData, ServiceRow, SupplyData, SupplyRow } from './types';

/** The site's two performance datasets, one per aspect, plus the two files that aren't
 * performance data (the map outline and the accessibility workbook).
 *
 * service and supply are kept apart all the way down — separate files, separate types,
 * separate pages — because they record two different things (see lib/types.ts). Neither is
 * ever merged into the other, and no page reads "whichever has the state".
 *
 * Both arrive packed (lib/packed.ts) and are expanded once here, so every consumer sees plain
 * row objects and nothing below this file knows about the transport format.
 */
interface DataState {
  /** "All states - tidy data.xlsx" — consumer service standards, the measurable aspect */
  service: ServiceData | null;
  /** "Data_04.12.26_Quality of Supply_Navya.xlsm" — reliability, the accountability aspect */
  supply: SupplyData | null;
  geojson: IndiaGeoJSON | null;
  accessibility: AccessibilityData | null;
  loading: boolean;
  error: string | null;
}

const initialState: DataState = { service: null, supply: null, geojson: null, accessibility: null, loading: true, error: null };

const DataCtx = createContext<DataState>(initialState);

type Packed<T> = Omit<T, 'rows'> & PackedDataset;

export function DataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DataState>(initialState);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/data/service.json').then((r) => r.json() as Promise<Packed<ServiceData>>),
      fetch('/data/supply.json').then((r) => r.json() as Promise<Packed<SupplyData>>),
      fetch('/data/india-states.geojson').then((r) => r.json() as Promise<IndiaGeoJSON>),
      fetch('/data/accessibility.json').then((r) => r.json() as Promise<AccessibilityData>),
    ])
      .then(([servicePacked, supplyPacked, geojson, accessibility]) => {
        if (cancelled) return;
        const service = { ...servicePacked, rows: unpackRows<ServiceRow>(servicePacked) } as unknown as ServiceData;
        const supply = { ...supplyPacked, rows: unpackRows<SupplyRow>(supplyPacked) } as unknown as SupplyData;
        setState({ service, supply, geojson, accessibility, loading: false, error: null });
      })
      .catch((err) => {
        if (!cancelled) setState({ ...initialState, loading: false, error: String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return <DataCtx.Provider value={state}>{children}</DataCtx.Provider>;
}

export function useData(): DataState {
  return useContext(DataCtx);
}
