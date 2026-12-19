import { c } from './colors';
import { HEAT_MAX_ZOOM } from './heat';
import { CLUSTER_LAYERS, MAP_GESTURES, mapLayers, nativeStyle, nearestFeature, PINS_CLUSTER, pinsGeoJSON, routeBounds, routeGeoJSON, selectedFilter, STAR } from './mapLayers';
import { HALO_ZOOM, STREET_MIN_ZOOM } from './streets';
import type { Pin } from './types';

const pin: Pin = { id: 'p1', slug: 'candy-ln', title: 'Candy Ln', lng: -93.3, lat: 44.9, lit_state: 'lit', confirmed: true, like_count: 4, thumb: null };
const route = {
  line: { type: 'LineString' as const, coordinates: [[-93.3, 44.9], [-93.2, 44.95], [-93.25, 44.85]] },
  stops: [{ lng: -93.3, lat: 44.9 }, { lng: -93.2, lat: 44.95 }],
};

describe('pinsGeoJSON', () => {
  it('puts each pin at its point with the properties the layers read', () => {
    const f = pinsGeoJSON([pin]).features[0];
    expect(f.geometry).toEqual({ type: 'Point', coordinates: [-93.3, 44.9] });
    expect(f.properties).toEqual({ id: 'p1', slug: 'candy-ln', title: 'Candy Ln', lit: 'lit', confirmed: true, stars: 4 });
  });
});

describe('routeGeoJSON', () => {
  it('numbers the stops from 1 and adds the treat as an unnumbered end', () => {
    const { line, stops } = routeGeoJSON({ ...route, end: { lng: -93.1, lat: 44.9 } });
    expect(line.features).toHaveLength(1);
    expect(stops.features.map((f) => f.properties)).toEqual([{ n: '1', end: false }, { n: '2', end: false }, { n: '', end: true }]);
  });
  it('is empty with no route', () => {
    const { line, stops } = routeGeoJSON(null);
    expect(line.features).toEqual([]);
    expect(stops.features).toEqual([]);
  });
});

describe('routeBounds', () => {
  it('boxes every point of the road path as west, south, east, north', () => {
    expect(routeBounds(route)).toEqual([-93.3, 44.85, -93.2, 44.95]);
  });
  it('grows a short route about its middle to the smallest box asked for', () => {
    const short = { ...route, line: { type: 'LineString' as const, coordinates: [[-93.3, 44.9], [-93.299, 44.9]] } };
    const box = routeBounds(short, 0.004)!;
    expect(box[2] - box[0]).toBeCloseTo(0.004, 9);
    expect(box[3] - box[1]).toBeCloseTo(0.004, 9);
    expect((box[0] + box[2]) / 2).toBeCloseTo(-93.2995, 9);
    expect(routeBounds(route, 0.004)).toEqual([-93.3, 44.85, -93.2, 44.95]);
  });
  it('is null with no route or an empty path', () => {
    expect(routeBounds(null)).toBeNull();
    expect(routeBounds({ ...route, line: { type: 'LineString', coordinates: [] } })).toBeNull();
  });
});

