import type { Season } from './filters';
import { type Geocoder, geocoder, type LngLat, type Place } from './geocoder';
import { supabase } from './supabase';
import { METRO } from './types';

export type Suggestion =
  | (Place & { id: string })
  | { kind: 'display'; id: string; label: string; detail: string; lng: number; lat: number; zoom: number; slug: string };

export type Sources = {
  displays: (query: string, near: LngLat | null, signal?: AbortSignal, season?: Season) => Promise<Suggestion[]>;
  /** MetroGIS address points, used before the geocoder inside the Twin Cities. */
  metroAddresses: (query: string, near: LngLat | null, signal?: AbortSignal) => Promise<Place[]>;
  geocoder: Geocoder;
};

export const MIN_QUERY = 3;

export function inMetro(p: LngLat | null): boolean {
  return !!p && p.lng >= METRO.minLng && p.lng <= METRO.maxLng && p.lat >= METRO.minLat && p.lat <= METRO.maxLat;
}

/** A query that starts with a house number; the MetroGIS search needs 4 letters. */
export function looksLikeAddress(query: string): boolean {
  return /^\d+[a-z]?\s+\S/i.test(query.trim()) && query.trim().length >= 4;
}

/** Places for the query, and whether the MetroGIS search failed and the geocoder stood in. */
async function places(query: string, near: LngLat | null, sources: Sources, signal?: AbortSignal): Promise<{ found: Place[]; partial: boolean }> {
  let partial = false;
  if (inMetro(near) && looksLikeAddress(query)) {
    try {
      const local = await sources.metroAddresses(query, near, signal);
      if (local.length) return { found: local, partial };
    } catch {
      // The geocoder below still finds the address; the result is marked partial.
      partial = true;
    }
  }
  return { found: await sources.geocoder.search(query, near, signal), partial };
}

/**
 * Suggestions for the search box. Names that start with what was typed come first (displays,
 * then places), then the other matches, so "Edina" puts the city above "Lights of Edina".
 * One source failing still shows the other's results, marked `partial`; a failure with
 * nothing else to show is an error.
 */
export async function searchAll(
  query: string, near: LngLat | null, sources: Sources = defaultSources, signal?: AbortSignal, season?: Season,
): Promise<{ rows: Suggestion[]; partial: boolean }> {
  const q = query.trim();
  if (q.length < MIN_QUERY) return { rows: [], partial: false };
  const [shown, found] = await Promise.allSettled([sources.displays(q, near, signal, ...(season ? [season] : [])), places(q, near, sources, signal)]);
  const displays = shown.status === 'fulfilled' ? shown.value : [];
  const seen = new Set<string>();
  const placeRows: Suggestion[] = [];
  for (const p of found.status === 'fulfilled' ? found.value.found.slice(0, MAX_PLACES) : []) {
    const id = `${p.kind}:${p.label}|${p.detail}`.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    placeRows.push({ ...p, id });
  }
  const rows = rank(q, displays, placeRows);
  const failed = [found, shown].find((r) => r.status === 'rejected');
  if (failed && rows.length === 0) throw failed.reason;
  return { rows, partial: !!failed || (found.status === 'fulfilled' && found.value.partial) };
}

const MAX_PLACES = 5;

function rank(q: string, displays: Suggestion[], places: Suggestion[]): Suggestion[] {
  const starts = (r: Suggestion) => r.label.toLowerCase().startsWith(q.toLowerCase());
  return [...displays.filter(starts), ...places.filter(starts), ...displays.filter((r) => !starts(r)), ...places.filter((r) => !starts(r))];
}

type DisplayRow = { slug: string; title: string; city: string; lng: number; lat: number };
type AddressRow = { full_address: string; city: string | null; zip: string | null; lng: number; lat: number };

async function rpc<T>(name: string, query: string, near: LngLat | null, signal?: AbortSignal, more: Record<string, unknown> = {}): Promise<T[]> {
  const call = supabase.rpc(name, { p_query: query, p_lng: near?.lng ?? null, p_lat: near?.lat ?? null, ...more });
  const { data, error } = await (signal ? call.abortSignal(signal) : call);
  if (error) throw error;
  return data as T[];
}

const defaultSources: Sources = {
  async displays(query, near, signal, season) {
    const data = await rpc<DisplayRow>('search_displays', query, near, signal, season ? { p_season: season } : {});
    return data.map((d) => ({
      kind: 'display', id: `display:${d.slug}`, slug: d.slug, label: d.title, detail: d.city, lng: d.lng, lat: d.lat, zoom: 16,
    }));
  },
  async metroAddresses(query, near, signal) {
    const data = await rpc<AddressRow>('search_addresses', query, near, signal);
    return data.map((a) => ({
      kind: 'address', label: a.full_address, detail: [a.city, a.zip].filter(Boolean).join(' '), lng: a.lng, lat: a.lat, zoom: 17,
      city: a.city ?? '', ...(a.zip ? { zip: a.zip } : {}),
    }));
  },
  geocoder,
};
