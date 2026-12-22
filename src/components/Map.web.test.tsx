import { act, Activity } from 'react';

import type { MapProps } from './Map.types';
import { mapLayers, pinsGeoJSON, routeGeoJSON } from '@/lib/mapLayers';
import { halosGeoJSON, streetsGeoJSON } from '@/lib/streets';
import type { HotStreet, Neighborhood } from '@/lib/streets';
import type { Pin } from '@/lib/types';
import { cleanup, render } from '@/testing/web';

type Handler = (event?: unknown) => unknown;
type Added = { onAdd(map: MockMap): HTMLElement; onRemove(map: MockMap): void };

class MockPoint {
  constructor(readonly x: number, readonly y: number) {}
  dist(to: MockPoint) {
    return Math.hypot(this.x - to.x, this.y - to.y);
  }
}

class MockBounds {
  readonly points: [number, number][] = [];
  extend(xy: [number, number]) {
    this.points.push(xy);
    return this;
  }
}

class MockControl {
  readonly element = document.createElement('div');
  constructor(readonly options: unknown) {}
  onAdd() {
    return this.element;
  }
  onRemove() {
    this.element.remove();
  }
}

class MockCredits extends MockControl {
  onAdd() {
    this.element.className = 'maplibregl-ctrl maplibregl-ctrl-attrib maplibregl-compact maplibregl-compact-show';
    this.element.setAttribute('open', '');
    return this.element;
  }
}

class MockZoomButtons extends MockControl {}

class MockGeolocate extends MockControl {
  readonly trigger = jest.fn();
}

class MockMarker {
  static made: MockMarker[] = [];
  readonly element = document.createElement('div');
  readonly handlers: Record<string, () => void> = {};
  at: [number, number] | null = null;
  map: MockMap | null = null;
  constructor(readonly options: unknown) {
    MockMarker.made.push(this);
  }
  setLngLat(at: [number, number]) {
    this.at = at;
    return this;
  }
  addTo(map: MockMap) {
    this.map = map;
    map.getContainer().appendChild(this.element);
    return this;
  }
  getElement() {
    return this.element;
  }
  getLngLat() {
    return { lng: this.at![0], lat: this.at![1] };
  }
  on(type: string, handler: () => void) {
    this.handlers[type] = handler;
    return this;
  }
  remove() {
    this.map = null;
    this.element.remove();
    return this;
  }
}

class MockMap {
  static made: MockMap[] = [];
  readonly controls: { control: Added; position: string }[] = [];
  readonly listeners: { type: string; layer?: string; handler: Handler }[] = [];
  readonly sources = new globalThis.Map<string, { spec: unknown; setData: jest.Mock; getClusterExpansionZoom: jest.Mock }>();
  readonly layers: { id: string }[] = [];
  readonly images: Record<string, unknown> = {};
  readonly canvas = document.createElement('div');
  rendered: Record<string, unknown[]> = {};
  view = { lng: -93.21, lat: 44.96, zoom: 11.5, west: -93.4, south: 44.8, east: -93, north: 45.1 };
  padding = { top: 0, left: 0, right: 0, bottom: 0 };
  constructor(readonly options: { container: HTMLElement }) {
    MockMap.made.push(this);
  }
  addControl = jest.fn((control: Added, position: string) => {
    this.controls.push({ control, position });
    this.options.container.appendChild(control.onAdd(this));
    return this;
  });
  on(type: string, a: string | Handler, b?: Handler) {
    this.listeners.push(typeof a === 'string' ? { type, layer: a, handler: b! } : { type, handler: a });
    return this;
  }
  fire(type: string, layer?: string, event?: unknown) {
    return Promise.all(this.listeners.filter((l) => l.type === type && l.layer === layer).map((l) => l.handler(event)));
  }
  addSource = jest.fn((id: string, spec: unknown) => {
    this.sources.set(id, { spec, setData: jest.fn(), getClusterExpansionZoom: jest.fn(async () => 14) });
  });
  getSource = jest.fn((id: string) => this.sources.get(id));
  hasImage = jest.fn((id: string) => id in this.images);
  addImage = jest.fn((id: string, image: unknown, options: unknown) => {
    this.images[id] = { image, options };
  });
  addLayer = jest.fn((layer: { id: string }) => {
    this.layers.push(layer);
  });
  getLayer = (id: string) => this.layers.find((l) => l.id === id);
  setLayoutProperty = jest.fn();
  setFilter = jest.fn();
  easeTo = jest.fn();
  fitBounds = jest.fn();
  setPadding = jest.fn((padding: typeof this.padding) => {
    this.padding = padding;
  });
  getPadding = () => this.padding;
  getZoom = () => this.view.zoom;
  getCenter = () => ({ lng: this.view.lng, lat: this.view.lat });
  getBounds = () => {
    const v = this.view;
    return {
      getWest: () => v.west,
      getSouth: () => v.south,
      getEast: () => v.east,
      getNorth: () => v.north,
      contains: ([lng, lat]: number[]) => lng >= v.west && lng <= v.east && lat >= v.south && lat <= v.north,
    };
  };
  project = ([lng, lat]: [number, number]) => new MockPoint(Math.round((lng + 94) * 1000) + 0.4, Math.round((46 - lat) * 1000) + 0.6);
  queryRenderedFeatures = jest.fn((a?: unknown, b?: { layers?: string[] }) => {
    const options = (a instanceof MockPoint ? b : a) as { layers?: string[] } | undefined;
    return (options?.layers ?? Object.keys(this.rendered)).flatMap((id) => this.rendered[id] ?? []);
  });
  getContainer = () => this.options.container;
  getCanvas = () => this.canvas;
  remove = jest.fn(() => {
    for (const { control } of this.controls) control.onRemove(this);
  });
}

const mockSetWorkerUrl = jest.fn();

jest.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
// The library ships as an ES module only, which Jest cannot find, so the stand-in is registered by name.
jest.mock(
  'maplibre-gl',
  () => ({
    __esModule: true,
    setWorkerUrl: mockSetWorkerUrl,
    Map: MockMap,
    Marker: MockMarker,
    LngLatBounds: MockBounds,
    AttributionControl: MockCredits,
    NavigationControl: MockZoomButtons,
    GeolocateControl: MockGeolocate,
  }),
  { virtual: true },
);

const WebMap = (jest.requireActual('./Map.web.tsx') as { default: (props: MapProps) => React.ReactNode }).default;
const WORKER_URLS = mockSetWorkerUrl.mock.calls.slice();

const CARD = '#141b33';
const LINE = '#27304f';
const TEXT = '#eef2ff';
const GLOW = '#ffd166';
const DARK = '#5b6788';
const UNSURE = '#f4a261';
const ON_GLOW = '#1a1300';
const SHADOW = '0 2px 8px rgba(0, 0, 0, 0.45)';
const REDUCED = '(prefers-reduced-motion: reduce)';
const PHONE = '(max-width:767px)';
const NO_PADDING = { top: 0, left: 0, right: 0, bottom: 0 };
const EMPTY = { type: 'FeatureCollection', features: [] };
const CLUSTERING = { cluster: true, clusterRadius: 44, clusterMaxZoom: 13, clusterProperties: { lit: ['+', ['case', ['==', ['get', 'lit'], 'lit'], 1, 0]] } };

