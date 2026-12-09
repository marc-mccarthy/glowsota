import type { FeatureCollection, LineString, MultiLineString, MultiPolygon, Polygon } from 'geojson';

import { formatMiles } from '@/lib/near';

/** A street with 3 or more live displays (`hot_streets_in_bbox`). */
export type HotStreet = {
  id: number;
  name: string | null;
  city: string | null;
  display_count: number;
  lit_tonight: number;
  glow_score: number;
  geom: LineString | MultiLineString;
};

/** One of "the best streets near you" (`hot_streets_near`); lng and lat are a spot on the street. */
export type NearStreet = Omit<HotStreet, 'geom'> & { lng: number; lat: number; meters: number };

/** 4 or more displays within 150 m of each other (`light_neighborhoods_in_bbox`). */
export type Neighborhood = {
  id: string;
  street: string | null;
  city: string | null;
  display_count: number;
  lit_tonight: number;
  lng: number;
  lat: number;
  halo: Polygon | MultiPolygon;
};

// Halos read at the city scale and give way to the street lines and pins up close, with one zoom of overlap.
export const HALO_ZOOM = { min: 10, max: 14 };
export const STREET_MIN_ZOOM = 13;

export function streetName(name: string | null, city: string | null): string {
  if (name) return name;
  return city ? `A street in ${city}` : 'A street';
}

export function streetLabel(row: NearStreet): string {
  return [
    row.city,
    formatMiles(row.meters),
    `${row.display_count} displays`,
    row.lit_tonight ? `${row.lit_tonight} lit tonight` : null,
  ].filter(Boolean).join(' · ');
}

export function haloLabel(n: Neighborhood): string {
  const place = n.street ?? n.city;
  return `${place ? `${place} lights` : 'Lights'}\n${n.display_count} displays`;
}

export function streetsGeoJSON(rows: HotStreet[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: rows.map((r) => ({ type: 'Feature', geometry: r.geom, properties: { id: r.id, glow: r.glow_score, lit: r.lit_tonight } })),
  };
}

export function halosGeoJSON(rows: Neighborhood[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: rows.map((n) => ({ type: 'Feature', geometry: n.halo, properties: { id: n.id, label: haloLabel(n) } })),
  };
}
