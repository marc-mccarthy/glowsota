import { c } from './colors';
import { type MapStyle, nightStyle } from './nightStyle';

const day: MapStyle = {
  version: 8,
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } },
    { id: 'water', type: 'fill', paint: { 'fill-color': '#a0c8f0' } },
    { id: 'park', type: 'fill', paint: { 'fill-color': '#d8e8c8' } },
    { id: 'landuse_residential', type: 'fill', paint: { 'fill-color': '#eee', 'fill-pattern': 'dots' } },
    { id: 'road_primary_casing', type: 'line', paint: { 'line-color': '#e9ac77' } },
    { id: 'road_primary', type: 'line', paint: { 'line-color': '#fea' } },
    { id: 'boundary_state', type: 'line', paint: { 'line-color': '#9e9cab' } },
    { id: 'poi_r1', type: 'symbol', layout: { 'text-field': '{name}' }, paint: { 'text-color': '#666' } },
    { id: 'label_city', type: 'symbol', paint: { 'text-color': '#333' } },
    { id: 'natural_earth', type: 'raster', paint: { 'raster-opacity': 0.5 } },
  ],
};

const paint = (s: MapStyle, id: string) => s.layers!.find((l) => l.id === id)!.paint!;
const layout = (s: MapStyle, id: string) => s.layers!.find((l) => l.id === id)!.layout ?? {};

test('every land, water, park, road and label layer takes the night colors', () => {
  const night = nightStyle(day, c);
  expect(paint(night, 'background')['background-color']).toBe(c.bg);
  expect(paint(night, 'water')['fill-color']).toBe(c.mapWater);
  expect(paint(night, 'park')['fill-color']).toBe(c.mapPark);
  expect(paint(night, 'landuse_residential')['fill-color']).toBe(c.mapLand);
  expect(paint(night, 'road_primary_casing')['line-color']).toBe(c.bg);
  expect(paint(night, 'road_primary')['line-color']).toBe('#2f3a5e');
  expect(paint(night, 'boundary_state')['line-color']).toBe('#2a3350');
  expect(paint(night, 'label_city')).toMatchObject({ 'text-color': '#8a9bc0', 'text-halo-color': c.bg });
});

test('patterned fills and points of interest are hidden; other layers and the rest of the style are kept', () => {
  const night = nightStyle(day, c);
  expect(layout(night, 'landuse_residential').visibility).toBe('none');
  expect(layout(night, 'poi_r1')).toEqual({ 'text-field': '{name}', visibility: 'none' });
  expect(layout(night, 'label_city').visibility).toBeUndefined();
  expect(night.layers!.find((l) => l.id === 'natural_earth')).toEqual(day.layers![9]);
  expect(night.version).toBe(8);
  expect(paint(day, 'background')['background-color']).toBe('#f8f4f0');
});

test("the site's own style file is already the night map in today's colors", () => {
  const file = require('../../public/map-style.json') as MapStyle;
  expect(file.layers!.length).toBeGreaterThan(50);
  expect(nightStyle(file, c)).toEqual(file);
});

test('3D buildings turn a dark blue', () => {
  const night = nightStyle({ layers: [{ id: 'building-3d', type: 'fill-extrusion', paint: { 'fill-extrusion-color': '#ddd' } }] }, c);
  expect(night.layers).toEqual([{ id: 'building-3d', type: 'fill-extrusion', paint: { 'fill-extrusion-color': '#18203a' }, layout: {} }]);
});

test('a style with no layers gets an empty layer list', () => {
  expect(nightStyle({ version: 8 }, c)).toEqual({ version: 8, layers: [] });
});