// Projected by the fake map to (700.4, 1100.6), (720.4, 1100.6) and (800.4, 1000.6).
const NEAR: Pin = { id: 'a', slug: 'candy-lane', title: 'Candy Lane', lng: -93.3, lat: 44.9, lit_state: 'lit', confirmed: true, like_count: 3, thumb: null };
const TIED: Pin = { id: 't', slug: 'next-door', title: 'Next Door', lng: -93.28, lat: 44.9, lit_state: 'unknown', confirmed: true, like_count: 0, thumb: null };
const FAR: Pin = { id: 'b', slug: 'far-house', title: 'Far House', lng: -93.2, lat: 45, lit_state: 'dark', confirmed: false, like_count: 0, thumb: null };
/** Ten pixels from NEAR and from TIED. */
const FINGER = new MockPoint(710.4, 1100.6);
const STREET: HotStreet = { id: 7, name: 'Elm St', city: 'Edina', display_count: 4, lit_tonight: 2, glow_score: 9, geom: { type: 'LineString', coordinates: [[-93.3, 44.9], [-93.31, 44.91]] } };
const HOOD: Neighborhood = {
  id: 'h1', street: 'Elm St', city: 'Edina', display_count: 5, lit_tonight: 1, lng: -93.3, lat: 44.9,
  halo: { type: 'Polygon', coordinates: [[[-93.3, 44.9], [-93.29, 44.9], [-93.29, 44.91], [-93.3, 44.9]]] },
};
const CELL = { lng: -93.3, lat: 44.9, n: 12 };
const TOUR = {
  line: { type: 'LineString' as const, coordinates: [[-93.25, 44.85], [-93.3, 44.9], [-93.2, 45]] },
  stops: [{ lng: -93.3, lat: 44.9 }, { lng: -93.2, lat: 45 }],
  end: { lng: -93.25, lat: 44.95 },
};
const NO_ROAD = { line: { type: 'LineString' as const, coordinates: [] }, stops: [{ lng: -93.3, lat: 44.9 }] };

const hit = (pin: Pin) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [pin.lng, pin.lat] }, properties: { id: pin.id } });
const BARE = { type: 'Feature', geometry: { type: 'Point', coordinates: [-93.3, 44.9] }, properties: null };
const GROUP = { type: 'Feature', geometry: { type: 'Point', coordinates: [-93.25, 44.95] }, properties: { cluster_id: 42, lit: 2 } };

/** The text a browser gives back for the same markup or style, so expectations can be written as the source writes them. */
const html = (raw: string) => Object.assign(document.createElement('div'), { innerHTML: raw }).innerHTML;
const css = (raw: string) => {
  const probe = document.createElement('div');
  probe.style.cssText = raw;
  return probe.style.cssText;
};

const STAR_IMAGE = { width: 24, height: 24 };
let media: Record<string, boolean>;
let drawn: unknown[][];
let canvases: HTMLCanvasElement[];
let uncaught: unknown[];
const noteUncaught = (e: ErrorEvent) => uncaught.push(e.error);

beforeEach(() => {
  MockMap.made = [];
  MockMarker.made = [];
  media = {};
  drawn = [];
  canvases = [];
  uncaught = [];
  window.matchMedia = jest.fn((query: string) => ({ matches: media[query] ?? false })) as unknown as typeof window.matchMedia;
  window.addEventListener('error', noteUncaught);
  const cents = (n: number) => Math.round(n * 100) / 100;
  const pen = {
    fillStyle: '',
    beginPath: () => drawn.push(['beginPath']),
    lineTo: (x: number, y: number) => drawn.push(['lineTo', cents(x), cents(y)]),
    closePath: () => drawn.push(['closePath']),
    fill: () => drawn.push(['fill', pen.fillStyle]),
    getImageData: (...box: number[]) => {
      drawn.push(['getImageData', ...box]);
      return STAR_IMAGE;
    },
  };
  // jsdom has no canvas to draw on.
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    canvases.push(this);
    return kind === '2d' ? pen : null;
  } as never);
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
  window.removeEventListener('error', noteUncaught);
  document.getElementById('glowsota-map-css')?.remove();
});

const fire = (map: MockMap, type: string, layer?: string, event?: unknown) =>
  act(async () => {
    await map.fire(type, layer, event);
  });

async function open(props: MapProps = {}) {
  const view = await render(<WebMap {...props} />);
  const el = view.container.firstElementChild as HTMLElement;
  const map = MockMap.made[MockMap.made.length - 1];
  const button = (label: string) => el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  return { ...view, el, map, button, show: (next: MapProps) => view.rerender(<WebMap {...next} />) };
}

async function loaded(props: MapProps = {}, before?: (map: MockMap) => void) {
  const view = await open(props);
  before?.(view.map);
  await fire(view.map, 'load');
  return view;
}

const source = (map: MockMap, id: string) => map.sources.get(id)!;
const key = (el: HTMLElement) => el.querySelector<HTMLElement>('#glowsota-map-key')!;

describe('setting up the web map', () => {
  it('loads the map worker from the site root', () => {
    expect(WORKER_URLS).toEqual([['/maplibre-gl-worker.mjs']]);
  });

  it('fills its box, with the floating-top class only under a floating search bar', async () => {
    const plain = await open();
    expect(plain.container.children).toHaveLength(1);
    expect(plain.el.tagName).toBe('DIV');
    expect(plain.el.style.position).toBe('absolute');
    expect(plain.el.hasAttribute('class')).toBe(false);
    const floating = await open({ floatingTop: true });
    expect(floating.el.className).toBe('lf-floating-top');
  });

  it('opens one map on the Twin Cities at zoom 9.5 with the app\'s night style and no stock credits', async () => {
    const view = await open();
    expect(MockMap.made).toHaveLength(1);
    expect(view.map.options).toEqual({ container: view.el, style: '/map-style.json', center: [-93.2, 44.97], zoom: 9.5, attributionControl: false, cooperativeGestures: false });
    expect(view.map.options.container).toBe(view.el);
    await view.show({ selectedId: 'a' });
    expect(MockMap.made).toHaveLength(1);
  });

  it('opens where it is told, and in a form leaves one finger to scroll the page', async () => {
    const view = await open({ center: [-92.1, 46.8], zoom: 12, onPick: jest.fn() });
    expect(view.map.options).toEqual({ container: view.el, style: '/map-style.json', center: [-92.1, 46.8], zoom: 12, attributionControl: false, cooperativeGestures: true });
  });

  it('styles the map buttons once, however many maps are open', async () => {
    await open();
    await open();
    const sheets = document.head.querySelectorAll('#glowsota-map-css');
    expect(sheets).toHaveLength(1);
    expect(sheets[0].tagName).toBe('STYLE');
    expect(sheets[0].textContent).toBe(
      '.maplibregl-ctrl-group button{width:44px;height:44px}' +
        `.maplibregl-ctrl-group:not(:empty){background:${CARD};border:1px solid ${LINE};border-radius:10px;overflow:hidden;box-shadow:${SHADOW}}` +
        `.maplibregl-ctrl-group button+button{border-top:1px solid ${LINE}}` +
        '.maplibregl-ctrl-group button:not(:disabled):hover{background-color:rgba(255,255,255,0.08)}' +
        `.maplibregl-ctrl-group button:focus:focus-visible{box-shadow:inset 0 0 0 2px ${TEXT}}` +
        '@media (forced-colors:none){.maplibregl-ctrl-zoom-in .maplibregl-ctrl-icon,.maplibregl-ctrl-zoom-out .maplibregl-ctrl-icon,' +
        '.maplibregl-ctrl-geolocate:not(:disabled):not([class*="-active"]):not([class*="-background"]) .maplibregl-ctrl-icon{filter:invert(1)}}' +
        '@media (max-width:767px){.lf-floating-top .maplibregl-ctrl-top-left,.lf-floating-top .maplibregl-ctrl-top-right{top:116px}' +
        '.maplibregl-ctrl-top-left .maplibregl-ctrl-attrib{box-sizing:border-box;max-width:calc(100vw - 84px)}}',
    );
  });

  it('puts compact credits top left, and zoom and location buttons top right', async () => {
    const view = await open();
    expect(view.map.controls.map(({ control, position }) => [control.constructor, (control as unknown as MockControl).options, position])).toEqual([
      [MockCredits, { compact: true }, 'top-left'],
      [MockZoomButtons, { showCompass: false }, 'top-right'],
      [MockGeolocate, { positionOptions: { enableHighAccuracy: true }, fitBoundsOptions: { maxZoom: 13, duration: 250 }, trackUserLocation: true }, 'top-right'],
    ]);
    expect(window.matchMedia).toHaveBeenCalledWith(REDUCED);
  });

  it('jumps to the person\'s location, without easing, for a person who asked for less motion', async () => {
    media[REDUCED] = true;
    const view = await open();
    expect((view.map.controls[2].control as unknown as MockControl).options).toEqual({ positionOptions: { enableHighAccuracy: true }, fitBoundsOptions: { maxZoom: 13, duration: 0 }, trackUserLocation: true });
  });

  it('takes the map away, with its controls, when the screen closes', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    const boxes = [view.button('Heat map').parentElement!, view.button('Map key').parentElement!];
    expect(boxes.map((box) => box.parentElement)).toEqual([view.el, view.el]);
    view.unmount();
    expect(view.map.remove).toHaveBeenCalledTimes(1);
    expect(boxes.map((box) => box.parentElement)).toEqual([null, null]);
  });
});

