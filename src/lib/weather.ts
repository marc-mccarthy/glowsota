import type { LngLat } from '@/lib/geocoder';
import { outsideFetch } from '@/lib/outside';

/** How cold it feels outside, in °F; a paid provider can replace the free one. */
export type Weather = {
  windChill: (at: LngLat, signal?: AbortSignal) => Promise<number>;
};

/** The US National Weather Service wind chill; above 50 °F or in under 3 mph of wind it is the air temperature. */
export function windChill(tempF: number, mph: number): number {
  if (tempF > 50 || mph < 3) return tempF;
  const v = mph ** 0.16;
  return 35.74 + 0.6215 * tempF - 35.75 * v + 0.4275 * tempF * v;
}

type Fetcher = (url: string, init: { signal?: AbortSignal }) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

/** Open-Meteo: free, no key. It gets the start to about 1 km, never the house. */
export function openMeteo(base: string, fetcher: Fetcher = outsideFetch): Weather {
  return {
    async windChill(at, signal) {
      const url = new URL('/v1/forecast', base);
      url.searchParams.set('latitude', at.lat.toFixed(2));
      url.searchParams.set('longitude', at.lng.toFixed(2));
      url.searchParams.set('current', 'temperature_2m,wind_speed_10m');
      url.searchParams.set('temperature_unit', 'fahrenheit');
      url.searchParams.set('wind_speed_unit', 'mph');
      const res = await fetcher(url.toString(), { signal });
      if (!res.ok) throw new Error(`Weather failed (${res.status})`);
      const body = (await res.json()) as { current?: { temperature_2m?: unknown; wind_speed_10m?: unknown } };
      const t = body.current?.temperature_2m;
      const w = body.current?.wind_speed_10m;
      if (typeof t !== 'number' || typeof w !== 'number') throw new Error('Weather failed (no current conditions)');
      return windChill(t, w);
    },
  };
}

export const weather = openMeteo(process.env.EXPO_PUBLIC_WEATHER_URL ?? 'https://api.open-meteo.com');
