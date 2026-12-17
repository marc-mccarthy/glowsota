import type { Geometry, LineString } from 'geojson';

import type { LngLat, Treat, TreatFinder } from '@/lib/geocoder';
import type { Box } from '@/lib/mapView';
import { formatMiles, roundPoint } from '@/lib/near';
import { duskMinutes, isOn, minutesOf } from '@/lib/nightly';
import { estimatePath, estimateTable, meters, type Matrix, type Path, type Router, type Travel } from '@/lib/router';
import { streetName } from '@/lib/streets';

export type Goal = 'popular' | 'lights' | 'date';
export type Where = 'area' | 'me' | 'home' | 'place' | 'trip';
export type Minutes = 30 | 60 | 90 | null;

export const TIMES: Minutes[] = [30, 60, 90, null];
export const DETOURS = [1, 3, 5] as const;
export type Detour = (typeof DETOURS)[number];

/** A display, or a hot street with the displays on it folded in (`route_candidates`). */
export type RouteStop = {
  kind: 'display' | 'street';
  id: string;
  slug: string | null;
  title: string | null;
  city: string | null;
  lng: number;
  lat: number;
  displays: number;
  lit: number;
  popular: number;
  lights: number;
  /** A display's nightly times ("17:30"); null for unknown and for streets. */
  lights_on?: string | null;
  lights_off?: string | null;
};

export type RouteRequest = {
  where: Where;
  goal: Goal;
  minutes: Minutes;
  travel: Travel;
  start: LngLat;
  finish: LngLat | null;
  /** The area to pick stops from, and how far around it. */
  area: Geometry;
  meters: number;
  /** Tonight: only lights confirmed this season, not dark, and on when the route gets there. */
  tonight?: boolean;
};

export type PlannedRoute = {
  stops: RouteStop[];
  /** Driving or walking plus 3 minutes at each stop. */
  seconds: number;
  meters: number;
  line: LineString;
  displays: number;
  lit: number;
  /** True when the times are the straight-line estimate, not the road network's. */
  estimated: boolean;
  /** Date night: the cafe or dessert place the walk ends at, instead of going back to the start. */
  treat?: Treat;
  /** Tonight before dusk: when to leave (ms since 1970), as the lights come on. */
  leave?: number;
};

export const STOP_SECONDS = 180;
// Google Maps takes 9 waypoints a leg; 25 stops is 3 legs, a long night out.
export const MAX_STOPS = 25;
export const MAX_CANDIDATES = 60;
const GOOGLE_WAYPOINTS = 9;
// About 120 miles corner to corner; the database refuses wider areas.
const MAX_AREA_METERS = 190_000;
const METERS_PER_MILE = 1609.344;

/** What a stop is worth to the goal; every display is worth a little, so a new area still gets a route. */
export function stopValue(stop: RouteStop, goal: Goal): number {
  return goal === 'lights' ? stop.lights : stop.popular + 0.1 * stop.displays;
}

type Problem = {
  stops: RouteStop[];
  /** Index 0 is the start, 1 to n the stops, n + 1 the finish when there is one. */
  matrix: Matrix;
  goal: Goal;
  /** Seconds, or null for no limit. */
  budget: number | null;
  finish: boolean;
};

/** Seconds for the whole route: travel between the points plus the time at each stop. */
export function routeSeconds(order: number[], matrix: Matrix, finish: boolean): number {
  const path = [0, ...order.map((i) => i + 1), ...(finish ? [matrix.length - 1] : [])];
  let total = order.length * STOP_SECONDS;
  for (let k = 1; k < path.length; k++) total += matrix[path[k - 1]][path[k]];
  return total;
}

const fits = (seconds: number, budget: number | null) => budget === null || seconds <= budget + 1e-6;

