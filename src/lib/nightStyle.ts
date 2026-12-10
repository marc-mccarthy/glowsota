type Layer = { id: string; type: string; paint?: Record<string, unknown>; layout?: Record<string, unknown> };
export type MapStyle = { layers?: Layer[]; [key: string]: unknown };
export type NightColors = { bg: string; mapLand: string; mapPark: string; mapWater: string };

function nightLayer(layer: Layer, k: NightColors): Layer {
  const id = layer.id.toLowerCase();
  const paint = { ...layer.paint };
  const layout = { ...layer.layout };
  const hide = () => (layout.visibility = 'none');
  if (layer.type === 'background') paint['background-color'] = k.bg;
  else if (layer.type === 'fill') {
    paint['fill-color'] = id.includes('water') ? k.mapWater : /park|wood|grass/.test(id) ? k.mapPark : k.mapLand;
    if (paint['fill-pattern']) hide();
  } else if (layer.type === 'fill-extrusion') paint['fill-extrusion-color'] = '#18203a';
  else if (layer.type === 'line')
    paint['line-color'] = id.includes('water') ? k.mapWater : id.includes('casing') ? k.bg : /rail|boundary/.test(id) ? '#2a3350' : '#2f3a5e';
  else if (layer.type === 'symbol') {
    paint['text-color'] = '#8a9bc0';
    paint['text-halo-color'] = k.bg;
    if (/poi|shield/.test(id)) hide();
  } else return layer;
  return { ...layer, paint, layout };
}

/** Recolors a daytime style into a night map so lit pins stand out; applying it twice changes nothing. */
export function nightStyle(style: MapStyle, colors: NightColors): MapStyle {
  return { ...style, layers: (style.layers ?? []).map((l) => nightLayer(l, colors)) };
}