describe('selectedFilter', () => {
  it('matches only a single pin with the id, and nothing with none', () => {
    expect(selectedFilter('p1')).toEqual(['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], 'p1']]);
    expect(selectedFilter(null)).toEqual(['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], '']]);
  });
});

describe('mapLayers', () => {
  const ids = (layers: ReturnType<typeof mapLayers>) => layers.map((l) => l.id);
  it('draws heat, streets and the route line under the pins, and the numbered stops on top', () => {
    const order = ids(mapLayers({ clusters: true }));
    expect(order[0]).toBe('heat');
    expect(order.indexOf('street-core')).toBeLessThan(order.indexOf('route-line'));
    expect(order.indexOf('route-line')).toBeLessThan(order.indexOf('clusters'));
    expect(order.indexOf('pin-selected')).toBeLessThan(order.indexOf('pin'));
    expect(order.slice(-2)).toEqual(['route-stop', 'route-stop-n']);
    expect(new Set(order).size).toBe(order.length);
  });
  it('hides the pin groups when asked, as the heat layer stands in for them', () => {
    const vis = (clusters: boolean) =>
      mapLayers({ clusters }).filter((l) => l.id === 'clusters' || l.id === 'cluster-count').map((l) => (l.layout as { visibility: string }).visibility);
    expect(vis(true)).toEqual(['visible', 'visible']);
    expect(vis(false)).toEqual(['none', 'none']);
  });
  it('rings the selected and hovered pins', () => {
    const layers = mapLayers({ selectedId: 'a', hoveredId: 'b', clusters: true });
    const filter = (id: string) => (layers.find((l) => l.id === id) as { filter: unknown }).filter;
    expect(filter('pin-selected')).toEqual(selectedFilter('a'));
    expect(filter('pin-hover')).toEqual(selectedFilter('b'));
  });
  it('labels star counts with the app star image', () => {
    const stars = mapLayers({ clusters: true }).find((l) => l.id === 'pin-stars');
    expect((stars?.layout as Record<string, unknown>)['icon-image']).toBe(STAR);
  });
});

describe('nearestFeature', () => {
  const at = (id: string, lng: number, lat: number) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [lng, lat] }, properties: { id } });
  it('picks the point closest to the finger, counting a degree of longitude as shorter up north', () => {
    // At 45 degrees north 0.0010 east is about 79 m and 0.0009 north about 100 m, so east is closer.
    expect(nearestFeature([-93, 45], [at('north', -93, 45.0009), at('east', -92.999, 45)])?.properties?.id).toBe('east');
  });
  it('is undefined with nothing under the finger', () => {
    expect(nearestFeature([-93, 45], [])).toBeUndefined();
  });
});

describe('nativeStyle', () => {
  const bundled = { version: 8 };
  it('loads a full style URL when one is set', () => {
    expect(nativeStyle('https://example.com/map-style.json', bundled)).toBe('https://example.com/map-style.json');
  });
  it('keeps the carried copy when the setting is missing or relative', () => {
    expect(nativeStyle(undefined, bundled)).toBe(bundled);
    expect(nativeStyle('/map-style.json', bundled)).toBe(bundled);
  });
});

describe('MAP_GESTURES', () => {
  it('pans with one finger inside a scrolling page and keeps the map flat and north up', () => {
    expect(MAP_GESTURES).toEqual({ dragPan: true, touchRotate: false, touchPitch: false });
  });
});

describe('map groups', () => {
  it('draws every group at least 44 px across, so a finger can hit it', () => {
    const groups = mapLayers({ selectedId: null, hoveredId: null, clusters: true }).find((l) => l.id === 'clusters')!;
    const radius = (groups.paint as Record<string, unknown>)['circle-radius'] as unknown[];
    const sizes = radius.slice(2).filter((_, i) => i % 2 === 0) as number[];
    expect(Math.min(...sizes) * 2).toBeGreaterThanOrEqual(44);
  });
});

describe('map sources', () => {
  it('names the star image and the group layers the maps toggle', () => {
    expect(STAR).toBe('glowsota-star');
    expect(CLUSTER_LAYERS).toEqual(['clusters', 'cluster-count']);
  });
  it('groups pins and counts the lit ones in each group', () => {
    expect(PINS_CLUSTER).toEqual({
      cluster: true,
      clusterRadius: 44,
      clusterMaxZoom: 13,
      clusterProperties: { lit: ['+', ['case', ['==', ['get', 'lit'], 'lit'], 1, 0]] },
    });
  });
  it('builds valid GeoJSON for pins and the route', () => {
    expect(pinsGeoJSON([pin])).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-93.3, 44.9] }, properties: expect.any(Object) }],
    });
    expect(routeGeoJSON({ ...route, end: { lng: -93.1, lat: 44.8 } })).toEqual({
      line: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: route.line, properties: {} }] },
      stops: {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'Point', coordinates: [-93.3, 44.9] }, properties: { n: '1', end: false } },
          { type: 'Feature', geometry: { type: 'Point', coordinates: [-93.2, 44.95] }, properties: { n: '2', end: false } },
          { type: 'Feature', geometry: { type: 'Point', coordinates: [-93.1, 44.8] }, properties: { n: '', end: true } },
        ],
      },
    });
  });
});

describe('nearestFeature distances', () => {
  const at = (id: string, lng: number, lat: number) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [lng, lat] }, properties: { id } });
  const nearest = (finger: [number, number], ...features: ReturnType<typeof at>[]) => nearestFeature(finger, features)?.properties?.id;
  it('measures from the finger, not from the origin', () => {
    expect(nearest([0, 10], at('north', 0, 10.1), at('east', 0.2, 10))).toBe('north');
    expect(nearest([10, 0], at('east', 10.1, 0), at('north', 10, 0.2))).toBe('east');
  });
  it('keeps the closest point even when it comes first, and the first of two at the same spot', () => {
    expect(nearest([0, 0], at('near', 0, 0.1), at('far', 0, 0.2))).toBe('near');
    expect(nearest([0, 0], at('first', 0, 0.1), at('second', 0, 0.1))).toBe('first');
  });
});

