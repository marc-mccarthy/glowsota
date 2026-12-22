import { act, render } from '@testing-library/react-native';

import type { MapProps } from './Map.types';
import { phonePoint } from '@/lib/location';
import { mapLayers, pinsGeoJSON, routeGeoJSON } from '@/lib/mapLayers';
import { halosGeoJSON, streetsGeoJSON } from '@/lib/streets';
import type { HotStreet, Neighborhood } from '@/lib/streets';
import type { Pin } from '@/lib/types';

const mockNative = {
  /** Which of the three the library has handed out; a ref stays empty until the native view is ready. */
  ready: { map: true, camera: true, pins: true },
  reduced: false,
  map: { getViewState: jest.fn(), queryRenderedFeatures: jest.fn() },
  camera: { easeTo: jest.fn(), setStop: jest.fn(), fitBounds: jest.fn() },
  pins: { getClusterExpansionZoom: jest.fn() },
};

// The native map library cannot load under Jest; plain elements keep the props they are given, and the three
// that the map drives by ref hand out the calls recorded above.
jest.mock('@maplibre/maplibre-react-native', () => {
  const { createElement, useImperativeHandle } = jest.requireActual<typeof import('react')>('react');
  const host = (type: string) => (props: object) => createElement(type, props);
  const driven =
    (type: string, api: 'map' | 'camera' | 'pins') =>
    ({ ref, ...props }: { ref?: React.Ref<unknown> }) => {
      useImperativeHandle(ref, () => (mockNative.ready[api] ? mockNative[api] : null));
      return createElement(type, props);
    };
  return {
    Map: driven('MapView', 'map'),
    Camera: driven('Camera', 'camera'),
    GeoJSONSource: driven('GeoJSONSource', 'pins'),
    Images: host('Images'),
    Layer: host('Layer'),
    Marker: host('Marker'),
    UserLocation: host('UserLocation'),
    ViewAnnotation: host('ViewAnnotation'),
  };
});

// The web preset swaps React Native for its browser build, which drops props the apps read; plain elements keep them.
jest.mock('react-native-web/dist/exports/View', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return { __esModule: true, default: (props: object) => createElement('View', props) };
});
jest.mock('react-native-web/dist/exports/Text', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return { __esModule: true, default: (props: object) => createElement('Text', props) };
});
jest.mock('react-native-web/dist/exports/Pressable', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return { __esModule: true, default: (props: object) => createElement('Pressable', props) };
});

jest.mock('@/lib/location', () => ({ phonePoint: jest.fn() }));
jest.mock('@/lib/motion', () => ({ useReducedMotion: () => mockNative.reduced }));

delete process.env.EXPO_PUBLIC_MAP_STYLE;
// The web test preset would pick Map.web.tsx; the apps' file is the one under test.
const Map = (jest.requireActual('./Map.tsx') as { default: (props: MapProps) => React.ReactNode }).default;

const where = phonePoint as jest.Mock;
const { map, camera, pins: pinsSource } = mockNative;

const BG = '#0b1020';
const CARD = '#141b33';
const LINE = '#27304f';
const TEXT = '#eef2ff';
const GLOW = '#ffd166';
const DARK = '#5b6788';
const UNSURE = '#f4a261';
const ON_GLOW = '#1a1300';
const ROUTE = '#8fb8ff';

const NEAR: Pin = { id: 'a', slug: 'candy-lane', title: 'Candy Lane', lng: -93.3, lat: 44.9, lit_state: 'lit', confirmed: true, like_count: 3, thumb: null };
const FAR: Pin = { id: 'b', slug: 'far-house', title: 'Far House', lng: -93.2, lat: 45, lit_state: 'dark', confirmed: false, like_count: 0, thumb: null };
const STREET: HotStreet = { id: 7, name: 'Elm St', city: 'Edina', display_count: 4, lit_tonight: 2, glow_score: 9, geom: { type: 'LineString', coordinates: [[-93.3, 44.9], [-93.31, 44.91]] } };
const HOOD: Neighborhood = {
  id: 'h1', street: 'Elm St', city: 'Edina', display_count: 5, lit_tonight: 1, lng: -93.3, lat: 44.9,
  halo: { type: 'Polygon', coordinates: [[[-93.3, 44.9], [-93.29, 44.9], [-93.29, 44.91], [-93.3, 44.9]]] },
};
const TOUR = { line: { type: 'LineString' as const, coordinates: [[-93.3, 44.9], [-93.2, 45]] }, stops: [{ lng: -93.3, lat: 44.9 }, { lng: -93.2, lat: 45 }], end: { lng: -93.25, lat: 44.95 } };
const EMPTY = { type: 'FeatureCollection', features: [] };
// Bounds run west, south, east, north.
const IN_VIEW = { center: [-93.2, 44.97], zoom: 15, bounds: [-93.4, 44.8, -93, 45.1] };

const pinHit = (pin: Pin) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [pin.lng, pin.lat] }, properties: { id: pin.id } });
const GROUP_HIT = { type: 'Feature', geometry: { type: 'Point', coordinates: [-93.25, 44.95] }, properties: { cluster: true, cluster_id: 42 } };
const HALO_HIT = { type: 'Feature', geometry: HOOD.halo, properties: { id: 'h1' } };
const BARE_HIT = { type: 'Feature', geometry: { type: 'Point', coordinates: [-93.3, 44.9] }, properties: null };

