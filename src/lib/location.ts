import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { LngLat } from '@/lib/geocoder';

/** Past the 15 s a fix may take, so only a prompt left unanswered runs this long. */
const ASK_LIMIT_MS = 20_000;
/** Once location is allowed, the fix gets this much longer before the wait ends, as a provider can fail to answer. */
const FIX_LIMIT_MS = 20_000;

const REFUSED: Located = { state: 'refused', point: null };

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

  const latest = useRef(0);
  const request = useCallback(() => {
    const mine = ++latest.current;
    // Only the newest request may end the wait: an older prompt's timer must not refuse a newer one.
    const refuse = () => setLocated((now) => (latest.current === mine && now.state === 'asking' ? REFUSED : now));
    const fail = () => setLocated((now) => (latest.current === mine ? REFUSED : now));
    // A browser prompt closed by clicking away may never answer, which would leave "asking" for good.
    let giveUp = setTimeout(() => {
      void allowedAlready()
        // A permission check that fails counts as not allowed, so the wait still ends.
        .catch(() => false)
        .then((allowed) => {
          if (allowed) giveUp = setTimeout(refuse, FIX_LIMIT_MS);
          else refuse();
        });
    }, ASK_LIMIT_MS);
    readPoint().then(
      (point) => (point ? setLocated({ state: 'on', point }) : fail()),
      fail,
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

/** A yes already given means only the fix is pending, so the wait can run a little longer. */
async function allowedAlready(): Promise<boolean> {
  if (Platform.OS !== 'web') return (await Location.getForegroundPermissionsAsync()).granted;
  if (!navigator.permissions) return false;
  return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted';
}

function canLocate() {
  return Platform.OS !== 'web' || !!browserGeo();
}

function browserGeo() {
  return typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
}
