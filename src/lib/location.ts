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

  const stop = useRef(() => {});
  const request = useCallback(() => {
    stop.current();
    let live = true;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    // A request ends when a newer one starts, when its answer comes, or on unmount; after that it changes nothing.
    const end = () => {
      live = false;
      clearTimeout(giveUp);
    };
    stop.current = end;
    // A failure never replaces a known point, and a late answer after the wait ended still counts.
    const refuse = () => {
      if (live) setLocated((now) => (now.state === 'asking' ? REFUSED : now));
    };
    // A browser prompt closed by clicking away may never answer, which would leave "asking" for good.
    giveUp = setTimeout(() => {
      void mayStillAnswer().then(
        (maybe) => {
          if (maybe && live) giveUp = setTimeout(refuse, FIX_LIMIT_MS);
          else refuse();
        },
        // A permission check that fails, or a browser without one, counts as no, so the wait still ends.
        refuse,
      );
    }, ASK_LIMIT_MS);
    const answer = (point: LngLat | null) => {
      if (point && live) setLocated({ state: 'on', point });
      else refuse();
      end();
    };
    readPoint().then(answer, () => answer(null));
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
    return () => stop.current();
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

/**
 * Whether location may still come, so the wait can run a little longer. Only 'denied' counts as no: Firefox
 * reports a session-only Allow as 'prompt', and a phone prompt still open reads 'undetermined'.
 */
async function mayStillAnswer(): Promise<boolean> {
  if (Platform.OS !== 'web') return (await Location.getForegroundPermissionsAsync()).status !== 'denied';
  return (await navigator.permissions.query({ name: 'geolocation' })).state !== 'denied';
}

function canLocate() {
  return Platform.OS !== 'web' || !!browserGeo();
}

function browserGeo() {
  return typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
}
