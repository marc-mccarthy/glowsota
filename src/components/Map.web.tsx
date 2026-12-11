import 'maplibre-gl/dist/maplibre-gl.css';

import type { FeatureCollection, Point } from 'geojson';
import type { IControl } from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef } from 'react';

import type { MapProps } from './Map.types';
import { HEAT_MAX_ZOOM, heatGeoJSON } from '@/lib/heat';
import { MAP_STYLE_URL, routeFitPadding } from '@/lib/mapView';
import { HALO_ZOOM, halosGeoJSON, STREET_MIN_ZOOM, streetsGeoJSON } from '@/lib/streets';
import { c, shadow } from '@/lib/theme';
import { METRO } from '@/lib/types';

// MapLibre 6 loads its worker from a separate file; Metro cannot locate it on its own,
// so scripts/copy-map-worker.js copies it into public/ and it is served from the site root.
maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');

const STAR = 'glowsota-star';

function toGeoJSON(pins: NonNullable<MapProps['pins']>): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: pins.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { id: p.id, slug: p.slug, title: p.title, lit: p.lit_state, confirmed: p.confirmed, stars: p.like_count },
    })),
  };
}

/** A small gold star drawn at twice its size for sharp screens; map fonts may not hold the ★ character. */
function starImage() {
  const size = 24;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 5 : 11;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    ctx.lineTo(12 + r * Math.cos(a), 12 + r * Math.sin(a));
  }
  ctx.closePath();
  ctx.fillStyle = c.glow;
  ctx.fill();
  return ctx.getImageData(0, 0, size, size);
}

/** Map moves stay under 250 ms and jump when the person asked for reduced motion. */
function motion() {
  return { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 250 };
}

// Below 768 px the search bar and filter chips float over the top of the map, so the controls start under them.
// MapLibre draws white buttons with dark icons; on the night card the stock icons are inverted, its blue and red location states kept.
const CONTROL_CSS =
  '.maplibregl-ctrl-group button{width:44px;height:44px}' +
  `.maplibregl-ctrl-group:not(:empty){background:${c.card};border:1px solid ${c.line};border-radius:10px;overflow:hidden;box-shadow:${shadow.low}}` +
  `.maplibregl-ctrl-group button+button{border-top:1px solid ${c.line}}` +
  '.maplibregl-ctrl-group button:not(:disabled):hover{background-color:rgba(255,255,255,0.08)}' +
  `.maplibregl-ctrl-group button:focus:focus-visible{box-shadow:inset 0 0 0 2px ${c.text}}` +
  '@media (forced-colors:none){.maplibregl-ctrl-zoom-in .maplibregl-ctrl-icon,.maplibregl-ctrl-zoom-out .maplibregl-ctrl-icon,' +
  '.maplibregl-ctrl-geolocate:not(:disabled):not([class*="-active"]):not([class*="-background"]) .maplibregl-ctrl-icon{filter:invert(1)}}' +
  '@media (max-width:767px){.maplibregl-ctrl-top-left,.maplibregl-ctrl-top-right{top:116px}}';

function addControlCss() {
  if (document.getElementById('glowsota-map-css')) return;
  const style = document.createElement('style');
  style.id = 'glowsota-map-css';
  style.textContent = CONTROL_CSS;
  document.head.appendChild(style);
}

/** Of the pins whose tap circles overlap under a finger, the one whose center is closest. */
function nearestFeature(map: maplibregl.Map, point: maplibregl.Point, features: maplibregl.MapGeoJSONFeature[]) {
  const away = (f: maplibregl.MapGeoJSONFeature) => map.project((f.geometry as Point).coordinates as [number, number]).dist(point);
  return features.reduce<maplibregl.MapGeoJSONFeature | undefined>((best, f) => (!best || away(f) < away(best) ? f : best), undefined);
}

function selectedFilter(id: string | null | undefined): maplibregl.FilterSpecification {
  return ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], id ?? '']];
}