/** Greedy from the start: the next stop is the one worth the most per minute that still leaves time to finish. */
function greedy(p: Problem, out: Set<number>): number[] {
  const order: number[] = [];
  const left = new Set(p.stops.map((_, i) => i).filter((i) => !out.has(i)));
  const end = p.matrix.length - 1;
  let at = 0;
  let elapsed = 0;
  while (order.length < MAX_STOPS) {
    let best = -1;
    let bestRatio = -1;
    let bestStep = Infinity;
    for (const i of left) {
      const step = p.matrix[at][i + 1] + STOP_SECONDS;
      const home = p.finish ? p.matrix[i + 1][end] : 0;
      if (!fits(elapsed + step + home, p.budget)) continue;
      const ratio = stopValue(p.stops[i], p.goal) / step;
      if (ratio > bestRatio + 1e-12 || (Math.abs(ratio - bestRatio) <= 1e-12 && step < bestStep)) {
        best = i;
        bestRatio = ratio;
        bestStep = step;
      }
    }
    if (best < 0) break;
    order.push(best);
    left.delete(best);
    elapsed += bestStep;
    at = best + 1;
  }
  return order;
}

/** Reverses stretches of the route while that makes it shorter, which takes out crossings. */
export function twoOpt(order: number[], matrix: Matrix, finish: boolean): number[] {
  let best = order.slice();
  let bestSeconds = routeSeconds(best, matrix, finish);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const next = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const seconds = routeSeconds(next, matrix, finish);
        if (seconds < bestSeconds - 1e-6) {
          best = next;
          bestSeconds = seconds;
          improved = true;
        }
      }
    }
  }
  return best;
}

/** Spends time the shorter order saved: adds the stop worth the most per added minute, where it costs least. */
function fill(order: number[], p: Problem, out: Set<number>): number[] {
  const route = order.slice();
  const used = new Set([...route, ...out]);
  const end = p.matrix.length - 1;
  while (route.length < MAX_STOPS) {
    const now = routeSeconds(route, p.matrix, p.finish);
    let pick: { i: number; at: number; ratio: number; added: number } | null = null;
    for (let i = 0; i < p.stops.length; i++) {
      if (used.has(i)) continue;
      for (let at = 0; at <= route.length; at++) {
        const before = at === 0 ? 0 : route[at - 1] + 1;
        const after = at < route.length ? route[at] + 1 : p.finish ? end : -1;
        const added = p.matrix[before][i + 1] + STOP_SECONDS + (after >= 0 ? p.matrix[i + 1][after] - p.matrix[before][after] : 0);
        if (!fits(now + added, p.budget)) continue;
        const ratio = stopValue(p.stops[i], p.goal) / Math.max(added, 1);
        if (!pick || ratio > pick.ratio + 1e-12 || (Math.abs(ratio - pick.ratio) <= 1e-12 && added < pick.added)) pick = { i, at, ratio, added };
      }
    }
    if (!pick) break;
    route.splice(pick.at, 0, pick.i);
    used.add(pick.i);
  }
  return route;
}

/** The design's tour builder (`build`), tried again without each stop it chose. Returns stop indexes. */
export function solve(p: Problem): number[] {
  if (!p.stops.length) return [];
  const best = build(p, new Set());
  // The greedy first pick can be one far display worth a lot per minute that then spends the whole time limit, so
  // also try the route without each stop it chose, and keep whichever is worth more.
  let bestValue = worth(best, p);
  let pick = best;
  for (const left of best) {
    const other = build(p, new Set([left]));
    const value = worth(other, p);
    if (value > bestValue + 1e-9) {
      pick = other;
      bestValue = value;
    }
  }
  return pick;
}

const worth = (order: number[], p: Problem) => order.reduce((n, i) => n + stopValue(p.stops[i], p.goal), 0);

/** Greedy, then 2-opt, then fill the time left and tidy the order again, never using the stops left out. */
function build(p: Problem, out: Set<number>): number[] {
  const first = twoOpt(greedy(p, out), p.matrix, p.finish);
  const filled = fill(first, p, out);
  return filled.length > first.length ? twoOpt(filled, p.matrix, p.finish) : first;
}

export type Planner = {
  candidates: (area: Geometry, meters: number, goal: Goal, tonight: boolean, signal?: AbortSignal) => Promise<RouteStop[]>;
  router: Router;
  /** Date night's finish; without it the walk loops back to the start. */
  treat?: TreatFinder;
  /** When the family leaves; now unless a test says otherwise. */
  now?: Date;
};

