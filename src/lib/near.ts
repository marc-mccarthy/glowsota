import type { LngLat } from '@/lib/geocoder';
import type { Pin } from '@/lib/types';

export type NearRow = Pin & { meters: number };

/** A trending display: how many people starred, checked in lit or commented since noon. */
export type TrendRow = NearRow & { people: number };

export type From = 'me' | 'home' | 'center' | 'place';

export const DISTANCES = [1, 3, 5, 10, 25] as const;
export type Miles = (typeof DISTANCES)[number];

const METERS_PER_MILE = 1609.344;

export const FROM_LABEL: Record<From, string> = {
  me: 'My location',
  home: 'Home',
  center: 'Map center',
  place: 'Searched place',
};

/** "0.4 mi", "3.2 mi", "12 mi"; anything closer than a tenth of a mile is "Under 0.1 mi". */
export function formatMiles(meters: number): string {
  const miles = meters / METERS_PER_MILE;
  if (miles < 0.1) return 'Under 0.1 mi';
  return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
}

/** "1 mile", "3 miles": the distance chips' words, so their spoken names can contain them. */
export function milesText(miles: number): string {
  return `${miles} ${miles === 1 ? 'mile' : 'miles'}`;
}

/** What to say when location is refused: the browser's settings on the web, the phone's Settings in the apps. */
export const blockedNote = (web: boolean) =>
  web
    ? 'Location is blocked for this site. Turn it on in your browser settings, then tap My location again.'
    : "Location is off for Lit & Found. Turn it on in your phone's Settings, then tap My location again.";

/** Names the point the lists measure from, for the section titles. */
export function nearWhat(from: From, placeLabel?: string): string {
  if (from === 'home') return 'near your home';
  if (from === 'center') return 'near the map center';
  if (from === 'place' && placeLabel) return `near ${placeLabel}`;
  return 'near you';
}

export function rowLabel(row: Pin & { meters?: number; people?: number }): string {
  const lit = row.lit_state === 'lit' ? 'Lit tonight' : row.lit_state === 'dark' ? 'Dark tonight' : row.confirmed ? null : 'Not seen this season';
  const people = row.people === undefined ? null : `${row.people} ${row.people === 1 ? 'person' : 'people'} tonight`;
  return [row.meters === undefined ? null : formatMiles(row.meters), lit, `★ ${row.like_count}`, people].filter(Boolean).join(' · ');
}

type Points = Partial<Record<From, LngLat | null>>;

/**
 * The point the lists measure from: the chosen one when it is known, otherwise the browser's
 * location, otherwise the map center. `chosen` null means "pick for me".
 */
export function origin(chosen: From | null, points: Points): { from: From; point: LngLat } | null {
  const order: From[] = chosen ? [chosen, 'me', 'center'] : ['me', 'center'];
  for (const from of order) {
    const point = points[from];
    if (point) return { from, point };
  }
  return null;
}

/** About 100 m, so small map pans reuse the cached lists. */
export function roundPoint(p: LngLat): LngLat {
  return { lng: Number(p.lng.toFixed(3)), lat: Number(p.lat.toFixed(3)) };
}

/** The second list leaves out what the lit list already shows. */
export function withoutShown(rows: NearRow[], shown: NearRow[]): NearRow[] {
  const ids = new Set(shown.map((r) => r.id));
  return rows.filter((r) => !ids.has(r.id));
}

/** The next wider distance, for the "nothing here" state; null at the widest. */
export function widerThan(miles: Miles): Miles | null {
  return DISTANCES.find((d) => d > miles) ?? null;
}
