// Served from the app's own domain (scripts/build-map-style.mjs), so the tile host can change without a release.
export const MAP_STYLE_URL = process.env.EXPO_PUBLIC_MAP_STYLE ?? '/map-style.json';

export type View = { lng: number; lat: number; zoom: number };
export type Box = { minLng: number; minLat: number; maxLng: number; maxLat: number };

/** Reads the `at=lat,lng,zoom` URL value; anything malformed or out of range is ignored. */
export function parseAt(raw: unknown): View | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const parts = value.split(',');
  if (parts.length !== 3 || parts.some((p) => !/^-?\d+(\.\d+)?$/.test(p.trim()))) return null;
  const [lat, lng, zoom] = parts.map(Number);
  if (Math.abs(lat) > 85 || Math.abs(lng) > 180 || zoom < 0 || zoom > 22) return null;
  return { lng, lat, zoom };
}

export function formatAt(v: View): string {
  return `${v.lat.toFixed(5)},${v.lng.toFixed(5)},${v.zoom.toFixed(2)}`;
}

/**
 * The area to load pins for: the visible bounds snapped outward to a grid that
 * scales with zoom, plus one cell, so small pans reuse the cached query.
 */
export function paddedBox(bounds: Box, zoom: number): Box {
  const step = 360 / 2 ** Math.max(0, Math.floor(zoom)) / 4;
  const snap = (n: number, dir: 1 | -1) => Number(((dir < 0 ? Math.floor(n / step) - 1 : Math.ceil(n / step) + 1) * step).toFixed(6));
  return {
    minLng: Math.max(-180, snap(bounds.minLng, -1)),
    minLat: Math.max(-90, snap(bounds.minLat, -1)),
    maxLng: Math.min(180, snap(bounds.maxLng, 1)),
    maxLat: Math.min(90, snap(bounds.maxLat, 1)),
  };
}

export type Snap = 'peek' | 'half' | 'full';
export const SNAPS: Snap[] = ['peek', 'half', 'full'];

/** Visible sheet height at each stop for a phone window of the given height. */
export const PEEK = 148;
/** The peek with the Tonight card in it. */
export const TONIGHT_PEEK = 300;

export function snapHeights(windowHeight: number, peek = PEEK): Record<Snap, number> {
  const full = Math.max(200, windowHeight - 120);
  const half = Math.min(Math.round(windowHeight * 0.5), full);
  // A taller peek never passes half, so the stops stay in order on a short phone.
  return { peek: Math.min(peek, half), half, full };
}

/** Where a released drag settles: a fast flick moves one stop that way, a slow drag goes to the nearest stop. */
export function settleSnap(visible: number, velocityDown: number, heights: Record<Snap, number>): Snap {
  const nearest = SNAPS.reduce((a, b) => (Math.abs(heights[b] - visible) < Math.abs(heights[a] - visible) ? b : a));
  if (Math.abs(velocityDown) < 0.5) return nearest;
  const below = [...SNAPS].reverse().find((s) => heights[s] < visible);
  const above = SNAPS.find((s) => heights[s] > visible);
  return (velocityDown > 0 ? below : above) ?? nearest;
}

/** The stop a tap on the sheet handle goes to: up a stop, and from full back down to peek. */
export function nextSnap(current: Snap): Snap {
  return current === 'peek' ? 'half' : current === 'half' ? 'full' : 'peek';
}

/**
 * Room around a fitted route: below 768 px the search and chips cover the map's top 116 px; the 44 px map buttons sit
 * 10 px in from the right, and a numbered stop reaches 14 px past its point. The sheet is already in the map's own
 * padding, which MapLibre adds to this.
 */
export function routeFitPadding(phone: boolean) {
  return { top: phone ? 136 : 60, left: 40, right: 78, bottom: 40 };
}
