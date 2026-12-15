import type { Session } from '@supabase/supabase-js';

import type { Filters } from './filters';
import type { Box } from './mapView';
import type { DisplayDetail, LitState, Pin } from './types';

/** The map draws at most this many pins in view, as `displays_in_bbox` does. */
export const MAX_PINS = 2000;
const NEW_MS = 7 * 24 * 3600 * 1000;

/** [id, slug, title, lng, lat, lit state, confirmed, stars, thumb, tags, created (epoch seconds), owner listed] */
type PinRow = [string, string, string, number, number, LitState, boolean, number, string | null, string[], number, boolean];
/** `rows` is null when the season is too big for one file; the map then asks the database. */
export type PinsFile = { at: number; rows: PinRow[] | null };
export type StatusFile = { at: number; lit: string[]; dark: string[] };
/** A display's own freshest state, from opening it, such as after the visitor checks in or stars it. */
export type Fresh = { id: string; lit_state: LitState; confirmed: boolean; like_count: number; at: number };

/** Dated by the server's clock, which also dates the files, so a phone clock that is off cannot reorder the news. */
export function freshOf(d: DisplayDetail, fetchedAt: number): Fresh {
  return { id: d.id, lit_state: d.lit_state, confirmed: d.confirmed, like_count: d.like_count, at: d.as_of ?? fetchedAt };
}

export function mapFileUrl(name: string, base: string = process.env.EXPO_PUBLIC_SUPABASE_URL ?? ''): string {
  return `${base}/storage/v1/object/public/map/${name}`;
}

type Get = (url: string, init: { cache: 'no-cache' }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** A file this old means the uploads have stopped; the map then asks the database rather than show old news. */
export const STALE_MS = 10 * 60 * 1000;

export async function fetchMapFile<T extends { at: number }>(name: string, get: Get = fetch, now: () => number = Date.now): Promise<T> {
  // Revalidate with the CDN each time: an unchanged file costs a 304, and the browser never adds its own minute.
  const res = await get(mapFileUrl(name), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Map file ${name} answered ${res.status}`);
  const file = (await res.json()) as T;
  if (!(now() - file.at < STALE_MS)) throw new Error(`Map file ${name} is out of date`);
  return file;
}

/**
 * The files show what a signed-out visitor sees. An email account may have blocked someone, whose places the
 * database hides from it, and top rated needs the score; both ask the database.
 */
export function filesServe(session: Session | null | undefined, filters: Filters): boolean {
  return (session === null || !!session?.user.is_anonymous) && !filters.flags.includes('top');
}

/** The file's pins in view that match every filter but lit tonight, which waits for the newest status; `now` dates "new". */
export function filePins(rows: PinRow[], box: Box, filters: Filters, now: number): Pin[] {
  const pins: Pin[] = [];
  for (const [id, slug, title, lng, lat, lit, confirmed, stars, thumb, tags, created, owner] of rows) {
    if (lng < box.minLng || lng > box.maxLng || lat < box.minLat || lat > box.maxLat) continue;
    if (!filters.tags.every((t) => tags.includes(t))) continue;
    if (filters.flags.includes('photos') && !thumb) continue;
    if (filters.flags.includes('new') && created * 1000 <= now - NEW_MS) continue;
    if (filters.flags.includes('owner') && !owner) continue;
    pins.push({ id, slug, title, lng, lat, lit_state: lit, confirmed, like_count: stars, thumb });
  }
  return pins;
}

/**
 * Pins as of their newest news: the status file when it is newer than the pins, then a display's own fresh
 * state when newer still. Lit tonight filters after both, and the count is capped.
 */
export function livePins(pins: Pin[], pinsAt: number, status: StatusFile | undefined, fresh: Record<string, Fresh>, litOnly: boolean): Pin[] {
  const lit = status && status.at > pinsAt ? new Set(status.lit) : null;
  const dark = status && status.at > pinsAt ? new Set(status.dark) : null;
  const newest = Math.max(pinsAt, lit ? status!.at : 0);
  const out: Pin[] = [];
  for (const pin of pins) {
    let next = pin;
    if (lit && dark) {
      const state: LitState = lit.has(pin.id) ? 'lit' : dark.has(pin.id) ? 'dark' : 'unknown';
      // Lit tonight means seen this season, so the pin is no longer faded.
      if (state !== pin.lit_state) next = { ...next, lit_state: state, confirmed: pin.confirmed || state === 'lit' };
    }
    const own = fresh[pin.id];
    if (own && own.at > newest) next = { ...next, lit_state: own.lit_state, confirmed: own.confirmed, like_count: own.like_count };
    if (litOnly && next.lit_state !== 'lit') continue;
    out.push(next);
    if (out.length === MAX_PINS) break;
  }
  return out;
}