/** Hot streets glow under the pins, wider and brighter with more lit displays; light neighborhoods are soft labeled halos. */
function addStreetLayers(map: maplibregl.Map, streets: MapProps['streets'], neighborhoods: MapProps['neighborhoods']) {
  map.addSource('halos', { type: 'geojson', data: halosGeoJSON(neighborhoods ?? []) });
  map.addSource('streets', { type: 'geojson', data: streetsGeoJSON(streets ?? []) });
  const halo = { minzoom: HALO_ZOOM.min, maxzoom: HALO_ZOOM.max };
  map.addLayer({ id: 'halo-fill', type: 'fill', source: 'halos', ...halo, paint: { 'fill-color': c.glow, 'fill-opacity': 0.05 } });
  map.addLayer({ id: 'halo-edge', type: 'line', source: 'halos', ...halo, paint: { 'line-color': c.glow, 'line-width': 12, 'line-blur': 12, 'line-opacity': 0.35 } });
  const width = (low: number, high: number): maplibregl.ExpressionSpecification => ['interpolate', ['linear'], ['get', 'glow'], 3, low, 20, high];
  // Width and blur grow with the glow score; a street with lights on tonight is also brighter than one with none.
  map.addLayer({
    id: 'street-glow', type: 'line', source: 'streets', minzoom: STREET_MIN_ZOOM,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': c.glow, 'line-width': width(8, 22), 'line-blur': width(4, 14),
      'line-opacity': ['interpolate', ['linear'], ['get', 'lit'], 0, 0.2, 3, 0.6],
    },
  });
  map.addLayer({
    id: 'street-core', type: 'line', source: 'streets', minzoom: STREET_MIN_ZOOM,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': c.glow, 'line-width': width(2, 5), 'line-opacity': 0.85 },
  });
  map.addLayer({
    id: 'halo-label', type: 'symbol', source: 'halos', ...halo,
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-max-width': 12 },
    paint: { 'text-color': c.glow, 'text-halo-color': c.bg, 'text-halo-width': 1.5 },
  });
}

const CLUSTER_LAYERS = ['clusters', 'cluster-count'];

/** A warm glow where displays crowd together; it fades out as the map nears street level and single pins. */
function addHeatLayer(map: maplibregl.Map, heat: MapProps['heat']) {
  map.addSource('heat', { type: 'geojson', data: heatGeoJSON(heat ?? null) });
  map.addLayer({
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
  });
}

/** The heat map button, in the same group style as the zoom and location buttons. */
class HeatControl implements IControl {
  private box = document.createElement('div');
  readonly button = document.createElement('button');
  constructor(onPress: () => void) {
    this.box.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.button.type = 'button';
    this.button.title = 'Heat map: where the displays are';
    this.button.setAttribute('aria-label', 'Heat map');
    this.button.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="margin:auto;display:block">' +
      '<circle cx="12" cy="12" r="9" fill="currentColor" opacity="0.25"/><circle cx="12" cy="12" r="5.5" fill="currentColor" opacity="0.5"/>' +
      '<circle cx="12" cy="12" r="2.5" fill="currentColor"/></svg>';
    this.button.addEventListener('click', onPress);
    this.box.appendChild(this.button);
  }
  onAdd() {
    return this.box;
  }
  onRemove() {
    this.box.remove();
  }
  show(on: boolean) {
    this.button.setAttribute('aria-pressed', String(on));
    // On: dark icon on the warm glow, as the pressed filter chips are.
    this.button.style.color = on ? c.onGlow : c.text;
    this.button.style.backgroundColor = on ? c.glow : '';
  }
}

const dot = (color: string, extra = '') =>
  `<span aria-hidden="true" style="flex:none;width:14px;height:14px;border-radius:7px;border:1.5px solid #fff;background:${color};${extra}"></span>`;
const KEY_ROWS: [string, string][] = [
  [dot(c.lit, `box-shadow:0 0 8px 3px ${c.glow}`), 'Lit tonight'],
  [dot(c.unsure), 'Not checked tonight'],
  [dot(c.dark), 'Dark tonight'],
  [dot(c.unsure, 'opacity:0.55'), 'Faded: not seen this season'],
  [dot(c.glow, 'border:none;width:18px;height:18px;border-radius:9px'), 'Group with lights on tonight'],
  [dot(c.dark, 'border:none;width:18px;height:18px;border-radius:9px'), 'Group with none lit yet'],
  [`<span aria-hidden="true" style="flex:none;width:18px;height:5px;border-radius:3px;background:${c.glow};box-shadow:0 0 6px 2px ${c.glow}"></span>`, 'Glowing street'],
];

