import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import type { ExpressionSpecification, FilterSpecification, GeoJSONSourceSpecification, LayerSpecification } from 'maplibre-gl';

import { c } from '@/lib/colors';
import { HEAT_MAX_ZOOM } from '@/lib/heat';
import { HALO_ZOOM, STREET_MIN_ZOOM } from '@/lib/streets';
import type { Pin } from '@/lib/types';

/** The web and native maps draw the same sources and layers, so both are defined once here. */

export type MapRoute = { line: LineString; stops: { lng: number; lat: number }[]; end?: { lng: number; lat: number } | null };

/** Our own name: the map style's sprite may already hold a "star" of its own. */
export const STAR = 'glowsota-star';

export const CLUSTER_LAYERS = ['clusters', 'cluster-count'];

// The native map. With dragPan set, MapLibre Android tells its parents to leave a drag alone, so the add form's
// scroll view no longer takes the pan from its map (MLRNMapView.onTouchEvent).
export const MAP_GESTURES = { dragPan: true, touchRotate: false, touchPitch: false } as const;

export const PINS_CLUSTER = {
  cluster: true,
  clusterRadius: 44,
  clusterMaxZoom: 13,
  clusterProperties: { lit: ['+', ['case', ['==', ['get', 'lit'], 'lit'], 1, 0]] },
} satisfies Partial<GeoJSONSourceSpecification>;

export function pinsGeoJSON(pins: Pin[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: pins.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { id: p.id, slug: p.slug, title: p.title, lit: p.lit_state, confirmed: p.confirmed, stars: p.like_count },
    })),
  };
}

export function routeGeoJSON(route: MapRoute | null | undefined): { line: FeatureCollection; stops: FeatureCollection } {
  return {
    line: { type: 'FeatureCollection', features: route ? [{ type: 'Feature', geometry: route.line, properties: {} }] : [] },
    stops: {
      type: 'FeatureCollection',
      features: [
        ...(route?.stops ?? []).map((p, i) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] }, properties: { n: String(i + 1), end: false } })),
        ...(route?.end ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [route.end.lng, route.end.lat] }, properties: { n: '', end: true } }] : []),
      ],
    },
  };
}

/** The route's box as [west, south, east, north], grown about its middle to at least `minSpan` degrees each way; null with no points. */
export function routeBounds(route: MapRoute | null | undefined, minSpan = 0): [number, number, number, number] | null {
  const xy = route?.line.coordinates ?? [];
  if (!xy.length) return null;
  const lngs = xy.map((p) => p[0]);
  const lats = xy.map((p) => p[1]);
  const grow = (lo: number, hi: number) => {
    const pad = Math.max(0, minSpan - (hi - lo)) / 2;
    return [lo - pad, hi + pad];
  };
  const [w, e] = grow(Math.min(...lngs), Math.max(...lngs));
  const [s, n] = grow(Math.min(...lats), Math.max(...lats));
  return [w, s, e, n];
}

/** Of the features under a finger at [lng, lat], the one whose point is closest to it. */
export function nearestFeature(at: [number, number], features: Feature[]): Feature | undefined {
  const cos = Math.cos((at[1] * Math.PI) / 180);
  const away = (f: Feature) => {
    const [lng, lat] = (f.geometry as Point).coordinates;
    return ((lng - at[0]) * cos) ** 2 + (lat - at[1]) ** 2;
  };
  return features.reduce<Feature | undefined>((best, f) => (!best || away(f) < away(best) ? f : best), undefined);
}

/** The apps load a full style URL when one is set, else the copy they carry: MapLibre Native cannot read a relative URL. */
export function nativeStyle<T>(url: string | undefined, bundled: T): string | T {
  return url && /^https?:\/\//.test(url) ? url : bundled;
}

/** Matches the one single pin with this id, never a group. */
export function selectedFilter(id: string | null | undefined): FilterSpecification {
  return ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], id ?? '']];
}

const width = (low: number, high: number): ExpressionSpecification => ['interpolate', ['linear'], ['get', 'glow'], 3, low, 20, high];
const halo = { minzoom: HALO_ZOOM.min, maxzoom: HALO_ZOOM.max };
const round = { 'line-cap': 'round', 'line-join': 'round' } as const;

/** A warm glow where displays crowd together; it fades out as the map nears street level and single pins. */
const HEAT: LayerSpecification = {
  id: 'heat', type: 'heatmap', source: 'heat', maxzoom: HEAT_MAX_ZOOM,
  paint: {
    // On a log scale, so a town of thousands still reads brighter than one of thirty when zoomed out.
    'heatmap-weight': ['interpolate', ['linear'], ['ln', ['+', 1, ['get', 'n']]], 0, 0, 7, 1],
    'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 6, 1, 14, 2],
    'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 6, 16, 14, 32],
    'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.85, HEAT_MAX_ZOOM, 0],
    'heatmap-color': [
      'interpolate', ['linear'], ['heatmap-density'],
      0, 'rgba(255,209,102,0)', 0.2, 'rgba(255,140,60,0.35)', 0.5, 'rgba(255,175,80,0.6)', 0.8, c.glow, 1, '#fff4d1',
    ],
  },
};