const FIRST_STOPS = 5;

/** A loop run either way takes the same time, so run it the way that puts the best stops first, while young kids are awake. */
export function bestFirst(order: number[], stops: RouteStop[], goal: Goal): number[] {
  const head = (o: number[]) => o.slice(0, FIRST_STOPS).reduce((n, i) => n + stopValue(stops[i], goal), 0);
  const back = order.slice().reverse();
  return head(back) > head(order) + 1e-9 ? back : order;
}

/** From noon until dusk the lights are not on yet, so the route leaves at dusk. */
export function leaveAt(now: Date, dusk: number): Date {
  const m = minutesOf(now);
  if (m < 12 * 60 || m >= dusk) return now;
  const at = new Date(now);
  at.setHours(0, dusk, 0, 0);
  return at;
}

/** Drops each stop the route would reach outside its nightly hours; later stops are then reached sooner. */
export function keepOn(order: number[], stops: RouteStop[], matrix: Matrix, leave: Date, dusk: number): number[] {
  const kept: number[] = [];
  let at = 0;
  let elapsed = 0;
  for (const i of order) {
    const arrive = elapsed + matrix[at][i + 1];
    if (!isOn(stops[i], minutesOf(leave) + arrive / 60, dusk)) continue;
    kept.push(i);
    elapsed = arrive + STOP_SECONDS;
    at = i + 1;
  }
  return kept;
}

