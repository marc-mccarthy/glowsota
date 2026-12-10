import { heatCell, heatGeoJSON } from './heat';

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