/** "Map key": what the pin colors, groups and glowing lines mean, opened beside its button. */
class KeyControl implements IControl {
  private box = document.createElement('div');
  readonly button = document.createElement('button');
  private panel = document.createElement('div');
  constructor() {
    this.box.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.box.style.position = 'relative';
    this.box.style.overflow = 'visible';
    this.button.type = 'button';
    this.button.title = 'Map key: what the colors mean';
    this.button.setAttribute('aria-label', 'Map key');
    this.button.setAttribute('aria-controls', 'glowsota-map-key');
    this.button.style.color = c.text;
    this.button.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="margin:auto;display:block" fill="currentColor">' +
      '<circle cx="6" cy="7" r="2.5"/><rect x="11" y="6" width="9" height="2" rx="1"/><circle cx="6" cy="12" r="2.5" opacity="0.6"/>' +
      '<rect x="11" y="11" width="9" height="2" rx="1"/><circle cx="6" cy="17" r="2.5" opacity="0.35"/><rect x="11" y="16" width="9" height="2" rx="1"/></svg>';
    this.panel.id = 'glowsota-map-key';
    this.panel.setAttribute('role', 'group');
    this.panel.setAttribute('aria-label', 'Map key');
    this.panel.style.cssText =
      `position:absolute;top:0;right:52px;width:220px;padding:10px 12px;background:${c.card};border:1px solid ${c.line};` +
      `border-radius:10px;box-shadow:${shadow.low};color:${c.text};font:14px/1.3 system-ui,sans-serif`;
    this.panel.innerHTML = KEY_ROWS.map(
      ([mark, label]) => `<div style="display:flex;align-items:center;gap:10px;min-height:28px">${mark}<span>${label}</span></div>`,
    ).join('');
    this.button.addEventListener('click', () => this.show(this.button.getAttribute('aria-expanded') !== 'true'));
    // Escape anywhere closes it, as Safari does not focus a clicked button; a tap anywhere else does too.
    document.addEventListener('keydown', this.onKey);
    document.addEventListener('pointerdown', this.onPointer);
    this.box.append(this.button, this.panel);
    this.show(false);
  }
  onAdd() {
    return this.box;
  }
  onRemove() {
    document.removeEventListener('keydown', this.onKey);
    document.removeEventListener('pointerdown', this.onPointer);
    this.box.remove();
  }
  private onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || this.panel.hidden) return;
    this.show(false);
    this.button.focus();
  };
  private onPointer = (e: PointerEvent) => {
    if (!this.panel.hidden && !this.box.contains(e.target as Node)) this.show(false);
  };
  show(open: boolean) {
    this.panel.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
  }
}

/** Once the heat layer has cells, it stands in for the pin clusters; single pins still show close up. */
function showClusters(map: maplibregl.Map, on: boolean) {
  for (const id of CLUSTER_LAYERS) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  map.getContainer().dataset.clusters = on ? 'shown' : 'hidden';
}

function routeGeoJSON(route: MapProps['route']): { line: FeatureCollection; stops: FeatureCollection } {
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

/** The route runs over the glowing streets and under the pins; its numbered stops, and a ring for a treat it ends at, sit on top of everything. */
function addRouteLine(map: maplibregl.Map, route: MapProps['route']) {
  const data = routeGeoJSON(route);
  map.addSource('route', { type: 'geojson', data: data.line });
  map.addSource('route-stops', { type: 'geojson', data: data.stops });
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.bg, 'line-width': 8 } });
  map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.route, 'line-width': 4 } });
}

function addRouteStops(map: maplibregl.Map) {
  map.addLayer({
    id: 'route-stop', type: 'circle', source: 'route-stops',
    paint: {
      'circle-radius': ['case', ['get', 'end'], 9, 12],
      'circle-color': ['case', ['get', 'end'], c.bg, c.route],
      'circle-stroke-color': ['case', ['get', 'end'], c.route, c.bg],
      'circle-stroke-width': ['case', ['get', 'end'], 4, 2],
    },
  });
  map.addLayer({
    id: 'route-stop-n', type: 'symbol', source: 'route-stops',
    layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true, 'icon-allow-overlap': true },
    paint: { 'text-color': c.bg },
  });
}

function fitRoute(map: maplibregl.Map, route: MapProps['route'], bottomInset: number) {
  if (!route?.line.coordinates.length) return;
  const bounds = new maplibregl.LngLatBounds();
  for (const xy of route.line.coordinates) bounds.extend(xy as [number, number]);
  // A fit stops a running padding move, so the sheet's padding is set first or the route can end under the sheet.
  map.setPadding({ top: 0, left: 0, right: 0, bottom: bottomInset });
  map.fitBounds(bounds, { padding: routeFitPadding(window.matchMedia('(max-width:767px)').matches), maxZoom: 16, ...motion() });
}

