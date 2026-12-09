import { useCallback, useEffect, useState } from 'react';

import type { LngLat } from '@/lib/geocoder';

export type Located =
  | { state: 'off' | 'asking' | 'refused'; point: null }
  | { state: 'on'; point: LngLat };

/**
 * The browser's location, read once at start when `auto` is set and again on `ask()`.
 * Not watched, so a moving car does not reload the lists every few seconds.
 */
export function useLocation(auto: boolean) {
  const [located, setLocated] = useState<Located>(() =>
    !auto ? { state: 'off', point: null } : browserGeo() ? { state: 'asking', point: null } : { state: 'refused', point: null },
  );

  const request = useCallback(() => {
    browserGeo()?.getCurrentPosition(
      (p) => setLocated({ state: 'on', point: { lng: p.coords.longitude, lat: p.coords.latitude } }),
      () => setLocated({ state: 'refused', point: null }),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 15_000 },
    );
  }, []);

  const ask = useCallback(() => {
    if (!browserGeo()) {
      setLocated({ state: 'refused', point: null });
      return;
    }
    setLocated((now) => (now.state === 'on' ? now : { state: 'asking', point: null }));
    request();
  }, [request]);

  useEffect(() => {
    if (auto) request();
    // Asked once at start; later asks come from the person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { located, ask };
}

function browserGeo() {
  return typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
}
