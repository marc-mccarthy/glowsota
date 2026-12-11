import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  type GeoJSONSourceRef,
  Images,
  Layer,
  type LayerProps,
  Map as MapView,
  type MapRef,
  Marker,
  type StyleSpecification,
  UserLocation,
  ViewAnnotation,
} from '@maplibre/maplibre-react-native';
import * as Location from 'expo-location';
import type { Point } from 'geojson';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { MapProps } from './Map.types';
import { heatGeoJSON } from '@/lib/heat';
import { mapLayers, nativeStyle, nearestFeature, PINS_CLUSTER, pinsGeoJSON, routeBounds, routeGeoJSON, STAR } from '@/lib/mapLayers';
import { routeFitPadding } from '@/lib/mapView';
import { useReducedMotion } from '@/lib/motion';
import { HALO_ZOOM, halosGeoJSON, streetsGeoJSON } from '@/lib/streets';
import { c } from '@/lib/theme';
import { METRO } from '@/lib/types';

// The web reads the style from its own domain; the apps carry a copy, as MapLibre Native needs a full URL and DEV sits
// behind Cloudflare Access. A full EXPO_PUBLIC_MAP_STYLE URL still swaps it without a store release.
const STYLE = nativeStyle(process.env.EXPO_PUBLIC_MAP_STYLE, require('../../public/map-style.json') as StyleSpecification);

const STAR_IMAGE = { [STAR]: require('../../assets/images/map-star.png') };

const KEY_ROWS: { label: string; dot: object }[] = [
  { label: 'Lit tonight', dot: { backgroundColor: c.lit, borderWidth: 1.5, borderColor: '#fff', boxShadow: `0 0 8px 3px ${c.glow}` } },
  { label: 'Not checked tonight', dot: { backgroundColor: c.unsure, borderWidth: 1.5, borderColor: '#fff' } },
  { label: 'Dark tonight', dot: { backgroundColor: c.dark, borderWidth: 1.5, borderColor: '#fff' } },
  { label: 'Faded: not seen this season', dot: { backgroundColor: c.unsure, borderWidth: 1.5, borderColor: '#fff', opacity: 0.55 } },
  { label: 'Group with lights on tonight', dot: { backgroundColor: c.glow, width: 18, height: 18, borderRadius: 9 } },
  { label: 'Group with none lit yet', dot: { backgroundColor: c.dark, width: 18, height: 18, borderRadius: 9 } },
  { label: 'Glowing street', dot: { backgroundColor: c.glow, width: 18, height: 5, borderRadius: 3, boxShadow: `0 0 6px 2px ${c.glow}` } },
];

function MapButton({ label, pressed, expanded, onPress, children }: { label: string; pressed?: boolean; expanded?: boolean; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: pressed, expanded }}
      onPress={onPress}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.glow : c.card }}>
      {children}
    </Pressable>
  );
}

const ring = (size: number, color: string, opacity = 1) => ({ position: 'absolute' as const, width: size, height: size, borderRadius: size / 2, backgroundColor: color, opacity });

/** Asks for the phone's location and returns it, or null when refused or unavailable. */
async function whereAmI() {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return null;
  const p = (await Location.getLastKnownPositionAsync({ maxAge: 60_000 })) ?? (await Location.getCurrentPositionAsync());
  return [p.coords.longitude, p.coords.latitude] as [number, number];
}

