import { HALO_ZOOM, halosGeoJSON, haloLabel, type HotStreet, type Neighborhood, type NearStreet, streetLabel, streetName, streetsGeoJSON } from './streets';

const street = (over: Partial<HotStreet> = {}): HotStreet => ({
  id: 1, name: 'Candy Ln', city: 'Edina', display_count: 5, lit_tonight: 2, glow_score: 9,
  geom: { type: 'LineString', coordinates: [[-93.3, 44.9], [-93.29, 44.9]] }, ...over,
});
const near = (over: Partial<NearStreet> = {}): NearStreet => ({
  id: 1, name: 'Candy Ln', city: 'Edina', display_count: 5, lit_tonight: 2, glow_score: 9, lng: -93.3, lat: 44.9, meters: 644, ...over,
});
const hood = (over: Partial<Neighborhood> = {}): Neighborhood => ({
  id: 'a', street: 'Candy Ln', city: 'Edina', display_count: 12, lit_tonight: 5, lng: -93.3, lat: 44.9,
  halo: { type: 'Polygon', coordinates: [[[-93.3, 44.9], [-93.29, 44.9], [-93.29, 44.91], [-93.3, 44.9]]] }, ...over,
});

describe('streetName', () => {
  it('uses the street name, or says which city a nameless one is in', () => {
    expect(streetName('Candy Ln', 'Edina')).toBe('Candy Ln');
    expect(streetName(null, 'Edina')).toBe('A street in Edina');
    expect(streetName(null, null)).toBe('A street');
  });
});

describe('streetLabel', () => {
  it('joins city, distance, displays and lit tonight', () => {
    expect(streetLabel(near())).toBe('Edina · 0.4 mi · 5 displays · 2 lit tonight');
  });
  it('leaves out lit tonight when none are, and a missing city', () => {
    expect(streetLabel(near({ lit_tonight: 0, city: null }))).toBe('0.4 mi · 5 displays');
  });
});

describe('haloLabel', () => {
  it('names a light neighborhood for its main street, with its size', () => {
    expect(haloLabel(hood())).toBe('Candy Ln lights\n12 displays');
  });
  it('falls back to the city', () => {
    expect(haloLabel(hood({ street: null }))).toBe('Edina lights\n12 displays');
    expect(haloLabel(hood({ street: null, city: null }))).toBe('Lights\n12 displays');
  });
});

describe('streetsGeoJSON', () => {
  it('turns each street into a line feature carrying its glow and lit count', () => {
    const fc = streetsGeoJSON([street(), street({ id: 2, glow_score: 3 })]);
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0].geometry.type).toBe('LineString');
    expect(fc.features.map((f) => f.properties)).toEqual([{ id: 1, glow: 9, lit: 2 }, { id: 2, glow: 3, lit: 2 }]);
  });

  it('makes a GeoJSON feature collection the map can draw', () => {
    const s = street();
    expect(streetsGeoJSON([s])).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: s.geom, properties: { id: 1, glow: 9, lit: 2 } }],
    });
  });
});

describe('halosGeoJSON', () => {
  it('turns each neighborhood into a polygon with its label', () => {
    const fc = halosGeoJSON([hood()]);
    expect(fc.features[0].geometry.type).toBe('Polygon');
    expect(fc.features[0].properties).toEqual({ id: 'a', label: 'Candy Ln lights\n12 displays' });
  });

  it('makes a GeoJSON feature collection the map can draw', () => {
    const h = hood();
    expect(halosGeoJSON([h])).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: h.halo, properties: { id: 'a', label: 'Candy Ln lights\n12 displays' } }],
    });
  });
});

describe('HALO_ZOOM', () => {
  it('shows halos from the city scale until one zoom past where street lines start', () => {
    expect(HALO_ZOOM).toEqual({ min: 10, max: 14 });
  });
});