describe('the map credits', () => {
  const credits = (el: HTMLElement) => el.querySelector('.maplibregl-ctrl-attrib')!;

  it('fold after five seconds, not sooner', async () => {
    jest.useFakeTimers();
    const view = await open();
    jest.advanceTimersByTime(4999);
    expect(credits(view.el).className).toBe('maplibregl-ctrl maplibregl-ctrl-attrib maplibregl-compact maplibregl-compact-show');
    expect(credits(view.el).hasAttribute('open')).toBe(true);
    jest.advanceTimersByTime(1);
    expect(credits(view.el).className).toBe('maplibregl-ctrl maplibregl-ctrl-attrib maplibregl-compact');
    expect(credits(view.el).hasAttribute('open')).toBe(false);
  });

  it('are left alone when the map has none to fold', async () => {
    jest.useFakeTimers();
    const view = await open();
    credits(view.el).remove();
    expect(() => jest.advanceTimersByTime(5000)).not.toThrow();
  });

  it('are not folded after the screen has closed', async () => {
    jest.useFakeTimers();
    const view = await open();
    const looked = jest.spyOn(view.el, 'querySelector');
    view.unmount();
    jest.advanceTimersByTime(5000);
    expect(looked).not.toHaveBeenCalled();
  });
});

describe('the heat map button', () => {
  it('is missing, with the map key, from a map without a heat layer', async () => {
    const view = await open();
    expect(view.el.querySelectorAll('button')).toHaveLength(0);
    expect(view.map.controls).toHaveLength(3);
    await view.show({ heat: [CELL] });
    expect(view.el.querySelectorAll('button')).toHaveLength(0);
  });

  it('sits top right in the stock button style, named for screen readers and for a mouse', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    expect(view.map.controls.map((c) => c.position)).toEqual(['top-left', 'top-right', 'top-right', 'top-right', 'top-right']);
    const heat = view.button('Heat map');
    const box = heat.parentElement!;
    expect(box).toBe(view.map.controls[3].control.onAdd(view.map));
    expect(box.tagName).toBe('DIV');
    expect(box.className).toBe('maplibregl-ctrl maplibregl-ctrl-group');
    expect([...box.children]).toEqual([heat]);
    expect(Object.fromEntries([...heat.attributes].map((a) => [a.name, a.value]))).toEqual({
      type: 'button',
      title: 'Heat map: where the displays are',
      'aria-label': 'Heat map',
      'aria-pressed': 'false',
      style: css(`color:${TEXT}`),
    });
    expect(heat.innerHTML).toBe(
      html(
        '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="margin:auto;display:block">' +
          '<circle cx="12" cy="12" r="9" fill="currentColor" opacity="0.25"/><circle cx="12" cy="12" r="5.5" fill="currentColor" opacity="0.5"/>' +
          '<circle cx="12" cy="12" r="2.5" fill="currentColor"/></svg>',
      ),
    );
    expect(heat.querySelectorAll('svg > circle')).toHaveLength(3);
  });

  it.each([
    ['with cells', [CELL]],
    ['still loading its cells', []],
  ])('opens pressed, dark on gold, over a heat layer that is on, %s', async (_, heat) => {
    const view = await open({ onToggleHeat: jest.fn(), heat });
    expect(view.button('Heat map').getAttribute('aria-pressed')).toBe('true');
    expect(view.button('Heat map').getAttribute('style')).toBe(css(`color:${ON_GLOW};background-color:${GLOW}`));
  });

  it('follows the heat layer on and off', async () => {
    const onToggleHeat = jest.fn();
    const view = await open({ onToggleHeat });
    await view.show({ onToggleHeat, heat: [] });
    expect(view.button('Heat map').getAttribute('aria-pressed')).toBe('true');
    expect(view.button('Heat map').getAttribute('style')).toBe(css(`color:${ON_GLOW};background-color:${GLOW}`));
    await view.show({ onToggleHeat, heat: null });
    expect(view.button('Heat map').getAttribute('aria-pressed')).toBe('false');
    expect(view.button('Heat map').getAttribute('style')).toBe(css(`color:${TEXT}`));
  });

  it('calls the newest toggle on each click, and nothing once the toggle is gone', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const view = await open({ onToggleHeat: first });
    view.button('Heat map').click();
    expect(first).toHaveBeenCalledTimes(1);
    await view.show({ onToggleHeat: second });
    view.button('Heat map').click();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    await view.show({});
    view.button('Heat map').click();
    expect(second).toHaveBeenCalledTimes(1);
    expect(uncaught).toEqual([]);
  });
});