let errors: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockNative.ready = { map: true, camera: true, pins: true };
  mockNative.reduced = false;
  map.getViewState.mockResolvedValue(IN_VIEW);
  map.queryRenderedFeatures.mockResolvedValue([]);
  camera.setStop.mockResolvedValue(undefined);
  pinsSource.getClusterExpansionZoom.mockResolvedValue(15);
  where.mockResolvedValue(null);
  errors = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => errors.mockRestore());

async function show(props: MapProps = {}) {
  const view = await render(<Map {...props} />);
  const all = (type: string) => view.container.queryAll((i) => i.type === type);
  const one = (type: string) => {
    const found = all(type);
    expect(found).toHaveLength(1);
    return found[0];
  };
  const buttons = () => all('Pressable');
  const button = (label: string) => {
    const found = buttons().filter((b) => b.props.accessibilityLabel === label);
    expect(found).toHaveLength(1);
    return found[0];
  };
  const source = (id: string) => {
    const found = all('GeoJSONSource').filter((s) => s.props.id === id);
    expect(found).toHaveLength(1);
    return found[0];
  };
  return { ...view, all, one, buttons, button, source, show: (next: MapProps) => view.rerender(<Map {...next} />) };
}

type TestInstance = Awaited<ReturnType<typeof render>>['container'];

const kids = (of: TestInstance) => of.children as TestInstance[];
const press = (button: TestInstance) =>
  act(async () => {
    await button.props.onPress();
  });
const tap = (handlers: TestInstance, lngLat: [number, number], point: [number, number] = [120, 340]) =>
  act(async () => {
    await handlers.props.onPress({ nativeEvent: { lngLat, point } });
  });