describe('nativeStyle URLs', () => {
  it('loads a plain http URL, and only a URL that starts with one', () => {
    expect(nativeStyle('http://localhost:8081/map-style.json', null)).toBe('http://localhost:8081/map-style.json');
    expect(nativeStyle('/proxy?u=https://example.com/map-style.json', null)).toBeNull();
  });
});

describe('mapLayers style', () => {
  it('draws every layer with its exact source, zoom range, layout and paint', () => {
    const round = { 'line-cap': 'round', 'line-join': 'round' };
    const width = (low: number, high: number) => ['interpolate', ['linear'], ['get', 'glow'], 3, low, 20, high];
    const halo = { minzoom: HALO_ZOOM.min, maxzoom: HALO_ZOOM.max };
    const single = ['!', ['has', 'point_count']];
    expect(mapLayers({ selectedId: 'a', hoveredId: 'b', clusters: true })).toEqual([
      {
        id: 'heat', type: 'heatmap', source: 'heat', maxzoom: HEAT_MAX_ZOOM,
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['ln', ['+', 1, ['get', 'n']]], 0, 0, 7, 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 6, 1, 14, 2],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 6, 16, 14, 32],
          'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.85, HEAT_MAX_ZOOM, 0],
          'heatmap-color': [
            'interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(255,209,102,0)', 0.2, 'rgba(255,140,60,0.35)', 0.5, 'rgba(255,175,80,0.6)', 0.8, c.glow, 1, '#fff4d1',
          ],
        },
      },
      { id: 'halo-fill', type: 'fill', source: 'halos', ...halo, paint: { 'fill-color': c.glow, 'fill-opacity': 0.05 } },
      { id: 'halo-edge', type: 'line', source: 'halos', ...halo, paint: { 'line-color': c.glow, 'line-width': 12, 'line-blur': 12, 'line-opacity': 0.35 } },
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
      { id: 'route-casing', type: 'line', source: 'route', layout: round, paint: { 'line-color': c.bg, 'line-width': 8 } },
      { id: 'route-line', type: 'line', source: 'route', layout: round, paint: { 'line-color': c.route, 'line-width': 4 } },
      {
        id: 'clusters', type: 'circle', source: 'pins', filter: ['has', 'point_count'], layout: { visibility: 'visible' },
        paint: {
          'circle-color': ['case', ['>', ['get', 'lit'], 0], c.glow, c.dark], 'circle-opacity': 0.85, 'circle-blur': 0.25,
          'circle-radius': ['step', ['get', 'point_count'], 22, 10, 26, 50, 30],
        },
      },
      {
        id: 'cluster-count', type: 'symbol', source: 'pins', filter: ['has', 'point_count'],
        layout: { visibility: 'visible', 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 13, 'text-font': ['Noto Sans Bold'] },
        paint: { 'text-color': ['case', ['>', ['get', 'lit'], 0], c.onGlow, c.text] },
      },
      {
        id: 'pin-glow', type: 'circle', source: 'pins', filter: ['all', single, ['==', ['get', 'lit'], 'lit']],
        paint: { 'circle-color': c.glow, 'circle-radius': 22, 'circle-blur': 1, 'circle-opacity': 0.7 },
      },
      {
        id: 'pin-selected', type: 'circle', source: 'pins', filter: selectedFilter('a'),
        paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': c.glow, 'circle-stroke-width': 3 },
      },
      {
        id: 'pin-hover', type: 'circle', source: 'pins', filter: selectedFilter('b'),
        paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': c.text, 'circle-stroke-width': 2 },
      },
      {
        id: 'pin', type: 'circle', source: 'pins', filter: single,
        paint: {
          'circle-radius': 8,
          'circle-color': ['match', ['get', 'lit'], 'lit', c.lit, 'dark', c.dark, c.unsure],
          'circle-opacity': ['case', ['get', 'confirmed'], 1, 0.55],
          'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5,
        },
      },
      { id: 'pin-hit', type: 'circle', source: 'pins', filter: single, paint: { 'circle-radius': 22, 'circle-opacity': 0 } },
      {
        id: 'pin-stars', type: 'symbol', source: 'pins', minzoom: 14,
        filter: ['all', single, ['>', ['get', 'stars'], 0]],
        layout: {
          'icon-image': 'glowsota-star', 'icon-anchor': 'right', 'icon-offset': [-1, 20],
          'text-field': ['to-string', ['get', 'stars']], 'text-font': ['Noto Sans Bold'], 'text-size': 12,
          'text-anchor': 'left', 'text-offset': [0.15, 1.65],
        },
        paint: { 'text-color': c.text, 'text-halo-color': c.bg, 'text-halo-width': 1.5 },
      },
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
    ]);
  });
});