describe('the map key', () => {
  const dot = (color: string, extra = '') => `<span aria-hidden="true" style="flex:none;width:14px;height:14px;border-radius:7px;border:1.5px solid #fff;background:${color};${extra}"></span>`;
  const row = (mark: string, label: string) => `<div style="display:flex;align-items:center;gap:10px;min-height:28px">${mark}<span>${label}</span></div>`;
  const GROUP_DOT = 'border:none;width:18px;height:18px;border-radius:9px';
  const pointer = (on: EventTarget) => act(async () => void on.dispatchEvent(new Event('pointerdown', { bubbles: true })));
  const press = (name: string) => act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));

  it('is a button beside a closed panel, in the stock button style', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    const button = view.button('Map key');
    const box = button.parentElement!;
    const panel = key(view.el);
    expect(box).toBe(view.map.controls[4].control.onAdd(view.map));
    expect(box.tagName).toBe('DIV');
    expect(box.className).toBe('maplibregl-ctrl maplibregl-ctrl-group');
    expect(box.getAttribute('style')).toBe(css('position:relative;overflow:visible'));
    expect([...box.children]).toEqual([button, panel]);
    expect(Object.fromEntries([...button.attributes].map((a) => [a.name, a.value]))).toEqual({
      type: 'button',
      title: 'Map key: what the colors mean',
      'aria-label': 'Map key',
      'aria-controls': 'glowsota-map-key',
      'aria-expanded': 'false',
      style: css(`color:${TEXT}`),
    });
    expect(button.innerHTML).toBe(
      html(
        '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="margin:auto;display:block" fill="currentColor">' +
          '<circle cx="6" cy="7" r="2.5"/><rect x="11" y="6" width="9" height="2" rx="1"/><circle cx="6" cy="12" r="2.5" opacity="0.6"/>' +
          '<rect x="11" y="11" width="9" height="2" rx="1"/><circle cx="6" cy="17" r="2.5" opacity="0.35"/><rect x="11" y="16" width="9" height="2" rx="1"/></svg>',
      ),
    );
    expect(button.querySelectorAll('svg > *')).toHaveLength(6);
    expect(panel.tagName).toBe('DIV');
    expect(panel.hidden).toBe(true);
  });

  it('says what each pin color, group and glowing line means', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    const panel = key(view.el);
    expect(Object.fromEntries([...panel.attributes].map((a) => [a.name, a.value]))).toEqual({
      id: 'glowsota-map-key',
      role: 'group',
      'aria-label': 'Map key',
      hidden: '',
      style: css(
        `position:absolute;top:0;right:52px;width:220px;padding:10px 12px;background:${CARD};border:1px solid ${LINE};` +
          `border-radius:10px;box-shadow:${SHADOW};color:${TEXT};font:14px/1.3 system-ui,sans-serif`,
      ),
    });
    expect(panel.style.right).toBe('52px');
    expect(panel.style.borderRadius).toBe('10px');
    expect(panel.innerHTML).toBe(
      row(dot(GLOW, `box-shadow:0 0 8px 3px ${GLOW}`), 'Lit tonight') +
        row(dot(UNSURE), 'Not checked tonight') +
        row(dot(DARK), 'Dark tonight') +
        row(dot(UNSURE, 'opacity:0.55'), 'Faded: not seen this season') +
        row(dot(GLOW, GROUP_DOT), 'Group with lights on tonight') +
        row(dot(DARK, GROUP_DOT), 'Group with none lit yet') +
        row(`<span aria-hidden="true" style="flex:none;width:18px;height:5px;border-radius:3px;background:${GLOW};box-shadow:0 0 6px 2px ${GLOW}"></span>`, 'Glowing street'),
    );
    expect([...panel.children].map((r) => r.textContent)).toEqual([
      'Lit tonight', 'Not checked tonight', 'Dark tonight', 'Faded: not seen this season', 'Group with lights on tonight', 'Group with none lit yet', 'Glowing street',
    ]);
  });

  it('opens on a click and closes on the next', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    view.button('Map key').click();
    expect(key(view.el).hidden).toBe(false);
    expect(view.button('Map key').getAttribute('aria-expanded')).toBe('true');
    view.button('Map key').click();
    expect(key(view.el).hidden).toBe(true);
    expect(view.button('Map key').getAttribute('aria-expanded')).toBe('false');
    view.button('Map key').click();
    expect(key(view.el).hidden).toBe(false);
  });

  it('closes on Escape from anywhere and hands the focus back to its button', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    view.button('Map key').click();
    await press('a');
    expect(key(view.el).hidden).toBe(false);
    expect(document.activeElement).not.toBe(view.button('Map key'));
    await press('Escape');
    expect(key(view.el).hidden).toBe(true);
    expect(view.button('Map key').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(view.button('Map key'));
  });

  it('leaves the focus alone on Escape while it is closed', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    await press('Escape');
    expect(document.activeElement).not.toBe(view.button('Map key'));
    expect(key(view.el).hidden).toBe(true);
  });

  it('closes on a tap anywhere else, and stays open on a tap inside it', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    view.button('Map key').click();
    await pointer(key(view.el).firstElementChild!);
    expect(key(view.el).hidden).toBe(false);
    await pointer(view.button('Map key'));
    expect(key(view.el).hidden).toBe(false);
    await pointer(document.body);
    expect(key(view.el).hidden).toBe(true);
    expect(view.button('Map key').getAttribute('aria-expanded')).toBe('false');
  });

  it('stops listening for Escape once the map is gone', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    const panel = key(view.el);
    view.button('Map key').click();
    view.unmount();
    await press('Escape');
    expect(panel.hidden).toBe(false);
  });

  it('stops listening for taps once the map is gone', async () => {
    const view = await open({ onToggleHeat: jest.fn() });
    const panel = key(view.el);
    view.button('Map key').click();
    view.unmount();
    await pointer(document.body);
    expect(panel.hidden).toBe(false);
  });
});

describe('telling the screen where the web map is', () => {
  it('reports the center, zoom and corners when the map loads and after every move', async () => {
    const onMoveEnd = jest.fn();
    const view = await open({ onMoveEnd });
    expect(onMoveEnd).not.toHaveBeenCalled();
    await fire(view.map, 'load');
    expect(onMoveEnd.mock.calls).toEqual([[{ lng: -93.21, lat: 44.96, zoom: 11.5 }, { minLng: -93.4, minLat: 44.8, maxLng: -93, maxLat: 45.1 }]]);
    view.map.view = { lng: -93.1, lat: 45, zoom: 13, west: -93.2, south: 44.9, east: -93.05, north: 45.2 };
    await fire(view.map, 'moveend');
    expect(onMoveEnd).toHaveBeenCalledTimes(2);
    expect(onMoveEnd).toHaveBeenLastCalledWith({ lng: -93.1, lat: 45, zoom: 13 }, { minLng: -93.2, minLat: 44.9, maxLng: -93.05, maxLat: 45.2 });
  });

  it('reports to the newest listener, and moves without one', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const view = await open({ onMoveEnd: first });
    await view.show({ onMoveEnd: second });
    await fire(view.map, 'moveend');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    await view.show({});
    await fire(view.map, 'moveend');
    expect(second).toHaveBeenCalledTimes(1);
    expect(view.el.dataset.routeBox).toBe('');
  });

  it('notes the route\'s on-screen box, in whole pixels, after every move', async () => {
    const view = await open();
    expect(view.el.dataset.routeBox).toBeUndefined();
    await fire(view.map, 'moveend');
    expect(view.el.dataset.routeBox).toBe('');
    await view.show({ route: TOUR });
    await fire(view.map, 'moveend');
    expect(view.el.dataset.routeBox).toBe('700,1001,800,1151');
    await view.show({ route: NO_ROAD });
    await fire(view.map, 'moveend');
    expect(view.el.dataset.routeBox).toBe('');
    await view.show({ route: null });
    await fire(view.map, 'moveend');
    expect(view.el.dataset.routeBox).toBe('');
  });

  it('notes how many drawn groups hold a lit display, once the groups are drawn', async () => {
    const view = await open();
    view.map.rendered = { clusters: [{ properties: { lit: 2 } }, { properties: { lit: 0 } }, { properties: { lit: 1 } }], 'pin-hit': [hit(NEAR)] };
    await fire(view.map, 'idle');
    expect(view.map.queryRenderedFeatures).not.toHaveBeenCalled();
    expect(view.el.dataset.clusterLit).toBeUndefined();
    await fire(view.map, 'load');
    await fire(view.map, 'idle');
    expect(view.map.queryRenderedFeatures.mock.calls).toEqual([[{ layers: ['clusters'] }]]);
    expect(view.el.dataset.clusterLit).toBe('2/3');
  });
});