describe('what the native map draws', () => {
  it('fills its space with the night style the app carries, without the logo, compass, rotating or tilting', async () => {
    const view = await show();
    const root = view.toJSON()!;
    expect(root.type).toBe('View');
    expect(root.props).toEqual({ style: { flex: 1 } });
    const { children, onDidFinishLoadingMap, onRegionDidChange, onPress, ...props } = view.one('MapView').props;
    expect(props).toEqual({
      style: { flex: 1 },
      mapStyle: require('../../public/map-style.json'),
      logo: false,
      compass: false,
      dragPan: true,
      touchRotate: false,
      touchPitch: false,
      attributionPosition: { bottom: 8, left: 8 },
    });
    expect(children).toBeDefined();
    expect(onDidFinishLoadingMap).toBe(onRegionDidChange);
    expect(onPress).toEqual(expect.any(Function));
  });

  it('keeps the map credits 8 points above whatever covers the bottom', async () => {
    const view = await show({ bottomInset: 100 });
    expect(view.one('MapView').props.attributionPosition).toEqual({ bottom: 108, left: 8 });
  });

  it('opens on the Twin Cities at zoom 9.5 unless told where to open', async () => {
    const metro = await show();
    expect(metro.one('Camera').props).toEqual({ initialViewState: { center: [-93.2, 44.97], zoom: 9.5, padding: { bottom: 0 } } });
    await metro.unmount();

    const asked = await show({ center: [-92.1, 46.8], zoom: 12, bottomInset: 148 });
    expect(asked.one('Camera').props).toEqual({ initialViewState: { center: [-92.1, 46.8], zoom: 12, padding: { bottom: 148 } } });
  });

  it('registers the gold star image under the app\'s own name', async () => {
    const view = await show();
    expect(view.one('Images').props).toEqual({ images: { 'glowsota-star': require('../../assets/images/map-star.png') } });
  });

  it('draws six empty sources when it has no data, the pins grouped into clusters that count their lit displays', async () => {
    const view = await show();
    expect(view.all('GeoJSONSource').map((s) => s.props)).toEqual([
      { id: 'heat', data: EMPTY },
      { id: 'halos', data: EMPTY },
      { id: 'streets', data: EMPTY },
      { id: 'route', data: EMPTY },
      { id: 'pins', data: EMPTY, cluster: true, clusterRadius: 44, clusterMaxZoom: 13, clusterProperties: { lit: ['+', ['case', ['==', ['get', 'lit'], 'lit'], 1, 0]] } },
      { id: 'route-stops', data: EMPTY },
    ]);
  });

  it('draws the pins, streets, halos, heat cells and route it is given', async () => {
    const view = await show({ pins: [NEAR, FAR], streets: [STREET], neighborhoods: [HOOD], heat: [{ lng: -93.3, lat: 44.9, n: 12 }], route: TOUR });
    expect(view.source('heat').props.data).toEqual({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-93.3, 44.9] }, properties: { n: 12 } }] });
    expect(view.source('halos').props.data).toEqual(halosGeoJSON([HOOD]));
    expect(view.source('halos').props.data.features).toHaveLength(1);
    expect(view.source('streets').props.data).toEqual(streetsGeoJSON([STREET]));
    expect(view.source('streets').props.data.features).toHaveLength(1);
    expect(view.source('pins').props.data).toEqual(pinsGeoJSON([NEAR, FAR]));
    expect(view.source('pins').props.data.features.map((f: { properties: { id: string } }) => f.properties.id)).toEqual(['a', 'b']);
    expect(view.source('route').props.data).toEqual(routeGeoJSON(TOUR).line);
    expect(view.source('route').props.data.features[0].geometry).toBe(TOUR.line);
    expect(view.source('route-stops').props.data).toEqual(routeGeoJSON(TOUR).stops);
    expect(view.source('route-stops').props.data.features).toHaveLength(3);
  });

  it('redraws the route when a new one comes', async () => {
    const view = await show({ route: TOUR });
    const shorter = { line: { type: 'LineString' as const, coordinates: [[-93.3, 44.9]] }, stops: [{ lng: -93.3, lat: 44.9 }] };
    await view.show({ route: shorter });
    expect(view.source('route').props.data.features[0].geometry).toBe(shorter.line);
    expect(view.source('route-stops').props.data.features).toHaveLength(1);
  });

  it('draws every map layer bottom to top, the pin groups showing while the heat layer has no cells', async () => {
    const view = await show({ selectedId: 'a', hoveredId: 'b' });
    const drawn = () => view.all('Layer').map((l) => l.props);
    expect(drawn()).toEqual(mapLayers({ selectedId: 'a', hoveredId: 'b', clusters: true }));
    expect(drawn().map((l) => l.id)).toEqual([
      'heat', 'halo-fill', 'halo-edge', 'street-glow', 'street-core', 'halo-label', 'route-casing', 'route-line',
      'clusters', 'cluster-count', 'pin-glow', 'pin-selected', 'pin-hover', 'pin', 'pin-hit', 'pin-stars', 'route-stop', 'route-stop-n',
    ]);
    expect(drawn().find((l) => l.id === 'clusters')!.layout).toEqual({ visibility: 'visible' });

    await view.show({ selectedId: 'a', hoveredId: 'b', heat: [] });
    expect(drawn()).toEqual(mapLayers({ selectedId: 'a', hoveredId: 'b', clusters: true }));

    await view.show({ selectedId: 'a', hoveredId: 'b', heat: [{ lng: -93.3, lat: 44.9, n: 12 }] });
    expect(drawn()).toEqual(mapLayers({ selectedId: 'a', hoveredId: 'b', clusters: false }));
    expect(drawn().find((l) => l.id === 'clusters')!.layout).toEqual({ visibility: 'none' });
  });

  it('moves the selected and hovered rings when the ids change', async () => {
    const view = await show({ selectedId: 'a' });
    await view.show({ selectedId: 'b', hoveredId: 'a' });
    expect(view.all('Layer').map((l) => l.props)).toEqual(mapLayers({ selectedId: 'b', hoveredId: 'a', clusters: true }));
  });

  it('marks a searched place with a pale dot and nothing when there is none', async () => {
    const view = await show();
    expect(view.all('Marker')).toHaveLength(0);
    await view.show({ marker: { lng: -93.1, lat: 44.8 } });
    const marker = view.one('Marker');
    expect(marker.props).toEqual({ lngLat: [-93.1, 44.8], anchor: 'bottom', children: expect.anything() });
    expect(kids(marker).map((k) => [k.type, k.props])).toEqual([
      ['View', { testID: 'search-marker', accessible: true, accessibilityLabel: 'Searched place', style: { width: 18, height: 18, borderRadius: 9, backgroundColor: TEXT, borderWidth: 3, borderColor: BG } }],
    ]);
  });

  it('shows a dropped pin as a gold dot that can be dragged and reports where it lands', async () => {
    const onPick = jest.fn();
    const view = await show({ onPick });
    expect(view.all('ViewAnnotation')).toHaveLength(0);
    await view.show({ onPick, picked: { lng: -93.3, lat: 44.9 } });
    const dropped = view.one('ViewAnnotation');
    const { onDragEnd, children, ...props } = dropped.props;
    expect(props).toEqual({ id: 'picked', lngLat: [-93.3, 44.9], draggable: true });
    expect(children).toBeDefined();
    expect(kids(dropped).map((k) => [k.type, k.props])).toEqual([
      ['View', { accessible: true, accessibilityLabel: 'The pin. Drag it onto the house', style: { width: 28, height: 28, borderRadius: 14, backgroundColor: GLOW, borderWidth: 3, borderColor: BG } }],
    ]);
    onDragEnd({ nativeEvent: { lngLat: [-93.31, 44.91] } });
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(-93.31, 44.91);
  });

  it('lets a dropped pin be dragged even when nothing listens', async () => {
    const view = await show({ picked: { lng: -93.3, lat: 44.9 } });
    expect(() => view.one('ViewAnnotation').props.onDragEnd({ nativeEvent: { lngLat: [-93.31, 44.91] } })).not.toThrow();
  });
});