export default function Map({ pins, route, streets, neighborhoods, heat, onToggleHeat, onPinPress, onPick, picked, marker, center, zoom, locate, onMoveEnd, focus, selectedId, hoveredId, bottomInset = 0 }: MapProps) {
  const map = useRef<MapRef>(null);
  const camera = useRef<CameraRef>(null);
  const pinsSource = useRef<GeoJSONSourceRef>(null);
  const reduced = useReducedMotion();
  const duration = reduced ? 0 : 250;
  const [located, setLocated] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const latest = useRef({ bottomInset, duration });
  useEffect(() => {
    latest.current = { bottomInset, duration };
  });

  const routeData = useMemo(() => routeGeoJSON(route), [route]);
  const layers = useMemo(() => mapLayers({ selectedId, hoveredId, clusters: !heat?.length }), [selectedId, hoveredId, heat]);

  function showMe(at: [number, number] | null) {
    setLocated(!!at);
    if (at) camera.current?.easeTo({ center: at, zoom: 13, padding: { bottom: latest.current.bottomInset }, duration: latest.current.duration });
  }
  const goToMe = () => whereAmI().then(showMe, (e) => console.error('Could not read the location', e));

  useEffect(() => {
    if (locate) whereAmI().then(showMe, (e) => console.error('Could not read the location', e));
    // Asked once when the map opens; later asks come from the location button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function reportMove() {
    const v = await map.current?.getViewState();
    if (!v) return;
    const [minLng, minLat, maxLng, maxLat] = v.bounds;
    onMoveEnd?.({ lng: v.center[0], lat: v.center[1], zoom: v.zoom }, { minLng, minLat, maxLng, maxLat });
  }

  // Keeps the map's center, and anything focused, in the part of the map the phone's sheet leaves showing.
  useEffect(() => {
    camera.current?.setStop({ padding: { top: 0, left: 0, right: 0, bottom: bottomInset }, duration }).catch((e) => console.error('Could not move the map above the sheet', e));
    // Only the sheet's height moves the padding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bottomInset]);

  useEffect(() => {
    if (!focus) return;
    camera.current?.easeTo({ center: [focus.lng, focus.lat], zoom: focus.zoom, padding: { top: 0, left: 0, right: 0, bottom: latest.current.bottomInset }, duration: latest.current.duration });
  }, [focus]);

  useEffect(() => {
    // About zoom 16 across a phone, as the web caps the fit, so a short route does not fill the screen with one block.
    const box = routeBounds(route, 0.004);
    if (!box) return;
    const room = routeFitPadding(true);
    camera.current?.fitBounds(box, { padding: { ...room, bottom: room.bottom + latest.current.bottomInset }, duration: latest.current.duration });
  }, [route]);

  // A dropped pin out of view, or too far out to place on a house, brings the map to it.
  useEffect(() => {
    if (!picked) return;
    map.current
      ?.getViewState()
      .then((v) => {
        const [w, s0, e, n] = v.bounds;
        const inView = picked.lng >= w && picked.lng <= e && picked.lat >= s0 && picked.lat <= n;
        if (!inView || v.zoom < 15) camera.current?.easeTo({ center: [picked.lng, picked.lat], zoom: Math.max(v.zoom, 16), duration: latest.current.duration });
      })
      .catch((err) => console.error('Could not read the map view', err));
  }, [picked]);

  async function press(at: [number, number], point: [number, number]) {
    if (onPick) {
      onPick(at[0], at[1]);
      return;
    }
    const hits = (await map.current?.queryRenderedFeatures(point, { layers: ['clusters', 'pin-hit', 'halo-fill'] })) ?? [];
    // A group under the same tap wins, so one tap never both zooms in and opens a display.
    const group = hits.find((f) => f.properties?.cluster);
    if (group) {
      const z = await pinsSource.current?.getClusterExpansionZoom(group.properties!.cluster_id);
      camera.current?.easeTo({ center: (group.geometry as Point).coordinates as [number, number], zoom: z, duration });
      return;
    }
    const id = nearestFeature(at, hits.filter((f) => f.geometry.type === 'Point' && f.properties?.id))?.properties?.id;
    const pin = pins?.find((p) => p.id === id);
    if (pin) onPinPress?.(pin);
    else if (hits.length) camera.current?.easeTo({ center: at, zoom: HALO_ZOOM.max, duration });
  }

  return (
    <View style={{ flex: 1 }}>
      <MapView
        ref={map}
        style={{ flex: 1 }}
        mapStyle={STYLE}
        logo={false}
        compass={false}
        touchRotate={false}
        touchPitch={false}
        attributionPosition={{ bottom: bottomInset + 8, left: 8 }}
        onDidFinishLoadingMap={reportMove}
        onRegionDidChange={reportMove}
        onPress={(e) => press(e.nativeEvent.lngLat, e.nativeEvent.point).catch((err) => console.error('Could not read the map tap', err))}>
        <Camera ref={camera} initialViewState={{ center: center ?? METRO.center, zoom: zoom ?? 9.5, padding: { bottom: bottomInset } }} />
        <Images images={STAR_IMAGE} />
        <GeoJSONSource id="heat" data={heatGeoJSON(heat ?? null)} />
        <GeoJSONSource id="halos" data={halosGeoJSON(neighborhoods ?? [])} />
        <GeoJSONSource id="streets" data={streetsGeoJSON(streets ?? [])} />
        <GeoJSONSource id="route" data={routeData.line} />
        <GeoJSONSource id="pins" ref={pinsSource} data={pinsGeoJSON(pins ?? [])} {...PINS_CLUSTER} />
        <GeoJSONSource id="route-stops" data={routeData.stops} />
        {layers.map((layer) => (
          <Layer key={layer.id} {...(layer as LayerProps)} />
        ))}
        {located ? <UserLocation /> : null}
        {marker ? (
          <Marker lngLat={[marker.lng, marker.lat]} anchor="bottom">
            {/* Pale, so a searched place never reads as a glowing display. */}
            <View testID="search-marker" accessible accessibilityLabel="Searched place" style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: c.text, borderWidth: 3, borderColor: c.bg }} />
          </Marker>
        ) : null}
        {picked ? (
          <ViewAnnotation
            id="picked"
            lngLat={[picked.lng, picked.lat]}
            draggable
            onDragEnd={(e) => onPick?.(e.nativeEvent.lngLat[0], e.nativeEvent.lngLat[1])}>
            <View accessible accessibilityLabel="The pin. Drag it onto the house" style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.glow, borderWidth: 3, borderColor: c.bg }} />
          </ViewAnnotation>
        ) : null}
      </MapView>
      {/* Thumb height on the right, just above the sheet, as in the phone map apps. */}
      <View pointerEvents="box-none" style={{ position: 'absolute', right: 10, bottom: bottomInset + 12, alignItems: 'flex-end', gap: 8 }}>
        {keyOpen ? (
          <View accessibilityRole="summary" accessibilityLabel="Map key" style={{ width: 230, padding: 12, gap: 4, backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 10 }}>
            {KEY_ROWS.map((row) => (
              <View key={row.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 }}>
                <View style={[{ width: 14, height: 14, borderRadius: 7 }, row.dot]} />
                <Text style={{ color: c.text, fontSize: 14 }}>{row.label}</Text>
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
          {onToggleHeat ? (
            <>
              <MapButton label="Heat map" pressed={!!heat} onPress={onToggleHeat}>
                <View style={ring(18, heat ? c.onGlow : c.text, 0.25)} />
                <View style={ring(11, heat ? c.onGlow : c.text, 0.5)} />
                <View style={ring(5, heat ? c.onGlow : c.text)} />
              </MapButton>
              <MapButton label="Map key" expanded={keyOpen} onPress={() => setKeyOpen((open) => !open)}>
                {[1, 0.6, 0.35].map((o) => (
                  <View key={o} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginVertical: 1, opacity: o }}>
                    <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.text }} />
                    <View style={{ width: 9, height: 2, borderRadius: 1, backgroundColor: c.text }} />
                  </View>
                ))}
              </MapButton>
            </>
          ) : null}
          <MapButton label="Show my location" onPress={goToMe}>
            <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: located ? c.route : c.text, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: located ? c.route : c.text }} />
            </View>
          </MapButton>
        </View>
      </View>
    </View>
  );
}