describe('when the web map has loaded', () => {
  it('adds six empty sources when it has no data, the pins grouped into clusters that count their lit displays', async () => {
    const { map } = await loaded();
    expect(map.addSource.mock.calls).toEqual([
      ['heat', { type: 'geojson', data: EMPTY }],
      ['halos', { type: 'geojson', data: EMPTY }],
      ['streets', { type: 'geojson', data: EMPTY }],
      ['route', { type: 'geojson', data: EMPTY }],
      ['pins', { type: 'geojson', data: EMPTY, ...CLUSTERING }],
      ['route-stops', { type: 'geojson', data: EMPTY }],
    ]);
  });

  it('fills the sources with the newest pins, streets, halos, heat cells and route', async () => {
    const view = await open({ pins: [FAR] });
    await view.show({ pins: [NEAR, FAR], streets: [STREET], neighborhoods: [HOOD], heat: [CELL], route: TOUR });
    await fire(view.map, 'load');
    expect(view.map.addSource.mock.calls).toEqual([
      ['heat', { type: 'geojson', data: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-93.3, 44.9] }, properties: { n: 12 } }] } }],
      ['halos', { type: 'geojson', data: halosGeoJSON([HOOD]) }],
      ['streets', { type: 'geojson', data: streetsGeoJSON([STREET]) }],
      ['route', { type: 'geojson', data: routeGeoJSON(TOUR).line }],
      ['pins', { type: 'geojson', data: pinsGeoJSON([NEAR, FAR]), ...CLUSTERING }],
      ['route-stops', { type: 'geojson', data: routeGeoJSON(TOUR).stops }],
    ]);
    const features = (id: string) => (source(view.map, id).spec as { data: { features: unknown[] } }).data.features;
    expect(['heat', 'halos', 'streets', 'route', 'pins', 'route-stops'].map((id) => features(id).length)).toEqual([1, 1, 1, 1, 2, 3]);
  });

  it('draws a gold five-point star for the star counts, at twice its size for sharp screens', async () => {
    const { map } = await loaded();
    expect(map.addImage.mock.calls).toEqual([['glowsota-star', STAR_IMAGE, { pixelRatio: 2 }]]);
    expect(map.addImage.mock.calls[0][1]).toBe(STAR_IMAGE);
    expect(canvases.map((canvas) => [canvas.tagName, canvas.width, canvas.height])).toEqual([['CANVAS', 24, 24]]);
    expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledWith('2d');
    expect(drawn).toEqual([
      ['beginPath'],
      ['lineTo', 12, 1],
      ['lineTo', 14.94, 7.95],
      ['lineTo', 22.46, 8.6],
      ['lineTo', 16.76, 13.55],
      ['lineTo', 18.47, 20.9],
      ['lineTo', 12, 17],
      ['lineTo', 5.53, 20.9],
      ['lineTo', 7.24, 13.55],
      ['lineTo', 1.54, 8.6],
      ['lineTo', 9.06, 7.95],
      ['closePath'],
      ['fill', GLOW],
      ['getImageData', 0, 0, 24, 24],
    ]);
  });

  it('keeps a star image the map already holds', async () => {
    const { map } = await loaded({}, (m) => {
      m.images['glowsota-star'] = STAR_IMAGE;
    });
    expect(map.hasImage).toHaveBeenCalledWith('glowsota-star');
    expect(map.addImage).not.toHaveBeenCalled();
    expect(drawn).toEqual([]);
  });

  it('adds every layer bottom to top, ringing the selected and hovered pins, and shows the pin groups', async () => {
    const { map, el } = await loaded({ selectedId: 'a', hoveredId: 'b' });
    expect(map.addLayer.mock.calls.map(([layer]) => layer)).toEqual(mapLayers({ selectedId: 'a', hoveredId: 'b', clusters: true }));
    expect(map.layers.map((l) => l.id)).toEqual([
      'heat', 'halo-fill', 'halo-edge', 'street-glow', 'street-core', 'halo-label', 'route-casing', 'route-line',
      'clusters', 'cluster-count', 'pin-glow', 'pin-selected', 'pin-hover', 'pin', 'pin-hit', 'pin-stars', 'route-stop', 'route-stop-n',
    ]);
    expect((map.getLayer('clusters') as unknown as { layout: unknown }).layout).toEqual({ visibility: 'visible' });
    expect(map.setLayoutProperty.mock.calls).toEqual([['clusters', 'visibility', 'visible'], ['cluster-count', 'visibility', 'visible']]);
    expect(el.dataset.clusters).toBe('shown');
  });

  it('shows the pin groups over a heat layer that has no cells yet', async () => {
    const { map, el } = await loaded({ heat: [] });
    expect(map.setLayoutProperty.mock.calls).toEqual([['clusters', 'visibility', 'visible'], ['cluster-count', 'visibility', 'visible']]);
    expect(el.dataset.clusters).toBe('shown');
  });

  it('hides the pin groups under a heat layer with cells', async () => {
    const { map, el } = await loaded({ heat: [CELL] });
    expect(map.setLayoutProperty.mock.calls).toEqual([['clusters', 'visibility', 'none'], ['cluster-count', 'visibility', 'none']]);
    expect(el.dataset.clusters).toBe('hidden');
  });

  it('asks the browser for the person\'s location only when told to locate', async () => {
    const quiet = await loaded();
    expect((quiet.map.controls[2].control as unknown as MockGeolocate).trigger).not.toHaveBeenCalled();
    const asking = await loaded({ locate: true });
    expect((asking.map.controls[2].control as unknown as MockGeolocate).trigger).toHaveBeenCalledTimes(1);
  });

  it('fits a route that came before it was ready, the sheet\'s padding set first', async () => {
    const { map } = await loaded({ route: TOUR, bottomInset: 0 }, (m) => {
      expect(m.fitBounds).not.toHaveBeenCalled();
    });
    expect(map.setPadding.mock.calls).toEqual([[NO_PADDING]]);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const [bounds, options] = map.fitBounds.mock.calls[0];
    expect(bounds).toBeInstanceOf(MockBounds);
    expect(bounds.points).toEqual([[-93.25, 44.85], [-93.3, 44.9], [-93.2, 45]]);
    expect(options).toEqual({ padding: { top: 60, left: 40, right: 78, bottom: 40 }, maxZoom: 16, duration: 250 });
    expect(map.setPadding.mock.invocationCallOrder[0]).toBeLessThan(map.fitBounds.mock.invocationCallOrder[0]);
    expect(window.matchMedia).toHaveBeenCalledWith(PHONE);
  });

  it('fits nothing while there is no route, or a route with no road path', async () => {
    const none = await loaded();
    expect(none.map.setPadding).not.toHaveBeenCalled();
    expect(none.map.fitBounds).not.toHaveBeenCalled();
    const empty = await loaded({ route: NO_ROAD });
    expect(empty.map.setPadding).not.toHaveBeenCalled();
    expect(empty.map.fitBounds).not.toHaveBeenCalled();
  });
});