describe('the native map buttons', () => {
  it('sit in one rounded column on the right, 12 points above whatever covers the bottom', async () => {
    const view = await show({ bottomInset: 100 });
    const [, column] = kids(view.container.children[0] as TestInstance);
    expect(column.type).toBe('View');
    expect(column.props).toEqual({ pointerEvents: 'box-none', style: { position: 'absolute', right: 10, bottom: 112, alignItems: 'flex-end', gap: 8 }, children: expect.anything() });
    const [group] = kids(column);
    expect(kids(column)).toHaveLength(1);
    expect(group.props.style).toEqual({ borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: LINE, backgroundColor: CARD });
    expect(kids(group)).toEqual(view.buttons());
  });

  it('are only the location button on a map without a heat layer', async () => {
    const view = await show();
    expect(view.buttons().map((b) => b.props.accessibilityLabel)).toEqual(['Show my location']);
    const { onPress, children, ...props } = view.button('Show my location').props;
    expect(props).toEqual({
      accessibilityRole: 'button',
      accessibilityLabel: 'Show my location',
      accessibilityState: {},
      style: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: CARD },
    });
    expect(onPress).toEqual(expect.any(Function));
    expect(children).toBeDefined();
  });

  it('are heat map, map key and location, in that order, on a map with a heat layer', async () => {
    const view = await show({ onToggleHeat: jest.fn() });
    expect(view.buttons().map((b) => [b.props.accessibilityRole, b.props.accessibilityLabel])).toEqual([
      ['button', 'Heat map'],
      ['button', 'Map key'],
      ['button', 'Show my location'],
    ]);
  });

  it('draw the heat button as three pale rings on the card while the heat layer is off', async () => {
    const onToggleHeat = jest.fn();
    const view = await show({ onToggleHeat });
    const heat = view.button('Heat map');
    expect(heat.props.accessibilityState).toEqual({ selected: false });
    expect(heat.props.accessibilityState.selected).toBe(false);
    expect(heat.props.style).toEqual({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: CARD });
    expect(kids(heat).map((k) => [k.type, k.props.style])).toEqual([
      ['View', { position: 'absolute', width: 18, height: 18, borderRadius: 9, backgroundColor: TEXT, opacity: 0.25 }],
      ['View', { position: 'absolute', width: 11, height: 11, borderRadius: 5.5, backgroundColor: TEXT, opacity: 0.5 }],
      ['View', { position: 'absolute', width: 5, height: 5, borderRadius: 2.5, backgroundColor: TEXT, opacity: 1 }],
    ]);
    await press(heat);
    expect(onToggleHeat).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['with cells', [{ lng: -93.3, lat: 44.9, n: 12 }]],
    ['still loading its cells', []],
  ])('draw the heat button dark on gold and selected while the heat layer is on, %s', async (_, heat) => {
    const view = await show({ onToggleHeat: jest.fn(), heat });
    const button = view.button('Heat map');
    expect(button.props.accessibilityState.selected).toBe(true);
    expect(button.props.style.backgroundColor).toBe(GLOW);
    expect(kids(button).map((k) => k.props.style.backgroundColor)).toEqual([ON_GLOW, ON_GLOW, ON_GLOW]);
  });

  it('draw the key button as three fading rows of a dot and a bar', async () => {
    const view = await show({ onToggleHeat: jest.fn() });
    const key = view.button('Map key');
    expect(key.props.accessibilityState).toEqual({ expanded: false });
    expect(key.props.accessibilityState.expanded).toBe(false);
    expect(key.props.style.backgroundColor).toBe(CARD);
    expect(kids(key).map((row) => row.props.style)).toEqual([
      { flexDirection: 'row', alignItems: 'center', gap: 4, marginVertical: 1, opacity: 1 },
      { flexDirection: 'row', alignItems: 'center', gap: 4, marginVertical: 1, opacity: 0.6 },
      { flexDirection: 'row', alignItems: 'center', gap: 4, marginVertical: 1, opacity: 0.35 },
    ]);
    for (const row of kids(key)) {
      expect(kids(row).map((k) => [k.type, k.props.style])).toEqual([
        ['View', { width: 5, height: 5, borderRadius: 3, backgroundColor: TEXT }],
        ['View', { width: 9, height: 2, borderRadius: 1, backgroundColor: TEXT }],
      ]);
    }
  });

  it('open the map key above the buttons with what each color means, and close it on a second press', async () => {
    const view = await show({ onToggleHeat: jest.fn() });
    const panels = () => view.all('View').filter((v) => v.props.accessibilityRole === 'summary');
    expect(panels()).toHaveLength(0);

    await press(view.button('Map key'));
    expect(view.button('Map key').props.accessibilityState.expanded).toBe(true);
    expect(panels()).toHaveLength(1);
    const [panel] = panels();
    const column = panel.parent!;
    expect(kids(column)[0]).toBe(panel);
    expect(kids(column)).toHaveLength(2);
    expect(panel.props.accessibilityLabel).toBe('Map key');
    expect(panel.props.style).toEqual({ width: 230, padding: 12, gap: 4, backgroundColor: CARD, borderColor: LINE, borderWidth: 1, borderRadius: 10 });
    const base = { width: 14, height: 14, borderRadius: 7 };
    const rows = kids(panel).map((row) => {
      expect(row.props.style).toEqual({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 });
      const [dot, label] = kids(row);
      expect(kids(row)).toHaveLength(2);
      expect([dot.type, label.type]).toEqual(['View', 'Text']);
      expect(label.props.style).toEqual({ color: TEXT, fontSize: 14 });
      return [label.children, dot.props.style];
    });
    expect(rows).toEqual([
      [['Lit tonight'], [base, { backgroundColor: GLOW, borderWidth: 1.5, borderColor: '#fff', boxShadow: '0 0 8px 3px #ffd166' }]],
      [['Not checked tonight'], [base, { backgroundColor: UNSURE, borderWidth: 1.5, borderColor: '#fff' }]],
      [['Dark tonight'], [base, { backgroundColor: DARK, borderWidth: 1.5, borderColor: '#fff' }]],
      [['Faded: not seen this season'], [base, { backgroundColor: UNSURE, borderWidth: 1.5, borderColor: '#fff', opacity: 0.55 }]],
      [['Group with lights on tonight'], [base, { backgroundColor: GLOW, width: 18, height: 18, borderRadius: 9 }]],
      [['Group with none lit yet'], [base, { backgroundColor: DARK, width: 18, height: 18, borderRadius: 9 }]],
      [['Glowing street'], [base, { backgroundColor: GLOW, width: 18, height: 5, borderRadius: 3, boxShadow: '0 0 6px 2px #ffd166' }]],
    ]);

    await press(view.button('Map key'));
    expect(panels()).toHaveLength(0);
    expect(view.button('Map key').props.accessibilityState.expanded).toBe(false);
  });

  it('draw the location button as a pale ring and dot until the phone says where it is', async () => {
    const view = await show();
    const [ring] = kids(view.button('Show my location'));
    expect(kids(view.button('Show my location'))).toHaveLength(1);
    expect(ring.props.style).toEqual({ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: TEXT, alignItems: 'center', justifyContent: 'center' });
    expect(kids(ring).map((k) => [k.type, k.props.style])).toEqual([['View', { width: 6, height: 6, borderRadius: 3, backgroundColor: TEXT }]]);
    expect(view.all('UserLocation')).toHaveLength(0);
    expect(where).not.toHaveBeenCalled();
  });
});

