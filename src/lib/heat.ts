import type { FeatureCollection } from 'geojson';

/** A grid cell of displays from `display_heat`. */
export type HeatCell = { lng: number; lat: number; n: number };

/** The grid cell in degrees for a zoom: about 16 screen pixels, from about 50 m to one degree. */
export function heatCell(zoom: number): number {
  return Math.min(1, Math.max(0.0005, 11.25 / 2 ** Math.floor(zoom)));
}

/** One point per cell, weighted by how many displays it holds; null (the layer is off) draws nothing. */
export function heatGeoJSON(cells: HeatCell[] | null): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (cells ?? []).map((h) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [h.lng, h.lat] }, properties: { n: h.n } })),
  };
}
