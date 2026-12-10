import { heatCell, heatGeoJSON, heatTooWide } from './heat';

describe('heatTooWide', () => {
  it('allows a view up to 1,000 square degrees, as the database does', () => {
    expect(heatTooWide({ minLng: -106, minLat: 36, maxLng: -86, maxLat: 56 })).toBe(false);
    expect(heatTooWide({ minLng: -110, minLat: 30, maxLng: -60, maxLat: 50 })).toBe(false);
    expect(heatTooWide({ minLng: -110, minLat: 30, maxLng: -60, maxLat: 50.1 })).toBe(true);
    expect(heatTooWide({ minLng: -110, minLat: 30, maxLng: -60, maxLat: 51 })).toBe(true);
  });
});

describe('heatCell', () => {
  it('halves the grid cell with each zoom level, about 16 screen pixels wide', () => {
    expect(heatCell(10)).toBeCloseTo(11.25 / 1024);
    expect(heatCell(11)).toBeCloseTo(heatCell(10) / 2);
  });
  it('uses whole zoom levels, so small zooms reuse the same cached cells', () => {
    expect(heatCell(10.2)).toBe(heatCell(10.9));
  });
  it('never goes below about 50 m or above one degree', () => {
    expect(heatCell(20)).toBe(0.0005);
    expect(heatCell(1)).toBe(1);
  });
});

describe('heatGeoJSON', () => {
  it('makes one weighted point per cell', () => {
    expect(heatGeoJSON([{ lng: -93.2, lat: 44.9, n: 7 }])).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-93.2, 44.9] }, properties: { n: 7 } }],
    });
  });
  it('is empty when the layer is off', () => {
    expect(heatGeoJSON(null).features).toEqual([]);
  });
});