describe('finding the person on the native map', () => {
  it('eases to the phone at zoom 13 when the location button is pressed, shows the blue dot and turns the button blue', async () => {
    where.mockResolvedValue({ lng: -93.26, lat: 44.98 });
    const view = await show({ bottomInset: 148 });
    await press(view.button('Show my location'));
    expect(where).toHaveBeenCalledTimes(1);
    expect(camera.easeTo).toHaveBeenCalledTimes(1);
    expect(camera.easeTo).toHaveBeenCalledWith({ center: [-93.26, 44.98], zoom: 13, padding: { bottom: 148 }, duration: 250 });
    expect(view.all('UserLocation')).toHaveLength(1);
    const [ring] = kids(view.button('Show my location'));
    expect(ring.props.style.borderColor).toBe(ROUTE);
    expect(kids(ring)[0].props.style.backgroundColor).toBe(ROUTE);
  });

  it('stays put and shows no blue dot when the phone refuses the location', async () => {
    const view = await show();
    await press(view.button('Show my location'));
    expect(where).toHaveBeenCalledTimes(1);
    expect(camera.easeTo).not.toHaveBeenCalled();
    expect(view.all('UserLocation')).toHaveLength(0);
    expect(kids(view.button('Show my location'))[0].props.style.borderColor).toBe(TEXT);
  });

  it('takes the blue dot away again when a later ask is refused', async () => {
    where.mockResolvedValueOnce({ lng: -93.26, lat: 44.98 });
    const view = await show();
    await press(view.button('Show my location'));
    expect(view.all('UserLocation')).toHaveLength(1);
    await press(view.button('Show my location'));
    expect(view.all('UserLocation')).toHaveLength(0);
  });

  it('asks for the location once as it opens when told to locate', async () => {
    where.mockResolvedValue({ lng: -93.26, lat: 44.98 });
    const view = await show({ locate: true });
    expect(where).toHaveBeenCalledTimes(1);
    expect(camera.easeTo).toHaveBeenCalledWith({ center: [-93.26, 44.98], zoom: 13, padding: { bottom: 0 }, duration: 250 });
    expect(view.all('UserLocation')).toHaveLength(1);
    await view.show({ locate: true, selectedId: 'a' });
    expect(where).toHaveBeenCalledTimes(1);
  });

  it('eases above the sheet as it stands now, at once for a person who asked for less motion', async () => {
    mockNative.reduced = true;
    where.mockResolvedValue({ lng: -93.26, lat: 44.98 });
    const view = await show({ bottomInset: 148 });
    await view.show({ bottomInset: 300 });
    await press(view.button('Show my location'));
    expect(camera.easeTo).toHaveBeenCalledWith({ center: [-93.26, 44.98], zoom: 13, padding: { bottom: 300 }, duration: 0 });
  });

  it('logs a location that cannot be read, on opening and on a press', async () => {
    const failure = new Error('no GPS');
    where.mockRejectedValue(failure);
    const view = await show({ locate: true });
    expect(errors.mock.calls).toEqual([['Could not read the location', failure]]);
    await press(view.button('Show my location'));
    expect(errors.mock.calls).toEqual([['Could not read the location', failure], ['Could not read the location', failure]]);
    expect(camera.easeTo).not.toHaveBeenCalled();
  });
});

