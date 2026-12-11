import { readFileSync } from 'fs';
import path from 'path';
import { stateIsTracked } from './computations';
import { unpackRows, type PackedDataset } from './packed';
import { slugify } from './slug';
import type { ServiceData, ServiceRow, SupplyData, SupplyRow } from './types';

/** Build-time (server-only) helpers shared by the /state/[name] overview and /state/[name]/data
 * routes, both need every state slug known up front for the static export. */

const readJson = <T,>(file: string): T => JSON.parse(readFileSync(path.join(process.cwd(), 'public/data', file), 'utf8')) as T;

// Static export needs every possible [name] segment known at build time. The map is clickable
// for every state/UT in the India geojson, not just the 12 ACPET tracks, so an "idle" state
// (outside ACPET's scope in both datasets) still needs a real static route to land on, or a map
// click there would 404 rather than reach the "coming soon" fallback.
export function loadAllStateNames(): string[] {
  const geojson = readJson<{ features: { properties: { st_nm: string } }[] }>('india-states.geojson');
  return geojson.features.map((f) => f.properties.st_nm);
}

// Params are plain slugs ("madhya-pradesh"), not the raw state name, see slug.ts for why.
export function allStateParams(): { name: string }[] {
  return loadAllStateNames().map((name) => ({ name: slugify(name) }));
}

export function stateNameForSlug(slug: string): string | undefined {
  return loadAllStateNames().find((s) => slugify(s) === slug);
}

/** Both datasets, read from disk at build time and unpacked, cached for the whole export run
 * (these two files are 2.4 MB together and every static state route asks for them). */
let cached: { service: ServiceData; supply: SupplyData } | null = null;

function datasets(): { service: ServiceData; supply: SupplyData } {
  if (!cached) {
    const sv = readJson<Omit<ServiceData, 'rows'> & PackedDataset>('service.json');
    const sp = readJson<Omit<SupplyData, 'rows'> & PackedDataset>('supply.json');
    cached = {
      service: { ...sv, rows: unpackRows<ServiceRow>(sv) } as unknown as ServiceData,
      supply: { ...sp, rows: unpackRows<SupplyRow>(sp) } as unknown as SupplyData,
    };
  }
  return cached;
}

/** True when neither aspect has a row for a state, the same check the page uses to show the
 * "data being compiled" view. */
export function stateIsEmpty(name: string): boolean {
  const { service, supply } = datasets();
  return !stateIsTracked(service, supply, name);
}