describe('changes after the web map has loaded', () => {
  it('redraws the pins when they change, and only then', async () => {
    const view = await loaded({ pins: [NEAR] });
    const pins = source(view.map, 'pins');
    expect(pins.setData).not.toHaveBeenCalled();
    const next = [NEAR, FAR];
    await view.show({ pins: next });
    expect(pins.setData.mock.calls).toEqual([[pinsGeoJSON([NEAR, FAR])]]);
    await view.show({ pins: next, selectedId: 'a' });
    expect(pins.setData).toHaveBeenCalledTimes(1);
    await view.show({});
    expect(pins.setData).toHaveBeenCalledTimes(2);
    expect(pins.setData).toHaveBeenLastCalledWith(EMPTY);
  });

  it('redraws the glowing streets and counts them for the page', async () => {
    const view = await loaded();
    expect(view.el.dataset.streets).toBe('0');
    await view.show({ streets: [STREET, { ...STREET, id: 8 }] });
    expect(view.el.dataset.streets).toBe('2');
    expect(source(view.map, 'streets').setData.mock.calls).toEqual([[streetsGeoJSON([STREET, { ...STREET, id: 8 }])]]);
    await view.show({});
    expect(view.el.dataset.streets).toBe('0');
    expect(source(view.map, 'streets').setData).toHaveBeenLastCalledWith(EMPTY);
  });

  it('redraws the halos and counts them for the page', async () => {
    const view = await loaded();
    expect(view.el.dataset.neighborhoods).toBe('0');
    await view.show({ neighborhoods: [HOOD, { ...HOOD, id: 'h2' }] });
    expect(view.el.dataset.neighborhoods).toBe('2');
    expect(source(view.map, 'halos').setData.mock.calls).toEqual([[halosGeoJSON([HOOD, { ...HOOD, id: 'h2' }])]]);
    await view.show({});
    expect(view.el.dataset.neighborhoods).toBe('0');
    expect(source(view.map, 'halos').setData).toHaveBeenLastCalledWith(EMPTY);
  });

  it('redraws the heat layer, which stands in for the pin groups once it has cells', async () => {
    const view = await loaded();
    expect(view.el.dataset.heat).toBe('off');
    view.map.setLayoutProperty.mockClear();

    await view.show({ heat: [] });
    expect(view.el.dataset.heat).toBe('0');
    expect(source(view.map, 'heat').setData.mock.calls).toEqual([[EMPTY]]);
    expect(view.map.setLayoutProperty.mock.calls).toEqual([['clusters', 'visibility', 'visible'], ['cluster-count', 'visibility', 'visible']]);
    expect(view.el.dataset.clusters).toBe('shown');

    view.map.setLayoutProperty.mockClear();
    await view.show({ heat: [CELL, { ...CELL, n: 3 }] });
    expect(view.el.dataset.heat).toBe('2');
    expect(source(view.map, 'heat').setData).toHaveBeenLastCalledWith({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-93.3, 44.9] }, properties: { n: 12 } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-93.3, 44.9] }, properties: { n: 3 } },
      ],
    });
    expect(view.map.setLayoutProperty.mock.calls).toEqual([['clusters', 'visibility', 'none'], ['cluster-count', 'visibility', 'none']]);
    expect(view.el.dataset.clusters).toBe('hidden');

    view.map.setLayoutProperty.mockClear();
    await view.show({ heat: null });
    expect(view.el.dataset.heat).toBe('off');
    expect(source(view.map, 'heat').setData).toHaveBeenLastCalledWith(EMPTY);
    expect(source(view.map, 'heat').setData).toHaveBeenCalledTimes(3);
    expect(view.map.setLayoutProperty.mock.calls).toEqual([['clusters', 'visibility', 'visible'], ['cluster-count', 'visibility', 'visible']]);
    expect(view.el.dataset.clusters).toBe('shown');
  });

  it('redraws and fits each new route, under the search bar on a phone and above the sheet as it stands', async () => {
    media[PHONE] = true;
    media[REDUCED] = true;
    const view = await loaded({ bottomInset: 0 });
    expect(view.el.dataset.routeStops).toBe('0');
    expect(view.el.dataset.routeEnd).toBe('none');

    await view.show({ bottomInset: 148, route: TOUR });
    expect(view.el.dataset.routeStops).toBe('2');
    expect(view.el.dataset.routeEnd).toBe('treat');
    expect(source(view.map, 'route').setData.mock.calls).toEqual([[routeGeoJSON(TOUR).line]]);
    expect(source(view.map, 'route-stops').setData.mock.calls).toEqual([[routeGeoJSON(TOUR).stops]]);
    expect(view.map.setPadding.mock.calls).toEqual([[{ top: 0, left: 0, right: 0, bottom: 148 }]]);
    expect(view.map.fitBounds).toHaveBeenCalledTimes(1);
    expect(view.map.fitBounds.mock.calls[0][0].points).toEqual(TOUR.line.coordinates);
    expect(view.map.fitBounds.mock.calls[0][1]).toEqual({ padding: { top: 136, left: 40, right: 78, bottom: 40 }, maxZoom: 16, duration: 0 });
    // The fit already moved the padding, so no second move stops it.
    expect(view.map.easeTo).not.toHaveBeenCalled();

    const plain = { line: TOUR.line, stops: [TOUR.stops[0]] };
    await view.show({ bottomInset: 148, route: plain });
    expect(view.el.dataset.routeStops).toBe('1');
    expect(view.el.dataset.routeEnd).toBe('none');
    expect(view.map.fitBounds).toHaveBeenCalledTimes(2);

    await view.show({ bottomInset: 148, route: plain, selectedId: 'a' });
    expect(view.map.fitBounds).toHaveBeenCalledTimes(2);

    await view.show({ bottomInset: 148, route: null });
    expect(view.el.dataset.routeStops).toBe('0');
    expect(view.el.dataset.routeEnd).toBe('none');
    expect(source(view.map, 'route').setData).toHaveBeenLastCalledWith(EMPTY);
    expect(source(view.map, 'route-stops').setData).toHaveBeenLastCalledWith(EMPTY);
    expect(view.map.fitBounds).toHaveBeenCalledTimes(2);
  });

  it('moves the selected ring to the newly selected pin', async () => {
    const view = await loaded({ selectedId: 'a' });
    expect(view.map.setFilter).not.toHaveBeenCalled();
    await view.show({ selectedId: 'b' });
    expect(view.map.setFilter.mock.calls).toEqual([['pin-selected', ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], 'b']]]]);
    await view.show({ selectedId: 'b', bottomInset: 0 });
    expect(view.map.setFilter).toHaveBeenCalledTimes(1);
    await view.show({});
    expect(view.map.setFilter).toHaveBeenLastCalledWith('pin-selected', ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], '']]);
  });

  it('rings the pin hovered in a list and names it for the page', async () => {
    const view = await loaded();
    expect(view.el.dataset.hovered).toBe('');
    await view.show({ hoveredId: 'b' });
    expect(view.el.dataset.hovered).toBe('b');
    expect(view.map.setFilter.mock.calls).toEqual([['pin-hover', ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], 'b']]]]);
    await view.show({ hoveredId: 'b', floatingTop: true });
    expect(view.map.setFilter).toHaveBeenCalledTimes(1);
    await view.show({ hoveredId: null });
    expect(view.el.dataset.hovered).toBe('');
    expect(view.map.setFilter).toHaveBeenLastCalledWith('pin-hover', ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], '']]);
  });

  it('survives a style that has lost its sources', async () => {
    const view = await loaded();
    view.map.sources.clear();
    await view.show({ pins: [NEAR], streets: [STREET], neighborhoods: [HOOD], heat: [CELL], route: TOUR });
    expect(view.map.getSource.mock.calls.map(([id]) => id).sort()).toEqual(['halos', 'heat', 'pins', 'route', 'route-stops', 'streets']);
    expect(view.el.dataset.streets).toBe('1');
    expect(view.container.children).toHaveLength(1);
  });
});

describe('before the web map has loaded', () => {
  it('notes the data for the page but leaves the unfinished map alone', async () => {
    const view = await open({ selectedId: 'a', hoveredId: 'b' });
    await view.show({ pins: [NEAR], streets: [STREET], neighborhoods: [HOOD], heat: [CELL], route: TOUR, selectedId: 'b', hoveredId: 'a' });
    expect(view.el.dataset).toEqual(expect.objectContaining({ streets: '1', neighborhoods: '1', heat: '1', routeStops: '2', routeEnd: 'treat', hovered: 'a' }));
    expect(view.map.getSource).not.toHaveBeenCalled();
    expect(view.map.setFilter).not.toHaveBeenCalled();
    expect(view.map.setLayoutProperty).not.toHaveBeenCalled();
    expect(view.map.setPadding).not.toHaveBeenCalled();
    expect(view.map.fitBounds).not.toHaveBeenCalled();
    expect(view.el.dataset.clusters).toBeUndefined();
  });

  it('starts over as unfinished when the screen is hidden and shown again', async () => {
    const screen = (mode: 'visible' | 'hidden', props: MapProps) => (
      <Activity mode={mode}>
        <WebMap {...props} />
      </Activity>
    );
    const view = await render(screen('visible', { selectedId: 'a' }));
    const [first] = MockMap.made;
    await fire(first, 'load');
    await view.rerender(screen('hidden', { selectedId: 'a' }));
    expect(first.remove).toHaveBeenCalledTimes(1);
    await view.rerender(screen('visible', { selectedId: 'b' }));
    expect(MockMap.made).toHaveLength(2);
    expect(MockMap.made[1].setFilter).not.toHaveBeenCalled();
    expect(MockMap.made[1].getSource).not.toHaveBeenCalled();
  });
});