describe('telling the screen where the native map is', () => {
  it.each(['onDidFinishLoadingMap', 'onRegionDidChange'])('reports the center, zoom and corners on %s', async (event) => {
    map.getViewState.mockResolvedValue({ center: [-93.21, 44.96], zoom: 11.5, bounds: [-93.4, 44.8, -93, 45.1] });
    const onMoveEnd = jest.fn();
    const view = await show({ onMoveEnd });
    await view.one('MapView').props[event]();
    expect(onMoveEnd).toHaveBeenCalledTimes(1);
    expect(onMoveEnd).toHaveBeenCalledWith({ lng: -93.21, lat: 44.96, zoom: 11.5 }, { minLng: -93.4, minLat: 44.8, maxLng: -93, maxLat: 45.1 });
  });

  it('reports nothing when the map has no view to read', async () => {
    map.getViewState.mockResolvedValue(undefined);
    const onMoveEnd = jest.fn();
    const view = await show({ onMoveEnd });
    await expect(view.one('MapView').props.onRegionDidChange()).resolves.toBeUndefined();
    expect(onMoveEnd).not.toHaveBeenCalled();
  });

  it('moves without a listener', async () => {
    const view = await show();
    await expect(view.one('MapView').props.onRegionDidChange()).resolves.toBeUndefined();
    expect(map.getViewState).toHaveBeenCalledTimes(1);
  });
});

describe('moving the native map', () => {
  it('keeps the center above the sheet, moving again only when the sheet\'s height changes', async () => {
    const view = await show({ bottomInset: 148 });
    expect(camera.setStop.mock.calls).toEqual([[{ padding: { top: 0, left: 0, right: 0, bottom: 148 }, duration: 250 }]]);
    await view.show({ bottomInset: 148, selectedId: 'a' });
    expect(camera.setStop).toHaveBeenCalledTimes(1);
    await view.show({ bottomInset: 300, selectedId: 'a' });
    expect(camera.setStop).toHaveBeenCalledTimes(2);
    expect(camera.setStop).toHaveBeenLastCalledWith({ padding: { top: 0, left: 0, right: 0, bottom: 300 }, duration: 250 });
    expect(errors).not.toHaveBeenCalled();
  });

  it('logs a padding move that fails', async () => {
    const failure = new Error('no camera');
    camera.setStop.mockRejectedValue(failure);
    await show();
    expect(errors.mock.calls).toEqual([['Could not move the map above the sheet', failure]]);
  });

  it('eases to each new focus, above the sheet, and stays put with none', async () => {
    const view = await show({ bottomInset: 148 });
    expect(camera.easeTo).not.toHaveBeenCalled();
    await view.show({ bottomInset: 148, focus: { lng: -93.3, lat: 44.9, zoom: 16 } });
    expect(camera.easeTo.mock.calls).toEqual([[{ center: [-93.3, 44.9], zoom: 16, padding: { top: 0, left: 0, right: 0, bottom: 148 }, duration: 250 }]]);
    await view.show({ bottomInset: 300, focus: { lng: -93.2, lat: 45 } });
    expect(camera.easeTo).toHaveBeenCalledTimes(2);
    expect(camera.easeTo).toHaveBeenLastCalledWith({ center: [-93.2, 45], zoom: undefined, padding: { top: 0, left: 0, right: 0, bottom: 300 }, duration: 250 });
    await view.show({ bottomInset: 300, focus: null });
    expect(camera.easeTo).toHaveBeenCalledTimes(2);
  });

  it('fits each new route under the search bar and above the sheet, and fits nothing without one', async () => {
    const view = await show({ bottomInset: 100 });
    expect(camera.fitBounds).not.toHaveBeenCalled();
    await view.show({ bottomInset: 100, route: TOUR });
    expect(camera.fitBounds.mock.calls).toEqual([[[-93.3, 44.9, -93.2, 45], { padding: { top: 136, left: 40, right: 78, bottom: 140 }, duration: 250 }]]);
    await view.show({ bottomInset: 100, route: { ...TOUR } });
    expect(camera.fitBounds).toHaveBeenCalledTimes(2);
    await view.show({ bottomInset: 100, route: null });
    expect(camera.fitBounds).toHaveBeenCalledTimes(2);
  });

  it('fits a route of one stop to a box about a block wide, not to a single point', async () => {
    await show({ route: { line: { type: 'LineString', coordinates: [[-93.3, 44.9]] }, stops: [{ lng: -93.3, lat: 44.9 }] } });
    const [[west, south, east, north], options] = camera.fitBounds.mock.calls[0];
    expect(west).toBeCloseTo(-93.302, 6);
    expect(south).toBeCloseTo(44.898, 6);
    expect(east).toBeCloseTo(-93.298, 6);
    expect(north).toBeCloseTo(44.902, 6);
    expect(options).toEqual({ padding: { top: 136, left: 40, right: 78, bottom: 40 }, duration: 250 });
  });
});

