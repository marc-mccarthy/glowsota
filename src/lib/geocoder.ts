import { roundPoint } from '@/lib/near';
import { outsideFetch } from '@/lib/outside';
import { meters } from '@/lib/router';

export type LngLat = { lng: number; lat: number };

export type Place = {
  kind: 'address' | 'place';
  label: string;
  detail: string;
  lng: number;
  lat: number;
  zoom: number;
  /** For a house: its town and 5-digit ZIP, kept apart so the add form never mixes them. */
  city?: string;
  zip?: string;
};

/** Forward search for addresses and places anywhere; a paid provider can replace the free one. */
export type Geocoder = {
  search: (query: string, near: LngLat | null, signal?: AbortSignal) => Promise<Place[]>;
};

type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: {
    type?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    city?: string;
    district?: string;
    county?: string;
    state?: string;
    country?: string;
    countrycode?: string;
    postcode?: string;
  };
};

const ZOOM: Record<string, number> = { house: 17, street: 16, locality: 15, district: 14, city: 12, county: 10, state: 7, country: 5 };

/** Turns one Photon result into a list row: "123 Main St" over "Minneapolis, Minnesota". */
export function photonPlace(f: PhotonFeature): Place | null {
  const p = f.properties;
  const [lng, lat] = f.geometry?.coordinates ?? [];
  if (typeof lng !== 'number' || typeof lat !== 'number') return null;
  const street = p.housenumber && p.street ? `${p.housenumber} ${p.street}` : null;
  const label = street ?? p.name ?? p.street;
  if (!label) return null;
  const town = p.city ?? p.district ?? p.county;
  const parts = [town !== label ? town : undefined, p.state !== label ? p.state : undefined, p.country === 'United States' || p.country === label ? undefined : p.country];
  const type = p.type ?? 'other';
  const place: Place = { kind: 'place', label, detail: parts.filter(Boolean).join(', '), lng, lat, zoom: ZOOM[type] ?? 15 };
  // Only a numbered house is an address; a street name alone must never fill in one house on it.
  if (!street) return place;
  const zip = p.countrycode?.toUpperCase() === 'US' ? /^\d{5}/.exec(p.postcode ?? '')?.[0] : undefined;
  return { ...place, kind: 'address', city: town ?? '', ...(zip ? { zip } : {}) };
}

type Fetcher = (url: string, init: { signal?: AbortSignal }) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

/** Photon (photon.komoot.io): free, no key, fair use; callers debounce and cache. */
export function photonGeocoder(base: string, fetcher: Fetcher = outsideFetch): Geocoder {
  return {
    async search(query, near, signal) {
      const url = new URL('/api/', base);
      url.searchParams.set('q', query);
      url.searchParams.set('limit', '5');
      url.searchParams.set('lang', 'en');
      // About 1 km: enough to rank by, without telling an outside service which house the map opened on.
      if (near) {
        url.searchParams.set('lat', near.lat.toFixed(2));
        url.searchParams.set('lon', near.lng.toFixed(2));
      }
      const res = await fetcher(url.toString(), { signal });
      if (!res.ok) throw new Error(`Place search failed (${res.status})`);
      const body = (await res.json()) as { features?: PhotonFeature[] };
      // Photon searches the world; a match in another country is never the house someone means here.
      const here = (body.features ?? []).filter((f) => !f.properties.countrycode || f.properties.countrycode.toUpperCase() === 'US');
      return here.map(photonPlace).filter((p): p is Place => p !== null);
    },
  };
}

/** Where a date-night walk can end: a cafe, bakery, ice cream or dessert place, with a link to check its hours. */
export type Treat = LngLat & { name: string; address: string; hoursUrl: string };

export const TREAT_METERS = 800;
const TREAT_TAGS = ['amenity:cafe', 'amenity:ice_cream', 'shop:pastry', 'shop:bakery', 'shop:confectionery', 'shop:chocolate'];

/** The nearest treat within `TREAT_METERS` of the point, or null; a paid provider can replace the free one. */
export type TreatFinder = (at: LngLat, signal?: AbortSignal) => Promise<Treat | null>;

/** A named Photon place as a treat; Photon rarely has opening hours, so the link searches Google Maps for it. */
export function photonTreat(f: PhotonFeature): Treat | null {
  const p = f.properties;
  const [lng, lat] = f.geometry?.coordinates ?? [];
  if (typeof lng !== 'number' || typeof lat !== 'number' || !p.name) return null;
  const street = p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street;
  const address = [street, p.city ?? p.district].filter(Boolean).join(', ');
  const url = new URL('https://www.google.com/maps/search/');
  url.searchParams.set('api', '1');
  url.searchParams.set('query', [p.name, address].filter(Boolean).join(', '));
  return { name: p.name, address, lng, lat, hoursUrl: url.toString() };
}

/** Photon's reverse search filtered to treats, asked from about 100 m off the point, as the router is; the 800 m check uses the real point. */
export function photonTreats(base: string, fetcher: Fetcher = outsideFetch): TreatFinder {
  return async (at, signal) => {
    const asked = roundPoint(at);
    const url = new URL('/reverse', base);
    url.searchParams.set('lat', String(asked.lat));
    url.searchParams.set('lon', String(asked.lng));
    url.searchParams.set('radius', '1');
    url.searchParams.set('limit', '10');
    url.searchParams.set('lang', 'en');
    for (const tag of TREAT_TAGS) url.searchParams.append('osm_tag', tag);
    const res = await fetcher(url.toString(), { signal });
    if (!res.ok) throw new Error(`Place search failed (${res.status})`);
    const body = (await res.json()) as { features?: PhotonFeature[] };
    const near = (body.features ?? [])
      .map(photonTreat)
      .filter((t): t is Treat => t !== null && meters(t, at) <= TREAT_METERS)
      .sort((a, b) => meters(a, at) - meters(b, at));
    return near[0] ?? null;
  };
}

const GEOCODER_URL = process.env.EXPO_PUBLIC_GEOCODER_URL ?? 'https://photon.komoot.io';
export const geocoder = photonGeocoder(GEOCODER_URL);
export const findTreat = photonTreats(GEOCODER_URL);