describe('the sheet over the web map', () => {
  it('moves the map\'s padding to the sheet\'s height, and not when it is already there', async () => {
    const view = await open();
    expect(view.map.easeTo).not.toHaveBeenCalled();
    await view.show({ bottomInset: 148 });
    expect(view.map.easeTo.mock.calls).toEqual([[{ padding: { top: 0, left: 0, right: 0, bottom: 148 }, duration: 250 }]]);
    await view.show({ bottomInset: 148, selectedId: 'a' });
    expect(view.map.easeTo).toHaveBeenCalledTimes(1);
    view.map.padding = { top: 0, left: 0, right: 0, bottom: 300 };
    await view.show({ bottomInset: 300 });
    expect(view.map.easeTo).toHaveBeenCalledTimes(1);
  });

  it('opens above a sheet that is already up, at once for a person who asked for less motion', async () => {
    media[REDUCED] = true;
    const view = await open({ bottomInset: 300 });
    expect(view.map.easeTo.mock.calls).toEqual([[{ padding: { top: 0, left: 0, right: 0, bottom: 300 }, duration: 0 }]]);
  });
});

describe('focusing the web map', () => {
  it('eases to each new focus above the sheet, keeping the zoom when none is given', async () => {
    const view = await open({ focus: null });
    expect(view.map.easeTo).not.toHaveBeenCalled();
    await view.show({ focus: { lng: -93.3, lat: 44.9, zoom: 16 } });
    expect(view.map.easeTo.mock.calls).toEqual([[{ center: [-93.3, 44.9], zoom: 16, padding: NO_PADDING, duration: 250 }]]);
    await view.show({ focus: { lng: -93.2, lat: 45 } });
    expect(view.map.easeTo).toHaveBeenCalledTimes(2);
    expect(view.map.easeTo).toHaveBeenLastCalledWith({ center: [-93.2, 45], zoom: 11.5, padding: NO_PADDING, duration: 250 });
  });

  it('keeps the focus above the sheet, at once for a person who asked for less motion', async () => {
    media[REDUCED] = true;
    const view = await open({ bottomInset: 148 });
    view.map.easeTo.mockClear();
    view.map.padding = { top: 0, left: 0, right: 0, bottom: 148 };
    const focus = { lng: -93.3, lat: 44.9, zoom: 16 };
    await view.show({ bottomInset: 148, focus });
    expect(view.map.easeTo.mock.calls).toEqual([[{ center: [-93.3, 44.9], zoom: 16, padding: { top: 0, left: 0, right: 0, bottom: 148 }, duration: 0 }]]);
    await view.show({ bottomInset: 148, focus, selectedId: 'a' });
    expect(view.map.easeTo).toHaveBeenCalledTimes(1);
  });
});

describe('a dropped pin on the web map', () => {
  const HOUSE = { lng: -93.2, lat: 44.95 };

  it('is a gold marker that can be dragged, named for screen readers', async () => {
    const view = await open({ picked: null });
    expect(MockMarker.made).toHaveLength(0);
    await view.show({ picked: HOUSE });
    expect(MockMarker.made).toHaveLength(1);
    const [marker] = MockMarker.made;
    expect(marker.options).toEqual({ color: GLOW, draggable: true });
    expect(marker.at).toEqual([-93.2, 44.95]);
    expect(marker.map).toBe(view.map);
    expect(marker.element.parentElement).toBe(view.el);
    expect(Object.fromEntries([...marker.element.attributes].map((a) => [a.name, a.value]))).toEqual({ 'aria-label': 'The pin. Drag it onto the house' });
  });

  it('moves the same marker to each new spot and takes it away when the pin is cleared', async () => {
    const view = await open({ picked: HOUSE });
    await view.show({ picked: { lng: -93.25, lat: 44.9 } });
    expect(MockMarker.made).toHaveLength(1);
    expect(MockMarker.made[0].at).toEqual([-93.25, 44.9]);
    await view.show({ picked: null });
    expect(MockMarker.made[0].map).toBeNull();
    expect(MockMarker.made[0].element.parentElement).toBeNull();
    await view.show({ picked: HOUSE });
    expect(MockMarker.made).toHaveLength(2);
    expect(MockMarker.made[1].map).toBe(view.map);
    expect(MockMarker.made[1].at).toEqual([-93.2, 44.95]);
  });

  it('reports where a drag ends to the newest listener, and drags without one', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const view = await open({ picked: HOUSE, onPick: first });
    await view.show({ picked: HOUSE, onPick: second });
    const [marker] = MockMarker.made;
    marker.at = [-93.31, 44.91];
    marker.handlers.dragend();
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls).toEqual([[-93.31, 44.91]]);
    await view.show({ picked: HOUSE });
    expect(() => marker.handlers.dragend()).not.toThrow();
    expect(second).toHaveBeenCalledTimes(1);
  });

  const drop = async (zoom: number, picked = HOUSE) => {
    const view = await open();
    view.map.view = { ...view.map.view, zoom };
    await view.show({ picked });
    return view.map;
  };

  it('leaves the map alone when the pin is in view at zoom 15 or closer', async () => {
    expect((await drop(15)).easeTo).not.toHaveBeenCalled();
  });

  it('zooms in to 16 on a pin in view when the map is too far out to place it on a house', async () => {
    expect((await drop(14.9)).easeTo.mock.calls).toEqual([[{ center: [-93.2, 44.95], zoom: 16, duration: 250 }]]);
  });

  it('brings the map to a pin out of view, keeping a closer zoom, at once for a person who asked for less motion', async () => {
    media[REDUCED] = true;
    expect((await drop(17, { lng: -92.9, lat: 44.95 })).easeTo.mock.calls).toEqual([[{ center: [-92.9, 44.95], zoom: 17, duration: 0 }]]);
  });
});

describe('a searched place on the web map', () => {
  it('is a pale marker the page can find, replaced by each new place and gone with none', async () => {
    const view = await open({ marker: null });
    expect(MockMarker.made).toHaveLength(0);
    await view.show({ marker: { lng: -93.1, lat: 44.8 } });
    expect(MockMarker.made).toHaveLength(1);
    const [first] = MockMarker.made;
    expect(first.options).toEqual({ color: TEXT });
    expect(first.at).toEqual([-93.1, 44.8]);
    expect(first.map).toBe(view.map);
    expect(first.element.dataset.testid).toBe('search-marker');
    expect(view.map.easeTo).not.toHaveBeenCalled();

    await view.show({ marker: { lng: -93.15, lat: 44.85 } });
    expect(MockMarker.made).toHaveLength(2);
    expect(first.map).toBeNull();
    expect(MockMarker.made[1].at).toEqual([-93.15, 44.85]);
    expect(view.el.querySelectorAll('[data-testid="search-marker"]')).toHaveLength(1);

    await view.show({ marker: null });
    expect(MockMarker.made).toHaveLength(2);
    expect(view.el.querySelectorAll('[data-testid="search-marker"]')).toHaveLength(0);
  });
});