/** The route's on-screen box as "left,top,right,bottom", read by the end-to-end tests; '' with no route. */
function routeBox(map: maplibregl.Map, route: MapProps['route']) {
  if (!route?.line.coordinates.length) return '';
  const pts = route.line.coordinates.map((xy) => map.project(xy as [number, number]));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round).join(',');
}

export default function Map({ pins, route, streets, neighborhoods, heat, onToggleHeat, onPinPress, onPick, picked, marker, center, zoom, locate, onMoveEnd, focus, selectedId, hoveredId, onPinHover, bottomInset = 0 }: MapProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const searchRef = useRef<maplibregl.Marker | null>(null);
  const heatRef = useRef<HeatControl | null>(null);
  const ready = useRef(false);
  const latest = useRef({ pins, streets, neighborhoods, heat, route, onPinPress, onPick, onMoveEnd, onToggleHeat, selectedId, hoveredId, onPinHover, bottomInset });
  useEffect(() => {
    latest.current = { pins, streets, neighborhoods, heat, route, onPinPress, onPick, onMoveEnd, onToggleHeat, selectedId, hoveredId, onPinHover, bottomInset };
  });

  useEffect(() => {
    if (!el.current) return;
    addControlCss();
    const map = new maplibregl.Map({
      container: el.current,
      style: MAP_STYLE_URL,
      center: center ?? METRO.center,
      zoom: zoom ?? 9.5,
      attributionControl: false,
      // A map inside a scrolling form lets one finger scroll the page; two fingers move the map.
      cooperativeGestures: !!onPick,
    });
    mapRef.current = map;
    // Top of the map, so the phone's bottom sheet never covers the controls or the required map credits.
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const geolocate = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      fitBoundsOptions: { maxZoom: 13, ...motion() },
      trackUserLocation: true,
    });
    map.addControl(geolocate, 'top-right');
    if (onToggleHeat) {
      heatRef.current = new HeatControl(() => latest.current.onToggleHeat?.());
      heatRef.current.show(!!heat);
      map.addControl(heatRef.current, 'top-right');
      map.addControl(new KeyControl(), 'top-right');
    }

    const reportMove = () => {
      const b = map.getBounds();
      const c0 = map.getCenter();
      latest.current.onMoveEnd?.(
        { lng: c0.lng, lat: c0.lat, zoom: map.getZoom() },
        { minLng: b.getWest(), minLat: b.getSouth(), maxLng: b.getEast(), maxLat: b.getNorth() },
      );
      el.current!.dataset.routeBox = routeBox(map, latest.current.route);
    };
    map.on('moveend', reportMove);
    // Read by the end-to-end tests: how many drawn groups hold a lit display, of all drawn groups.
    map.on('idle', () => {
      if (!map.getLayer('clusters')) return;
      const groups = map.queryRenderedFeatures({ layers: ['clusters'] });
      el.current!.dataset.clusterLit = `${groups.filter((f) => f.properties.lit > 0).length}/${groups.length}`;
    });

    map.on('load', () => {
      reportMove();
      if (locate) geolocate.trigger();
      addHeatLayer(map, latest.current.heat);
      addStreetLayers(map, latest.current.streets, latest.current.neighborhoods);
      addRouteLine(map, latest.current.route);
      map.addSource('pins', {
        type: 'geojson',
        data: toGeoJSON(latest.current.pins ?? []),
        cluster: true,
        clusterRadius: 44,
        clusterMaxZoom: 13,
        clusterProperties: { lit: ['+', ['case', ['==', ['get', 'lit'], 'lit'], 1, 0]] },
      });
      map.addLayer({
        id: 'clusters', type: 'circle', source: 'pins', filter: ['has', 'point_count'],
        paint: {
          // Gold when any display inside is lit tonight, so a quiet area does not look as bright as a busy one.
          'circle-color': ['case', ['>', ['get', 'lit'], 0], c.glow, c.dark], 'circle-opacity': 0.85, 'circle-blur': 0.25,
          'circle-radius': ['step', ['get', 'point_count'], 16, 10, 22, 50, 30],
        },
      });
      map.addLayer({
        id: 'cluster-count', type: 'symbol', source: 'pins', filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 13, 'text-font': ['Noto Sans Bold'] },
        paint: { 'text-color': ['case', ['>', ['get', 'lit'], 0], c.onGlow, c.text] },
      });
      map.addLayer({
        id: 'pin-glow', type: 'circle', source: 'pins', filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'lit'], 'lit']],
        paint: { 'circle-color': c.glow, 'circle-radius': 22, 'circle-blur': 1, 'circle-opacity': 0.7 },
      });
      map.addLayer({
        id: 'pin', type: 'circle', source: 'pins', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': 8,
          'circle-color': ['match', ['get', 'lit'], 'lit', c.lit, 'dark', c.dark, c.unsure],
          'circle-opacity': ['case', ['get', 'confirmed'], 1, 0.55],
          'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5,
        },
      });
      map.addLayer(
        {
          id: 'pin-selected', type: 'circle', source: 'pins', filter: selectedFilter(latest.current.selectedId),
          paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': c.glow, 'circle-stroke-width': 3 },
        },
        'pin',
      );
      map.addLayer(
        {
          id: 'pin-hover', type: 'circle', source: 'pins', filter: selectedFilter(latest.current.hoveredId),
          paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': c.text, 'circle-stroke-width': 2 },
        },
        'pin',
      );
      // An invisible 44 px circle around each pin, so a finger that lands beside the small dot still opens it.
      map.addLayer({
        id: 'pin-hit', type: 'circle', source: 'pins', filter: ['!', ['has', 'point_count']],
        paint: { 'circle-radius': 22, 'circle-opacity': 0 },
      });
      // Star counts under pins once the map is close enough for them to fit.
      // Our own name: the map style's sprite may already hold a "star" of its own.
      if (!map.hasImage(STAR)) map.addImage(STAR, starImage(), { pixelRatio: 2 });
      map.addLayer({
        id: 'pin-stars', type: 'symbol', source: 'pins', minzoom: 14,
        filter: ['all', ['!', ['has', 'point_count']], ['>', ['get', 'stars'], 0]],
        layout: {
          'icon-image': STAR, 'icon-anchor': 'right', 'icon-offset': [-1, 20],
          'text-field': ['to-string', ['get', 'stars']], 'text-font': ['Noto Sans Bold'], 'text-size': 12,
          'text-anchor': 'left', 'text-offset': [0.15, 1.65],
        },
        paint: { 'text-color': c.text, 'text-halo-color': c.bg, 'text-halo-width': 1.5 },
      });
      addRouteStops(map);
      showClusters(map, !latest.current.heat?.length);
      ready.current = true;
      // A route that came before the map was ready, as on a tour page opened from a link.
      fitRoute(map, latest.current.route, latest.current.bottomInset);

      map.on('click', 'clusters', async (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const src = map.getSource('pins') as maplibregl.GeoJSONSource;
        const z = await src.getClusterExpansionZoom(f.properties.cluster_id);
        map.easeTo({ center: (f.geometry as Point).coordinates as [number, number], zoom: z, ...motion() });
      });
      // A halo opens up to its streets and pins.
      map.on('click', 'halo-fill', (e) => {
        if (map.queryRenderedFeatures(e.point, { layers: ['clusters', 'pin-hit'] }).length) return;
        map.easeTo({ center: e.lngLat, zoom: HALO_ZOOM.max, ...motion() });
      });
      // A cluster under the same tap wins, so one tap never both zooms in and opens a display.
      const onCluster = (point: maplibregl.Point) => map.queryRenderedFeatures(point, { layers: ['clusters'] }).length > 0;
      map.on('click', 'pin-hit', (e) => {
        if (onCluster(e.point)) return;
        const id = nearestFeature(map, e.point, e.features ?? [])?.properties?.id;
        const pin = latest.current.pins?.find((p) => p.id === id);
        if (pin) latest.current.onPinPress?.(pin);
      });
      for (const layer of ['clusters', 'pin-hit', 'halo-fill']) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
      }
      map.on('mousemove', 'pin-hit', (e) =>
        latest.current.onPinHover?.(onCluster(e.point) ? null : (nearestFeature(map, e.point, e.features ?? [])?.properties?.id ?? null)));
      map.on('mouseleave', 'pin-hit', () => latest.current.onPinHover?.(null));
    });

    map.on('click', (e) => {
      if (!latest.current.onPick) return;
      latest.current.onPick(e.lngLat.lng, e.lngLat.lat);
    });

    return () => {
      ready.current = false;
      map.remove();
      mapRef.current = null;
    };
    // the map is created once; later prop changes are applied by the effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready.current) return;
    (map.getSource('pins') as maplibregl.GeoJSONSource | undefined)?.setData(toGeoJSON(pins ?? []));
  }, [pins]);

  useEffect(() => {
    const map = mapRef.current;
    if (el.current) el.current.dataset.streets = String(streets?.length ?? 0);
    if (!map || !ready.current) return;
    (map.getSource('streets') as maplibregl.GeoJSONSource | undefined)?.setData(streetsGeoJSON(streets ?? []));
  }, [streets]);

  useEffect(() => {
    const map = mapRef.current;
    if (el.current) el.current.dataset.neighborhoods = String(neighborhoods?.length ?? 0);
    if (!map || !ready.current) return;
    (map.getSource('halos') as maplibregl.GeoJSONSource | undefined)?.setData(halosGeoJSON(neighborhoods ?? []));
  }, [neighborhoods]);

  useEffect(() => {
    const map = mapRef.current;
    heatRef.current?.show(!!heat);
    if (el.current) el.current.dataset.heat = heat ? String(heat.length) : 'off';
    if (!map || !ready.current) return;
    (map.getSource('heat') as maplibregl.GeoJSONSource | undefined)?.setData(heatGeoJSON(heat ?? null));
    showClusters(map, !heat?.length);
  }, [heat]);

  useEffect(() => {
    const map = mapRef.current;
    if (el.current) {
      el.current.dataset.routeStops = String(route?.stops.length ?? 0);
      el.current.dataset.routeEnd = route?.end ? 'treat' : 'none';
    }
    if (!map || !ready.current) return;
    const data = routeGeoJSON(route);
    (map.getSource('route') as maplibregl.GeoJSONSource | undefined)?.setData(data.line);
    (map.getSource('route-stops') as maplibregl.GeoJSONSource | undefined)?.setData(data.stops);
    fitRoute(map, route, latest.current.bottomInset);
  }, [route]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready.current) return;
    map.setFilter('pin-selected', selectedFilter(selectedId));
  }, [selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (el.current) el.current.dataset.hovered = hoveredId ?? '';
    if (!map || !ready.current) return;
    map.setFilter('pin-hover', selectedFilter(hoveredId));
  }, [hoveredId]);

  // Keeps the map's center, and anything focused, in the part of the map the phone's sheet leaves showing.
  useEffect(() => {
    const map = mapRef.current;
    // Already set by a route fit in this render; another move now would stop that fit.
    if (!map || map.getPadding().bottom === bottomInset) return;
    map.easeTo({ padding: { top: 0, left: 0, right: 0, bottom: bottomInset }, ...motion() });
  }, [bottomInset]);

  // After the padding move, which it would otherwise cancel when the sheet rises in the same render.
  useEffect(() => {
    if (!focus) return;
    mapRef.current?.easeTo({ center: [focus.lng, focus.lat], zoom: focus.zoom ?? mapRef.current.getZoom(), padding: { top: 0, left: 0, right: 0, bottom: bottomInset }, ...motion() });
    // bottomInset changes alone are handled by the effect above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!picked) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      const marker = new maplibregl.Marker({ color: c.glow, draggable: true }).setLngLat([picked.lng, picked.lat]).addTo(map);
      marker.getElement().setAttribute('aria-label', 'The pin. Drag it onto the house');
      marker.on('dragend', () => {
        const at = marker.getLngLat();
        latest.current.onPick?.(at.lng, at.lat);
      });
      markerRef.current = marker;
    } else markerRef.current.setLngLat([picked.lng, picked.lat]);
    if (!map.getBounds().contains([picked.lng, picked.lat]) || map.getZoom() < 15) map.easeTo({ center: [picked.lng, picked.lat], zoom: Math.max(map.getZoom(), 16), ...motion() });
  }, [picked]);

  // Pale, so a searched place never reads as a glowing display.
  useEffect(() => {
    const map = mapRef.current;
    searchRef.current?.remove();
    searchRef.current = map && marker ? new maplibregl.Marker({ color: c.text }).setLngLat([marker.lng, marker.lat]).addTo(map) : null;
    if (searchRef.current) searchRef.current.getElement().dataset.testid = 'search-marker';
  }, [marker]);

  return <div ref={el} style={{ position: 'absolute', inset: 0 }} />;
}