/** Picks the stops, then asks for the road path; either routing call falling back to the straight-line estimate. */
export async function planRoute(req: RouteRequest, deps: Planner, signal?: AbortSignal): Promise<PlannedRoute> {
  const stops = await deps.candidates(req.area, req.meters, req.goal, !!req.tonight, signal);
  // Start and finish can be a home; the routing service gets them to about 100 m, never the door.
  const start = roundPoint(req.start);
  const finish = req.finish ? [roundPoint(req.finish)] : [];
  const points = [start, ...stops, ...finish];
  let estimated = false;
  let matrix: Matrix;
  try {
    matrix = stops.length ? await deps.router.table(points, req.travel, signal) : [];
  } catch (e) {
    if (signal?.aborted) throw e;
    matrix = estimateTable(points, req.travel);
    estimated = true;
  }
  let order = solve({ stops, matrix, goal: req.goal, budget: req.minutes === null ? null : req.minutes * 60, finish: !!req.finish });
  let leave: Date | null = null;
  if (req.tonight) {
    const now = deps.now ?? new Date();
    const dusk = duskMinutes(now, req.start);
    leave = leaveAt(now, dusk);
    order = keepOn(isLoop(req) ? bestFirst(order, stops, req.goal) : order, stops, matrix, leave, dusk);
    if (leave === now) leave = null;
  }
  let chosen = order.map((i) => stops[i]);
  if (!chosen.length) return { stops: [], seconds: 0, meters: 0, line: { type: 'LineString', coordinates: [] }, displays: 0, lit: 0, estimated };
  const budget = req.minutes === null ? null : req.minutes * 60;
  let treat: Treat | null = null;
  let path: Path;
  // The stops were fitted with the time table, but the drawn path can run a few minutes longer; drop the last stop
  // until it fits, a few times at most, so a 60-minute route never shows as 1 hr 3 min.
  for (let tries = 0; ; tries++) {
    treat = req.goal === 'date' && isLoop(req) ? await nearTreat(chosen[chosen.length - 1], deps.treat, signal) : null;
    const along = [start, ...chosen, ...(treat ? [treat] : finish)];
    try {
      // When the times already failed, waiting on the same service again only delays the estimate.
      path = estimated ? estimatePath(along, req.travel) : await deps.router.path(along, req.travel, signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      path = estimatePath(along, req.travel);
      estimated = true;
    }
    const over = budget !== null && path.seconds + chosen.length * STOP_SECONDS > budget;
    if (!over || chosen.length === 1 || tries === 2) break;
    chosen = chosen.slice(0, -1);
  }
  return {
    stops: chosen,
    seconds: path.seconds + chosen.length * STOP_SECONDS,
    meters: path.meters,
    line: path.line,
    displays: chosen.reduce((n, s) => n + s.displays, 0),
    lit: chosen.reduce((n, s) => n + s.lit, 0),
    estimated: estimated || req.travel === 'walk',
    ...(treat ? { treat } : {}),
    ...(leave ? { leave: leave.getTime() } : {}),
  };
}

const isLoop = (req: RouteRequest) => !!req.finish && req.finish.lng === req.start.lng && req.finish.lat === req.start.lat;

/** The treat near the last stop; when the lookup fails the walk loops back, as when none is found. */
async function nearTreat(last: LngLat, find: TreatFinder | undefined, signal?: AbortSignal): Promise<Treat | null> {
  if (!find) return null;
  try {
    return await find(last, signal);
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

export type Settings = { where: Where; goal: Goal; minutes: Minutes; travel: Travel; miles: number; detour: Detour };

/** The times a date-night walk can take. */
export const DATE_TIMES: Minutes[] = [30, 60];

/** Date night is a walk of 30 or 60 minutes; other goals keep what the person chose. */
export function forGoal(set: Settings): Settings {
  if (set.goal !== 'date') return set;
  return { ...set, travel: 'walk', minutes: set.minutes !== null && DATE_TIMES.includes(set.minutes) ? set.minutes : 60 };
}

/** The points a route can start from or plan around; null when not known. */
export type Places = {
  box: Box | null;
  me: LngLat | null;
  home: LngLat | null;
  place: LngLat | null;
  /** Start to finish: a searched start (null means my location) and the finish. */
  from: LngLat | null;
  to: LngLat | null;
};

/** The route to plan for these choices, or what is missing, in words for the person. */
export function routeRequest(set: Settings, at: Places): RouteRequest | { problem: string } {
  const base = { where: set.where, goal: set.goal, minutes: set.minutes, travel: set.travel, finish: null };
  const around = (start: LngLat | null, problem: string): RouteRequest | { problem: string } =>
    start ? { ...base, start, area: { type: 'Point', coordinates: [start.lng, start.lat] }, meters: milesToMeters(set.miles) } : { problem };
  switch (set.where) {
    case 'area': {
      const b = at.box;
      if (!b) return { problem: 'Move the map to the area you want to see.' };
      if (boxTooBig(b)) return { problem: 'Zoom in to plan a route for this area.' };
      // From where the family is when they are in the area, otherwise from its middle.
      const start = at.me && inBox(at.me, b) ? at.me : boxCenter(b);
      return { ...base, start, area: boxPolygon(b), meters: 0, finish: set.goal === 'date' ? start : null };
    }
    case 'me':
    case 'home': {
      // Out and back: the time chosen includes the way back.
      const r = set.where === 'me'
        ? around(at.me, 'Turn on your location to plan a route around you.')
        : around(at.home, 'Save your home in the near-you list to plan around it.');
      return 'problem' in r ? r : { ...r, finish: r.start };
    }
    case 'place': {
      const r = around(at.place, 'Search for a place to plan around.');
      // A date-night walk needs an end: the loop's way back, which a nearby treat may replace.
      return 'problem' in r || set.goal !== 'date' ? r : { ...r, finish: r.start };
    }
    case 'trip': {
      const start = at.from ?? at.me;
      if (!start) return { problem: 'Choose where you start, or turn on your location.' };
      if (!at.to) return { problem: 'Choose where you are going.' };
      if (meters(start, at.to) > MAX_AREA_METERS) return { problem: 'This trip is too long to plan stops along. Choose a closer start or finish.' };
      return {
        ...base, start, finish: at.to,
        area: { type: 'LineString', coordinates: [[start.lng, start.lat], [at.to.lng, at.to.lat]] },
        meters: milesToMeters(set.detour),
      };
    }
  }
}

export function boxPolygon(b: Box): Geometry {
  return {
    type: 'Polygon',
    coordinates: [[[b.minLng, b.minLat], [b.maxLng, b.minLat], [b.maxLng, b.maxLat], [b.minLng, b.maxLat], [b.minLng, b.minLat]]],
  };
}

export function boxTooBig(b: Box): boolean {
  return meters({ lng: b.minLng, lat: b.minLat }, { lng: b.maxLng, lat: b.maxLat }) > MAX_AREA_METERS;
}

export function boxCenter(b: Box): LngLat;
export function boxCenter(b: Box | null): LngLat | null;
export function boxCenter(b: Box | null): LngLat | null {
  return b ? { lng: (b.minLng + b.maxLng) / 2, lat: (b.minLat + b.maxLat) / 2 } : null;
}

export function inBox(p: LngLat, b: Box): boolean {
  return p.lng >= b.minLng && p.lng <= b.maxLng && p.lat >= b.minLat && p.lat <= b.maxLat;
}

export const milesToMeters = (miles: number) => miles * METERS_PER_MILE;

/** "45 min", "1 hr 20 min". */
export function formatMinutes(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} hr ${m % 60} min` : `${h} hr`;
}

export function routeSummary(r: PlannedRoute): string {
  const stops = `${r.stops.length} ${r.stops.length === 1 ? 'stop' : 'stops'}`;
  const time = `${r.estimated ? 'about ' : ''}${formatMinutes(r.seconds)}`;
  const passes = `${r.displays} ${r.displays === 1 ? 'display' : 'displays'}${r.lit ? `, ${r.lit} lit tonight` : ''}`;
  return [stops, time, formatMiles(r.meters).replace('Under 0.1 mi', '0.1 mi'), passes].join(' · ');
}

export function stopName(stop: RouteStop): string {
  return stop.kind === 'street' ? streetName(stop.title, stop.city) : stop.title ?? 'A display';
}

export function stopLabel(stop: RouteStop): string {
  const lit = stop.lit ? (stop.kind === 'street' ? `${stop.lit} lit tonight` : 'Lit tonight') : null;
  const what = stop.kind === 'street' ? `A street with ${stop.displays} ${stop.displays === 1 ? 'display' : 'displays'}` : null;
  return [what, stop.city, lit].filter(Boolean).join(' · ');
}

const at = (p: LngLat) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** The stops in legs of 9 waypoints and a destination, the most Google Maps takes in one link. */
function legs(points: LngLat[]): LngLat[][] {
  const out: LngLat[][] = [];
  for (let i = 0; i < points.length; i += GOOGLE_WAYPOINTS + 1) out.push(points.slice(i, i + GOOGLE_WAYPOINTS + 1));
  return out;
}

/**
 * Google Maps directions, one link per leg. The origin is left out, so each leg starts
 * wherever the phone is, which is where the family is when they open it.
 */
export function googleLegs(points: LngLat[], travel: Travel): string[] {
  return legs(points).map((leg) => {
    const url = new URL('https://www.google.com/maps/dir/');
    url.searchParams.set('api', '1');
    url.searchParams.set('destination', at(leg[leg.length - 1]));
    if (leg.length > 1) url.searchParams.set('waypoints', leg.slice(0, -1).map(at).join('|'));
    url.searchParams.set('travelmode', travel === 'walk' ? 'walking' : 'driving');
    return url.toString();
  });
}

/** Apple Maps directions (iOS 18.4 and later), in the same legs as Google Maps, each starting where the phone is. */
export function appleLegs(points: LngLat[], travel: Travel): string[] {
  return legs(points).map((leg) => {
    const url = new URL('https://maps.apple.com/directions');
    url.searchParams.set('destination', at(leg[leg.length - 1]));
    for (const p of leg.slice(0, -1)) url.searchParams.append('waypoint', at(p));
    url.searchParams.set('mode', travel === 'walk' ? 'walking' : 'driving');
    return url.toString();
  });
}

/** One stop in Apple Maps (drive mode's Navigate); this older link opens on every iOS version. */
export function appleUrl(p: LngLat, travel: Travel): string {
  return `https://maps.apple.com/?daddr=${at(p)}&dirflg=${travel === 'walk' ? 'w' : 'd'}`;
}