/** Hot streets glow under the pins, wider and brighter with more lit displays; light neighborhoods are soft labeled halos. */
const STREETS: LayerSpecification[] = [
  { id: 'halo-fill', type: 'fill', source: 'halos', ...halo, paint: { 'fill-color': c.glow, 'fill-opacity': 0.05 } },
  { id: 'halo-edge', type: 'line', source: 'halos', ...halo, paint: { 'line-color': c.glow, 'line-width': 12, 'line-blur': 12, 'line-opacity': 0.35 } },
  // Width and blur grow with the glow score; a street with lights on tonight is also brighter than one with none.
  {
    id: 'street-glow', type: 'line', source: 'streets', minzoom: STREET_MIN_ZOOM, layout: round,
    paint: {
      'line-color': c.glow, 'line-width': width(8, 22), 'line-blur': width(4, 14),
      'line-opacity': ['interpolate', ['linear'], ['get', 'lit'], 0, 0.2, 3, 0.6],
    },
  },
  { id: 'street-core', type: 'line', source: 'streets', minzoom: STREET_MIN_ZOOM, layout: round, paint: { 'line-color': c.glow, 'line-width': width(2, 5), 'line-opacity': 0.85 } },
  {
    id: 'halo-label', type: 'symbol', source: 'halos', ...halo,
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-max-width': 12 },
    paint: { 'text-color': c.glow, 'text-halo-color': c.bg, 'text-halo-width': 1.5 },
  },
];

/** The route runs over the glowing streets and under the pins. */
const ROUTE_LINE: LayerSpecification[] = [
  { id: 'route-casing', type: 'line', source: 'route', layout: round, paint: { 'line-color': c.bg, 'line-width': 8 } },
  { id: 'route-line', type: 'line', source: 'route', layout: round, paint: { 'line-color': c.route, 'line-width': 4 } },
];

function pinLayers(selectedId: string | null | undefined, hoveredId: string | null | undefined, clusters: boolean): LayerSpecification[] {
  const visibility = clusters ? 'visible' : 'none';
  return [
    {
      id: 'clusters', type: 'circle', source: 'pins', filter: ['has', 'point_count'], layout: { visibility },
      paint: {
        // Gold when any display inside is lit tonight, so a quiet area does not look as bright as a busy one.
        'circle-color': ['case', ['>', ['get', 'lit'], 0], c.glow, c.dark], 'circle-opacity': 0.85, 'circle-blur': 0.25,
        'circle-radius': ['step', ['get', 'point_count'], 16, 10, 22, 50, 30],
      },
    },
    {
      id: 'cluster-count', type: 'symbol', source: 'pins', filter: ['has', 'point_count'],
      layout: { visibility, 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 13, 'text-font': ['Noto Sans Bold'] },
      paint: { 'text-color': ['case', ['>', ['get', 'lit'], 0], c.onGlow, c.text] },
    },
    {
      id: 'pin-glow', type: 'circle', source: 'pins', filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'lit'], 'lit']],
      paint: { 'circle-color': c.glow, 'circle-radius': 22, 'circle-blur': 1, 'circle-opacity': 0.7 },
    },
    {
      id: 'pin-selected', type: 'circle', source: 'pins', filter: selectedFilter(selectedId),
      paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': c.glow, 'circle-stroke-width': 3 },
    },
    {
      id: 'pin-hover', type: 'circle', source: 'pins', filter: selectedFilter(hoveredId),
      paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': c.text, 'circle-stroke-width': 2 },
    },
    {
      id: 'pin', type: 'circle', source: 'pins', filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': 8,
        'circle-color': ['match', ['get', 'lit'], 'lit', c.lit, 'dark', c.dark, c.unsure],
        'circle-opacity': ['case', ['get', 'confirmed'], 1, 0.55],
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5,
      },
    },
    // An invisible 44 px circle around each pin, so a finger that lands beside the small dot still opens it.
    { id: 'pin-hit', type: 'circle', source: 'pins', filter: ['!', ['has', 'point_count']], paint: { 'circle-radius': 22, 'circle-opacity': 0 } },
    // Star counts under pins once the map is close enough for them to fit.
    {
      id: 'pin-stars', type: 'symbol', source: 'pins', minzoom: 14,
      filter: ['all', ['!', ['has', 'point_count']], ['>', ['get', 'stars'], 0]],
      layout: {
        'icon-image': STAR, 'icon-anchor': 'right', 'icon-offset': [-1, 20],
        'text-field': ['to-string', ['get', 'stars']], 'text-font': ['Noto Sans Bold'], 'text-size': 12,
        'text-anchor': 'left', 'text-offset': [0.15, 1.65],
      },
      paint: { 'text-color': c.text, 'text-halo-color': c.bg, 'text-halo-width': 1.5 },
    },
  ];
}

/** The numbered stops, and a ring for a treat the route ends at, sit on top of everything. */
const ROUTE_STOPS: LayerSpecification[] = [
  {
    id: 'route-stop', type: 'circle', source: 'route-stops',
    paint: {
      'circle-radius': ['case', ['get', 'end'], 9, 12],
      'circle-color': ['case', ['get', 'end'], c.bg, c.route],
      'circle-stroke-color': ['case', ['get', 'end'], c.route, c.bg],
      'circle-stroke-width': ['case', ['get', 'end'], 4, 2],
    },
  },
  {
    id: 'route-stop-n', type: 'symbol', source: 'route-stops',
    layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true, 'icon-allow-overlap': true },
    paint: { 'text-color': c.bg },
  },
];

/**
 * Every layer the app adds over the night style, bottom to top. `clusters` false hides the pin groups, as the heat
 * layer stands in for them.
 */
export function mapLayers(o: { selectedId?: string | null; hoveredId?: string | null; clusters: boolean }): LayerSpecification[] {
  return [HEAT, ...STREETS, ...ROUTE_LINE, ...pinLayers(o.selectedId, o.hoveredId, o.clusters), ...ROUTE_STOPS];
}