describe('a dropped pin on the native map', () => {
  const drop = async (picked: { lng: number; lat: number }, zoom: number) => {
    map.getViewState.mockResolvedValue({ ...IN_VIEW, zoom });
    await show({ picked });
  };

  it('leaves the map alone when the pin is in view at zoom 15 or closer', async () => {
    await drop({ lng: -93.2, lat: 44.95 }, 15);
    expect(map.getViewState).toHaveBeenCalledTimes(1);
    expect(camera.easeTo).not.toHaveBeenCalled();
  });

  it.each([
    ['west', { lng: -93.4, lat: 44.95 }],
    ['east', { lng: -93, lat: 44.95 }],
    ['south', { lng: -93.2, lat: 44.8 }],
    ['north', { lng: -93.2, lat: 45.1 }],
  ])('counts a pin exactly on the %s edge as in view', async (_, picked) => {
    await drop(picked, 16);
    expect(camera.easeTo).not.toHaveBeenCalled();
  });

  it.each([
    ['west', { lng: -93.41, lat: 44.95 }],
    ['east', { lng: -92.99, lat: 44.95 }],
    ['south', { lng: -93.2, lat: 44.79 }],
    ['north', { lng: -93.2, lat: 45.11 }],
  ])('brings the map to a pin just past the %s edge, keeping a closer zoom', async (_, picked) => {
    await drop(picked, 17);
    expect(camera.easeTo.mock.calls).toEqual([[{ center: [picked.lng, picked.lat], zoom: 17, duration: 250 }]]);
  });

  it('zooms in to 16 on a pin in view when the map is too far out to place it on a house', async () => {
    await drop({ lng: -93.2, lat: 44.95 }, 14.9);
    expect(camera.easeTo.mock.calls).toEqual([[{ center: [-93.2, 44.95], zoom: 16, duration: 250 }]]);
  });

  it('follows each new pin and does nothing while there is none', async () => {
    mockNative.reduced = true;
    map.getViewState.mockResolvedValue({ ...IN_VIEW, zoom: 12 });
    const view = await show();
    expect(map.getViewState).not.toHaveBeenCalled();
    await view.show({ picked: { lng: -93.2, lat: 44.95 } });
    await view.show({ picked: { lng: -93.25, lat: 44.9 } });
    expect(camera.easeTo.mock.calls).toEqual([
      [{ center: [-93.2, 44.95], zoom: 16, duration: 0 }],
      [{ center: [-93.25, 44.9], zoom: 16, duration: 0 }],
    ]);
  });

  it('logs a map view that cannot be read', async () => {
    const failure = new Error('no view');
    map.getViewState.mockRejectedValue(failure);
    await show({ picked: { lng: -93.2, lat: 44.95 } });
    expect(errors.mock.calls).toEqual([['Could not read the map view', failure]]);
    expect(camera.easeTo).not.toHaveBeenCalled();
  });
});