describe('a click on the web map', () => {
  const at = (features?: unknown[]) => ({ point: FINGER, lngLat: { lng: -93.29, lat: 44.9 }, features });

  it('drops the pin there in pick mode, for the newest listener', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const view = await open({ onPick: first });
    await view.show({ onPick: second });
    await fire(view.map, 'click', undefined, { lngLat: { lng: -93.31, lat: 44.91 } });
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls).toEqual([[-93.31, 44.91]]);
  });

  it('does nothing on empty map outside pick mode', async () => {
    const view = await open();
    await fire(view.map, 'click', undefined, { lngLat: { lng: -93.31, lat: 44.91 } });
    expect(view.map.easeTo).not.toHaveBeenCalled();
  });

  it('opens a group to the zoom that splits it', async () => {
    const { map } = await loaded();
    source(map, 'pins').getClusterExpansionZoom.mockResolvedValue(12.5);
    await fire(map, 'click', 'clusters', at([GROUP]));
    expect(source(map, 'pins').getClusterExpansionZoom.mock.calls).toEqual([[42]]);
    expect(map.easeTo.mock.calls).toEqual([[{ center: [-93.25, 44.95], zoom: 12.5, duration: 250 }]]);
  });

  it.each([
    ['no', undefined],
    ['an empty list of', []],
  ])('ignores a group click that carries %s features', async (_, features) => {
    const { map } = await loaded();
    await fire(map, 'click', 'clusters', at(features));
    expect(source(map, 'pins').getClusterExpansionZoom).not.toHaveBeenCalled();
    expect(map.easeTo).not.toHaveBeenCalled();
  });

  it('opens a halo to its streets and pins, at once for a person who asked for less motion', async () => {
    media[REDUCED] = true;
    const { map } = await loaded();
    map.rendered = { 'halo-fill': [{ properties: { id: 'h1' } }] };
    await fire(map, 'click', 'halo-fill', at());
    expect(map.queryRenderedFeatures.mock.calls).toEqual([[FINGER, { layers: ['clusters', 'pin-hit'] }]]);
    expect(map.easeTo.mock.calls).toEqual([[{ center: { lng: -93.29, lat: 44.9 }, zoom: 14, duration: 0 }]]);
  });

  it.each(['clusters', 'pin-hit'])('leaves a halo closed when the same click lands on something in the %s layer', async (layer) => {
    const { map } = await loaded();
    map.rendered = { [layer]: [hit(NEAR)] };
    await fire(map, 'click', 'halo-fill', at());
    expect(map.easeTo).not.toHaveBeenCalled();
  });

  it('opens the pin whose center is nearest the pointer, the first of two just as near', async () => {
    const onPinPress = jest.fn();
    const { map } = await loaded({ onPinPress, pins: [FAR, TIED, NEAR] });
    map.rendered = { 'pin-hit': [hit(FAR), hit(NEAR), hit(TIED)], 'halo-fill': [{ properties: { id: 'h1' } }] };
    await fire(map, 'click', 'pin-hit', at([hit(FAR), hit(NEAR), hit(TIED)]));
    expect(map.queryRenderedFeatures.mock.calls).toEqual([[FINGER, { layers: ['clusters'] }]]);
    expect(onPinPress.mock.calls).toEqual([[NEAR]]);
  });

  it('opens the nearest pin of the newest pins, for the newest listener', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const view = await loaded({ onPinPress: first, pins: [FAR] });
    await view.show({ onPinPress: second, pins: [FAR, NEAR] });
    await fire(view.map, 'click', 'pin-hit', at([hit(NEAR), hit(FAR)]));
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls).toEqual([[NEAR]]);
  });

  it('lets a group under the same click win, so one click never both zooms and opens a display', async () => {
    const onPinPress = jest.fn();
    const { map } = await loaded({ onPinPress, pins: [NEAR] });
    map.rendered = { clusters: [GROUP] };
    await fire(map, 'click', 'pin-hit', at([hit(NEAR)]));
    expect(onPinPress).not.toHaveBeenCalled();
  });

  it.each([
    ['no features', undefined],
    ['an empty list of features', []],
    ['a feature without properties', [BARE]],
    ['a pin the map no longer holds', [hit(TIED)]],
  ])('opens nothing on a pin click that carries %s', async (_, features) => {
    const onPinPress = jest.fn();
    const { map } = await loaded({ onPinPress, pins: [NEAR] });
    await fire(map, 'click', 'pin-hit', at(features));
    expect(onPinPress).not.toHaveBeenCalled();
  });

  it('takes a pin click with no pins and no listener', async () => {
    const view = await loaded({ pins: [NEAR] });
    await fire(view.map, 'click', 'pin-hit', at([hit(NEAR)]));
    await view.show({ onPinPress: jest.fn() });
    await fire(view.map, 'click', 'pin-hit', at([hit(NEAR)]));
    expect(view.map.queryRenderedFeatures).toHaveBeenCalledTimes(2);
  });
});

describe('the mouse over the web map', () => {
  const at = (features?: unknown[]) => ({ point: FINGER, features });

  it.each(['clusters', 'pin-hit', 'halo-fill'])('turns into a hand over the %s layer and back on leaving it', async (layer) => {
    const { map } = await loaded();
    await fire(map, 'mouseenter', layer);
    expect(map.canvas.style.cursor).toBe('pointer');
    await fire(map, 'mouseleave', layer);
    expect(map.canvas.style.cursor).toBe('');
  });

  it('keeps its arrow over the other layers', async () => {
    const { map } = await loaded();
    expect(map.listeners.filter((l) => l.type === 'mouseenter').map((l) => l.layer)).toEqual(['clusters', 'pin-hit', 'halo-fill']);
    expect(map.listeners.filter((l) => l.type === 'mouseleave').map((l) => l.layer)).toEqual(['clusters', 'pin-hit', 'halo-fill', 'pin-hit']);
  });

  it('reports the nearest pin under it, and null when it leaves', async () => {
    const onPinHover = jest.fn();
    const { map } = await loaded({ onPinHover });
    map.rendered = { 'pin-hit': [hit(FAR), hit(NEAR), hit(TIED)] };
    await fire(map, 'mousemove', 'pin-hit', at([hit(FAR), hit(NEAR), hit(TIED)]));
    expect(map.queryRenderedFeatures.mock.calls).toEqual([[FINGER, { layers: ['clusters'] }]]);
    expect(onPinHover.mock.calls).toEqual([['a']]);
    await fire(map, 'mouseleave', 'pin-hit');
    expect(onPinHover.mock.calls).toEqual([['a'], [null]]);
  });

  it.each([
    ['no features', undefined],
    ['an empty list of features', []],
    ['a feature without properties', [BARE]],
  ])('reports no pin for a move that carries %s', async (_, features) => {
    const onPinHover = jest.fn();
    const { map } = await loaded({ onPinHover });
    await fire(map, 'mousemove', 'pin-hit', at(features));
    expect(onPinHover.mock.calls).toEqual([[null]]);
  });

  it('reports no pin while it is over a group', async () => {
    const onPinHover = jest.fn();
    const { map } = await loaded({ onPinHover });
    map.rendered = { clusters: [GROUP] };
    await fire(map, 'mousemove', 'pin-hit', at([hit(NEAR)]));
    expect(onPinHover.mock.calls).toEqual([[null]]);
  });

  it('reports to the newest listener, and moves without one', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const view = await loaded({ onPinHover: first });
    await view.show({ onPinHover: second });
    await fire(view.map, 'mousemove', 'pin-hit', at([hit(NEAR)]));
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls).toEqual([['a']]);
    await view.show({});
    await fire(view.map, 'mousemove', 'pin-hit', at([hit(NEAR)]));
    await fire(view.map, 'mouseleave', 'pin-hit');
    expect(second).toHaveBeenCalledTimes(1);
    expect(view.map.canvas.style.cursor).toBe('');
  });
});
