import { MAP_GESTURES, mapLayers, nativeStyle, nearestFeature, pinsGeoJSON, routeBounds, routeGeoJSON, selectedFilter, STAR } from './mapLayers';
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
