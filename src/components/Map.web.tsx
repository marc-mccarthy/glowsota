import 'maplibre-gl/dist/maplibre-gl.css';

import type { FeatureCollection, Point } from 'geojson';
import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef } from 'react';

import type { MapProps } from './Map.types';
import { c } from '@/lib/theme';
import { METRO } from '@/lib/types';

// Serve your own style file from your own domain to switch tile hosts without a release.
const STYLE_URL = process.env.EXPO_PUBLIC_MAP_STYLE ?? 'https://tiles.openfreemap.org/styles/liberty';
const NIGHT = process.env.EXPO_PUBLIC_MAP_NIGHT !== '0';

// MapLibre 6 loads its worker from a separate file; Metro cannot locate it on its own,
// so scripts/copy-map-worker.js copies it into public/ and it is served from the site root.
maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');

/** Recolors a daytime style into a night map so lit pins stand out. */
function applyNight(map: maplibregl.Map) {
  for (const layer of map.getStyle().layers ?? []) {
    try {
      const id = layer.id.toLowerCase();
      if (layer.type === 'background') map.setPaintProperty(layer.id, 'background-color', c.bg);
      else if (layer.type === 'fill') {
        map.setPaintProperty(layer.id, 'fill-color', id.includes('water') ? '#081428' : id.includes('park') || id.includes('wood') || id.includes('grass') ? '#0d1a22' : '#10172b');
        if (map.getPaintProperty(layer.id, 'fill-pattern')) map.setLayoutProperty(layer.id, 'visibility', 'none');
      } else if (layer.type === 'fill-extrusion') map.setPaintProperty(layer.id, 'fill-extrusion-color', '#18203a');
      else if (layer.type === 'line')
        map.setPaintProperty(layer.id, 'line-color', id.includes('water') ? '#081428' : id.includes('casing') ? '#0b1020' : id.includes('rail') || id.includes('boundary') ? '#2a3350' : '#2f3a5e');
      else if (layer.type === 'symbol') {
        map.setPaintProperty(layer.id, 'text-color', '#8a9bc0');
        map.setPaintProperty(layer.id, 'text-halo-color', c.bg);
        if (id.includes('poi') || id.includes('shield')) map.setLayoutProperty(layer.id, 'visibility', 'none');
      }
    } catch {
      // a layer that will not take a color keeps its own
    }
  }
}

function toGeoJSON(pins: NonNullable<MapProps['pins']>): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: pins.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { id: p.id, slug: p.slug, title: p.title, lit: p.lit_state, confirmed: p.confirmed },
    })),
  };
}

export default function Map({ pins, onPinPress, onPick, picked, center, zoom }: MapProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const ready = useRef(false);
  const latest = useRef({ pins, onPinPress, onPick });
  useEffect(() => {
    latest.current = { pins, onPinPress, onPick };
  });

  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({
      container: el.current,
      style: STYLE_URL,
      center: center ?? METRO.center,
      zoom: zoom ?? 9.5,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), 'bottom-right');

    map.on('load', () => {
      if (NIGHT) applyNight(map);
      map.addSource('pins', {
        type: 'geojson',
        data: toGeoJSON(latest.current.pins ?? []),
        cluster: true,
        clusterRadius: 44,
        clusterMaxZoom: 13,
      });
      map.addLayer({
        id: 'clusters', type: 'circle', source: 'pins', filter: ['has', 'point_count'],
        paint: {
          'circle-color': c.glow, 'circle-opacity': 0.85, 'circle-blur': 0.25,
          'circle-radius': ['step', ['get', 'point_count'], 16, 10, 22, 50, 30],
        },
      });
      map.addLayer({
        id: 'cluster-count', type: 'symbol', source: 'pins', filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 13, 'text-font': ['Noto Sans Bold'] },
        paint: { 'text-color': '#1a1300' },
      });
      map.addLayer({
        id: 'pin-glow', type: 'circle', source: 'pins', filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'lit'], 'lit']],
        paint: { 'circle-color': c.glow, 'circle-radius': 22, 'circle-blur': 1, 'circle-opacity': 0.7 },
      });
      map.addLayer({
        id: 'pin', type: 'circle', source: 'pins', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': 8,
          'circle-color': ['match', ['get', 'lit'], 'lit', c.lit, 'dark', c.dark, '#f4a261'],
          'circle-opacity': ['case', ['get', 'confirmed'], 1, 0.55],
          'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5,
        },
      });
      ready.current = true;

      map.on('click', 'clusters', async (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const src = map.getSource('pins') as maplibregl.GeoJSONSource;
        const z = await src.getClusterExpansionZoom(f.properties.cluster_id);
        map.easeTo({ center: (f.geometry as Point).coordinates as [number, number], zoom: z });
      });
      map.on('click', 'pin', (e) => {
        const id = e.features?.[0]?.properties?.id;
        const pin = latest.current.pins?.find((p) => p.id === id);
        if (pin) latest.current.onPinPress?.(pin);
      });
      for (const layer of ['clusters', 'pin']) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
      }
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
    if (!map) return;
    if (!picked) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) markerRef.current = new maplibregl.Marker({ color: c.glow }).setLngLat([picked.lng, picked.lat]).addTo(map);
    else markerRef.current.setLngLat([picked.lng, picked.lat]);
    if (!map.getBounds().contains([picked.lng, picked.lat]) || map.getZoom() < 15) map.easeTo({ center: [picked.lng, picked.lat], zoom: Math.max(map.getZoom(), 16) });
  }, [picked]);

  return <div ref={el} style={{ position: 'absolute', inset: 0 }} />;
}
