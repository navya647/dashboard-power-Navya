import type { Metadata } from 'next';
import StateDetail from '@/components/StateDetail';
import { allStateParams, stateIsEmpty, stateNameForSlug } from '@/lib/stateParams';

// Static export needs every possible [name] segment known at build time. The map is clickable
// for every state/UT in the India geojson, not just the states the two workbooks cover, so an
// "idle" state (in neither aspect) still needs a real static route to land on, or a map click
// there would 404 rather than reach StateDetail's "coming soon" fallback.
export function generateStaticParams() {
  return allStateParams();
}

// A state in neither dataset gets the "data being compiled" page, whose visible headline is
// only the region name, so its <title> carries the full sentence instead. Same check
// StateDetail uses to pick that page; every other state page keeps the site-wide title.
export async function generateMetadata({ params }: { params: Promise<{ name: string }> }): Promise<Metadata> {
  const { name: slug } = await params;
  const name = stateNameForSlug(slug);
  if (!name) return {};
  return stateIsEmpty(name)
    ? { title: `Data for ${name} is being compiled · India Power Supply, Service Quality and Safety Dashboard` }
    : {};
}

export default async function StatePage({ params }: { params: Promise<{ name: string }> }) {
  const { name: slug } = await params;
  const name = stateNameForSlug(slug) ?? slug;
  return <StateDetail name={name} />;
}
