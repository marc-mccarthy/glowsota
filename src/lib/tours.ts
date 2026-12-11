import type { SupabaseClient } from '@supabase/supabase-js';

import type { Season } from '@/lib/filters';
import { type PlannedRoute, type RouteStop, STOP_SECONDS } from '@/lib/route';
import { estimatePath, type Router, type Travel } from '@/lib/router';
import { isMadeUpHandle } from '@/lib/social';
import { supabase } from '@/lib/supabase';

/** A saved tour as `tour_detail` returns it: its stops as they are now, never a start or finish. */
export type Tour = {
  id: string;
  name: string;
  travel: Travel;
  season: Season;
  created_at: string;
  handle: string;
  mine: boolean;
  is_demo: boolean;
  star_count: number;
  starred: boolean;
  stops: RouteStop[];
};

/** A row of `popular_tours`. */
export type TourRow = { id: string; name: string; stops: number; star_count: number; handle: string; meters: number; is_demo: boolean };

/** A row of the person's own tours, for "Add to tour". */
export type MyTour = { id: string; name: string; stops: unknown[] };

export const NAME_MIN = 3;
export const NAME_MAX = 60;

/** What the database keeps of a planned route: each stop's kind and id, in order. */
export const tourStops = (route: PlannedRoute) => route.stops.map((s) => ({ kind: s.kind, id: s.id }));

/** A name to start from: the town most of the stops are in. */
export function suggestName(route: PlannedRoute, minutes: number | null): string {
  const counts = new Map<string, number>();
  for (const s of route.stops) if (s.city) counts.set(s.city, (counts.get(s.city) ?? 0) + 1);
  const city = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  const base = city ? `${city} lights` : 'My lights route';
  return minutes ? `${base}, ${minutes} min` : base;
}

/** Why a name cannot be saved, or null when it can. */
export function nameProblem(name: string): string | null {
  const n = name.trim().length;
  if (n < NAME_MIN) return `Give the tour a name of at least ${NAME_MIN} letters.`;
  if (n > NAME_MAX) return `Keep the name under ${NAME_MAX + 1} letters.`;
  return null;
}

/** A saved tour as a route: the road path between its stops, or the straight-line estimate when that fails. */
export async function tourRoute(stops: RouteStop[], travel: Travel, router: Router, signal?: AbortSignal): Promise<PlannedRoute> {
  let estimated = travel === 'walk';
  let path;
  try {
    path = stops.length > 1 ? await router.path(stops, travel, signal) : estimatePath(stops, travel);
  } catch (e) {
    if (signal?.aborted) throw e;
    path = estimatePath(stops, travel);
    estimated = true;
  }
  return {
    stops,
    seconds: path.seconds + stops.length * STOP_SECONDS,
    meters: path.meters,
    line: path.line,
    displays: stops.reduce((n, s) => n + s.displays, 0),
    lit: stops.reduce((n, s) => n + s.lit, 0),
    estimated,
  };
}

/** A shared link can be cut short or mistyped; only a real id is worth asking for. */
export const isTourId = (id: unknown): id is string =>
  typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** "by snowfamily", or nothing while the account still has its made-up handle. */
export const byLine = (handle: string) => (isMadeUpHandle(handle) ? null : `by ${handle}`);

/** The note under an estimated route, in the way the family travels. */
export const estimateNote = (travel: Travel) =>
  `Times are estimates; your maps app has the exact ${travel === 'walk' ? 'walk' : 'drive'}.`;

export const tourLink = (id: string, origin: string) => `${origin}/tour/${encodeURIComponent(id)}`;

export const stopCount = (n: number) => `${n} ${n === 1 ? 'stop' : 'stops'}`;

/** Messages from the database, as the person should read them. */
const PLAIN: [RegExp, string][] = [
  [/Sign in with email/, 'Sign in with email to save tours.'],
  [/20 tours today/, 'You saved 20 tours today. Try again tomorrow.'],
  [/on the map any more/, 'None of these stops are on the map any more. Plan the route again.'],
  [/at most 25 stops/, 'A tour has at most 25 stops. Take one off first.'],
  [/not on the map/, 'This display is not on the map yet, so it cannot join a tour.'],
  [/own tours/, 'You can only change your own tours.'],
  [/at least one stop/, 'A tour needs at least one stop. Delete the tour instead.'],
  [/name is not allowed/, 'That name is not allowed. Choose another.'],
];

export function tourError(message: string): string {
  return PLAIN.find(([re]) => re.test(message))?.[1] ?? 'Something went wrong. Check your connection and try again.';
}

const fail = (error: { message: string } | null) => {
  if (error) throw new Error(tourError(error.message));
};

export async function saveTour(name: string, travel: Travel, season: Season, route: PlannedRoute, client: SupabaseClient = supabase): Promise<string> {
  const { data, error } = await client.rpc('save_tour', { p_name: name.trim(), p_travel: travel, p_season: season, p_stops: tourStops(route) });
  fail(error);
  return data as string;
}

/** The display's stop number on the tour, or null when it was already on it. */
export async function addToTour(tourId: string, displayId: string, client: SupabaseClient = supabase): Promise<number | null> {
  const { data, error } = await client.rpc('add_to_tour', { p_tour: tourId, p_display: displayId });
  fail(error);
  return (data as number | null) ?? null;
}

export const addedText = (name: string, stop: number | null) =>
  stop === null ? `Already on ${name}.` : `Added to ${name} as stop ${stop}.`;

export async function removeStop(tourId: string, stop: Pick<RouteStop, 'kind' | 'id'>, client: SupabaseClient = supabase) {
  fail((await client.rpc('remove_tour_stop', { p_tour: tourId, p_kind: stop.kind, p_id: stop.id })).error);
}

export async function deleteTour(tourId: string, client: SupabaseClient = supabase) {
  fail((await client.from('tours').delete().eq('id', tourId)).error);
}

/** Adds the person's star to a tour, or takes it back. A star already there counts as done. */
export async function toggleTourStar(tourId: string, userId: string, starred: boolean, client: SupabaseClient = supabase) {
  const { error } = starred
    ? await client.from('tour_stars').delete().match({ tour_id: tourId, user_id: userId })
    : await client.from('tour_stars').insert({ tour_id: tourId, user_id: userId });
  if (error && error.code !== '23505') throw error;
}
