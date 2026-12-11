import type { LineString } from 'geojson';

import type { LngLat } from '@/lib/geocoder';
import { outsideFetch } from '@/lib/outside';

export type Travel = 'drive' | 'walk';

/** Seconds from every point to every other point; matrix[i][j] is i to j. */
export type Matrix = number[][];

export type Path = { seconds: number; meters: number; line: LineString };

/** Drive times and road paths; a paid provider can replace the free one. */
export type Router = {
  table: (points: LngLat[], travel: Travel, signal?: AbortSignal) => Promise<Matrix>;
  path: (points: LngLat[], travel: Travel, signal?: AbortSignal) => Promise<Path>;
};

const EARTH_METERS = 6_371_000;
// The design's estimate: straight lines are about 1.4 times shorter than the roads, at 25 km/h in
// neighborhoods or 4.5 km/h on foot.
const DETOUR = 1.4;
const SPEED = { drive: 25_000 / 3600, walk: 4_500 / 3600 };

export function meters(a: LngLat, b: LngLat): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function estimateSeconds(a: LngLat, b: LngLat, travel: Travel): number {
  return (meters(a, b) * DETOUR) / SPEED[travel];
}

export function estimateTable(points: LngLat[], travel: Travel): Matrix {
  return points.map((a) => points.map((b) => estimateSeconds(a, b, travel)));
}

/** Straight lines between the stops, for when the road path cannot be had. */
export function estimatePath(points: LngLat[], travel: Travel): Path {
  let seconds = 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    seconds += estimateSeconds(points[i - 1], points[i], travel);
    total += meters(points[i - 1], points[i]) * DETOUR;
  }
  return { seconds, meters: total, line: { type: 'LineString', coordinates: points.map((p) => [p.lng, p.lat]) } };
}

type Fetcher = (url: string, init: { signal?: AbortSignal }) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

// About 10 m for stops; callers round private points (start, finish) more before this.
const coords = (points: LngLat[]) => points.map((p) => `${p.lng.toFixed(4)},${p.lat.toFixed(4)}`).join(';');

/**
 * OSRM (the public demo server is free, no key, fair use, and drives only), so walking routes
 * use the straight-line estimate. Durations it cannot find come back as the estimate.
 */
export function osrmRouter(base: string, fetcher: Fetcher = outsideFetch): Router {
  const get = async (url: string, signal?: AbortSignal) => {
    const res = await fetcher(url, { signal });
    if (!res.ok) throw new Error(`Routing failed (${res.status})`);
    const body = (await res.json()) as { code?: string; message?: string };
    if (body.code !== 'Ok') throw new Error(`Routing failed (${body.message ?? body.code ?? 'no answer'})`);
    return body;
  };
  return {
    async table(points, travel, signal) {
      if (travel === 'walk') return estimateTable(points, travel);
      const body = (await get(`${base}/table/v1/driving/${coords(points)}?annotations=duration`, signal)) as { durations?: (number | null)[][] };
      if (!body.durations) throw new Error('Routing failed (no durations)');
      return body.durations.map((row, i) => row.map((v, j) => v ?? estimateSeconds(points[i], points[j], travel)));
    },
    async path(points, travel, signal) {
      if (travel === 'walk') return estimatePath(points, travel);
      const body = (await get(`${base}/route/v1/driving/${coords(points)}?overview=full&geometries=geojson`, signal)) as {
        routes?: { duration: number; distance: number; geometry: LineString }[];
      };
      const route = body.routes?.[0];
      if (!route) throw new Error('Routing failed (no route)');
      return { seconds: route.duration, meters: route.distance, line: route.geometry };
    },
  };
}

export const ROUTER_URL = process.env.EXPO_PUBLIC_ROUTER_URL ?? 'https://router.project-osrm.org';
export const router = osrmRouter(ROUTER_URL);

/** The routing service with a time limit, so a slow server falls back to the estimate instead of hanging. */
export function withTimeout(r: Router, signal: AbortSignal, ms = 8000): Router {
  const limit = () => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
  return {
    table: (points, travel) => r.table(points, travel, limit()),
    path: (points, travel) => r.path(points, travel, limit()),
  };
}
