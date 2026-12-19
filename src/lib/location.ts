import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';

import type { LngLat } from '@/lib/geocoder';

/** Past the 15 s a fix may take, so only a prompt left unanswered runs this long. */
const ASK_LIMIT_MS = 20_000;

export type Located =
  | { state: 'off' | 'asking' | 'refused'; point: null }
  | { state: 'on'; point: LngLat };

/**
 * The person's location (the browser's on the web, the phone's in the apps), read once at start when `auto`
 * is set and again on `ask()`. Not watched, so a moving car does not reload the lists every few seconds.
 */
export function useLocation(auto: boolean) {
  const [located, setLocated] = useState<Located>(() =>
    !auto ? { state: 'off', point: null } : canLocate() ? { state: 'asking', point: null } : { state: 'refused', point: null },
  );

  const request = useCallback(() => {
    // A browser prompt closed by clicking away may never answer, which would leave "asking" for good.
    const giveUp = setTimeout(() => {
      void browserAllowed().then((allowed) => {
        if (!allowed) setLocated((now) => (now.state === 'asking' ? { state: 'refused', point: null } : now));
      });
    }, ASK_LIMIT_MS);
    readPoint().then(
      (point) => setLocated(point ? { state: 'on', point } : { state: 'refused', point: null }),
      () => setLocated({ state: 'refused', point: null }),
    ).finally(() => clearTimeout(giveUp));
  }, []);

  const ask = useCallback(() => {
    if (!canLocate()) {
      setLocated({ state: 'refused', point: null });
      return;
    }
    setLocated((now) => (now.state === 'on' ? now : { state: 'asking', point: null }));
    request();
  }, [request]);

  useEffect(() => {
    if (auto && canLocate()) request();
    // Asked once at start; later asks come from the person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { located, ask };
}

/** Asks for the phone's location and returns it, or null when refused. */
export async function phonePoint(): Promise<LngLat | null> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return null;
  const p = (await Location.getLastKnownPositionAsync({ maxAge: 60_000 })) ?? (await Location.getCurrentPositionAsync());
  return { lng: p.coords.longitude, lat: p.coords.latitude };
}

function readPoint(): Promise<LngLat | null> {
  if (Platform.OS !== 'web') return phonePoint();
  return new Promise((resolve) =>
    browserGeo()!.getCurrentPosition(
      (p) => resolve({ lng: p.coords.longitude, lat: p.coords.latitude }),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 15_000 },
    ),
  );
}

/** A yes already given means only the fix is pending, and the browser's own 15 s limit ends that wait. */
function browserAllowed(): Promise<boolean> {
  if (Platform.OS !== 'web' || !navigator.permissions) return Promise.resolve(false);
  return navigator.permissions
    .query({ name: 'geolocation' })
    .then((status) => status.state === 'granted')
    // Browsers that cannot report it keep the old rule: stop waiting.
    .catch(() => false);
}

function canLocate() {
  return Platform.OS !== 'web' || !!browserGeo();
}

function browserGeo() {
  return typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
}