describe('a tap on the native map', () => {
  it('drops the pin there in pick mode and looks for nothing under the finger', async () => {
    const onPick = jest.fn();
    const onPinPress = jest.fn();
    map.queryRenderedFeatures.mockResolvedValue([pinHit(NEAR)]);
    const view = await show({ onPick, onPinPress, pins: [NEAR] });
    await tap(view.one('MapView'), [-93.31, 44.91]);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(-93.31, 44.91);
    expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
    expect(onPinPress).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it('asks what lies under the finger among the groups, pins and halos, and does nothing on empty map', async () => {
    const onPinPress = jest.fn();
    const view = await show({ onPinPress, pins: [NEAR] });
    await tap(view.one('MapView'), [-93.31, 44.91], [120, 340]);
    expect(map.queryRenderedFeatures.mock.calls).toEqual([[[120, 340], { layers: ['clusters', 'pin-hit', 'halo-fill'] }]]);
    expect(onPinPress).not.toHaveBeenCalled();
    expect(camera.easeTo).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it('opens a group under the finger to the zoom that splits it, even with a pin under the same tap', async () => {
    const onPinPress = jest.fn();
    map.queryRenderedFeatures.mockResolvedValue([BARE_HIT, pinHit(NEAR), GROUP_HIT]);
    const view = await show({ onPinPress, pins: [NEAR] });
    await tap(view.one('MapView'), [-93.3, 44.9]);
    expect(pinsSource.getClusterExpansionZoom.mock.calls).toEqual([[42]]);
    expect(camera.easeTo.mock.calls).toEqual([[{ center: [-93.25, 44.95], zoom: 15, duration: 250 }]]);
    expect(onPinPress).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it('opens the pin whose center is nearest the finger, ignoring the halo it sits in', async () => {
    const onPinPress = jest.fn();
    map.queryRenderedFeatures.mockResolvedValue([HALO_HIT, BARE_HIT, pinHit(FAR), pinHit(NEAR)]);
    const view = await show({ onPinPress, pins: [FAR, NEAR] });
    await tap(view.one('MapView'), [-93.29, 44.91]);
    expect(onPinPress.mock.calls).toEqual([[NEAR]]);
    expect(camera.easeTo).not.toHaveBeenCalled();
    expect(pinsSource.getClusterExpansionZoom).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it('opens a halo to its streets and pins, at once for a person who asked for less motion', async () => {
    mockNative.reduced = true;
    const onPinPress = jest.fn();
    map.queryRenderedFeatures.mockResolvedValue([HALO_HIT]);
    const view = await show({ onPinPress, pins: [NEAR] });
    await tap(view.one('MapView'), [-93.295, 44.905]);
    expect(camera.easeTo.mock.calls).toEqual([[{ center: [-93.295, 44.905], zoom: 14, duration: 0 }]]);
    expect(onPinPress).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it('opens a group at once for a person who asked for less motion', async () => {
    mockNative.reduced = true;
    map.queryRenderedFeatures.mockResolvedValue([GROUP_HIT]);
    pinsSource.getClusterExpansionZoom.mockResolvedValue(12);
    const view = await show();
    await tap(view.one('MapView'), [-93.25, 44.95]);
    expect(camera.easeTo.mock.calls).toEqual([[{ center: [-93.25, 44.95], zoom: 12, duration: 0 }]]);
  });

  it('zooms in on a pin it no longer holds, as it does for a halo', async () => {
    map.queryRenderedFeatures.mockResolvedValue([pinHit(NEAR)]);
    const view = await show({ onPinPress: jest.fn() });
    await tap(view.one('MapView'), [-93.3, 44.9]);
    expect(camera.easeTo.mock.calls).toEqual([[{ center: [-93.3, 44.9], zoom: 14, duration: 250 }]]);
    expect(errors).not.toHaveBeenCalled();
  });

  it('takes a tap on a pin when nothing listens for it', async () => {
    map.queryRenderedFeatures.mockResolvedValue([pinHit(NEAR)]);
    const view = await show({ pins: [NEAR] });
    await tap(view.one('MapView'), [-93.3, 44.9]);
    expect(camera.easeTo).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it('logs a tap it cannot read', async () => {
    const failure = new Error('no features');
    map.queryRenderedFeatures.mockRejectedValue(failure);
    const view = await show({ pins: [NEAR] });
    await tap(view.one('MapView'), [-93.3, 44.9]);
    expect(errors.mock.calls).toEqual([['Could not read the map tap', failure]]);
  });
});

describe('before the native map has handed out its controls', () => {
  beforeEach(() => {
    mockNative.ready = { map: false, camera: false, pins: false };
  });

  it('opens, moves nothing and logs nothing, whatever it is asked to show', async () => {
    const view = await show({ locate: true, bottomInset: 148, focus: { lng: -93.3, lat: 44.9 }, route: TOUR, picked: { lng: -93.3, lat: 44.9 } });
    expect(view.buttons()).toHaveLength(1);
    expect(camera.setStop).not.toHaveBeenCalled();
    expect(camera.easeTo).not.toHaveBeenCalled();
    expect(camera.fitBounds).not.toHaveBeenCalled();
    expect(map.getViewState).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it('still marks the person as found when the location comes', async () => {
    where.mockResolvedValue({ lng: -93.26, lat: 44.98 });
    const view = await show();
    await act(async () => {
      await expect(view.button('Show my location').props.onPress()).resolves.toBeUndefined();
    });
    expect(view.all('UserLocation')).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled();
  });

  it('reports no move', async () => {
    const onMoveEnd = jest.fn();
    const view = await show({ onMoveEnd });
    await expect(view.one('MapView').props.onRegionDidChange()).resolves.toBeUndefined();
    expect(onMoveEnd).not.toHaveBeenCalled();
  });

  it('takes a tap as a tap on empty map', async () => {
    const onPinPress = jest.fn();
    const view = await show({ onPinPress, pins: [NEAR] });
    await tap(view.one('MapView'), [-93.3, 44.9]);
    expect(onPinPress).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('while the native camera is not ready', () => {
  beforeEach(() => {
    mockNative.ready.camera = false;
  });

  it('reads the view for a dropped pin out of sight and logs nothing', async () => {
    await show({ picked: { lng: -92.9, lat: 44.95 } });
    expect(map.getViewState).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
  });

  it.each([
    ['a group', GROUP_HIT],
    ['a halo', HALO_HIT],
  ])('takes a tap on %s and logs nothing', async (_, under) => {
    map.queryRenderedFeatures.mockResolvedValue([under]);
    const view = await show();
    await tap(view.one('MapView'), [-93.25, 44.95]);
    expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('while the native pins source is not ready', () => {
  it('still moves to a tapped group, leaving the zoom to the camera', async () => {
    mockNative.ready.pins = false;
    map.queryRenderedFeatures.mockResolvedValue([GROUP_HIT]);
    const view = await show();
    await tap(view.one('MapView'), [-93.25, 44.95]);
    expect(pinsSource.getClusterExpansionZoom).not.toHaveBeenCalled();
    expect(camera.easeTo.mock.calls).toEqual([[{ center: [-93.25, 44.95], zoom: undefined, duration: 250 }]]);
    expect(errors).not.toHaveBeenCalled();
  });
});
