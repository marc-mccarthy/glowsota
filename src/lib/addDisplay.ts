import type { SupabaseClient } from '@supabase/supabase-js';

import { hoursProblem } from './claims';
import type { LngLat, Place } from './geocoder';
import type { Times } from './nightly';
import { meters } from './router';
import type { Suggestion } from './search';
import { track } from './telemetry';

/** "My house" or "A place I saw": the first question of the add flow. */
export type Kind = 'mine' | 'seen';

export type AddForm = {
  spot: LngLat | null;
  title: string;
  description: string;
  address: string;
  city: string;
  zip: string;
  source: 'pin' | 'metrogis';
  tags: string[];
  hours: string;
  /** When the lights are on each night; unknown counts as dusk to 10 p.m. */
  times: Times;
  /** The person typed the street address, so a tap or drag never replaces it. */
  typed: boolean;
  /** Where a found address (a searched house or the nearest address point) is, so a pin moved far off can drop it. */
  addressAt?: LngLat;
};

/** The first thing the form still needs, in the order it asks, or null when it can be posted. */
export function missing(f: AddForm): string | null {
  if (!f.spot) return 'Place the pin on the house.';
  if (f.title.trim().length < 3) return 'Give it a name of at least 3 letters.';
  if (f.address.trim().length < 3) return 'Add the street address.';
  if (f.city.trim().length < 2) return 'Add the city.';
  if (f.zip.trim() && !/^\d{5}$/.test(f.zip.trim())) return 'The ZIP is 5 digits.';
  return hoursProblem(f.hours);
}

export type NearestAddress = { full_address: string; city: string | null; zip: string | null; lng: number; lat: number; meters: number };

/** Within this many meters, a tapped or searched spot moves onto the known address point. */
const SNAP_METERS = 40;
/** A pin moved farther than this from a found address, with no address near it, leaves that address behind. */
const MOVED_METERS = 100;

/** The pin and address from the nearest MetroGIS address, when one is close enough. */
export function snapToAddress(hit: NearestAddress | undefined) {
  if (!hit || hit.meters > SNAP_METERS) return null;
  return { spot: { lng: hit.lng, lat: hit.lat }, address: hit.full_address, city: hit.city ?? '', zip: hit.zip ?? '', source: 'metrogis' as const };
}

/** The street, town and ZIP a searched address fills in, each kept apart. */
export function placeFields(p: Place) {
  return { address: p.label, city: p.city ?? '', zip: p.zip ?? '', typed: false };
}

/** A house fills the form and puts the pin there; a street, city, place or display only moves the map. */
export function searchedChoice(p: Suggestion): { fill: ReturnType<typeof placeFields>; at: LngLat } | { focus: LngLat & { zoom: number } } {
  if (p.kind !== 'address') return { focus: { lng: p.lng, lat: p.lat, zoom: p.zoom } };
  return { fill: placeFields(p), at: { lng: p.lng, lat: p.lat } };
}

/**
 * The form once the pin lands at `at` and the nearest known address comes back. `snap` moves the pin
 * onto that address (search, or GPS at your own house); a tap or drag keeps it where it was put. An
 * address the person typed is never replaced; a found one is dropped when the pin moves far from it with none near.
 */
export function afterLookup(f: AddForm, at: LngLat, hit: NearestAddress | undefined, snap: boolean): AddForm {
  const near = snapToAddress(hit);
  const spot = snap && near ? near.spot : at;
  if (near && !f.typed) return { ...f, ...near, spot, typed: false, addressAt: near.spot };
  if (!near && !f.typed && f.addressAt && meters(f.addressAt, at) > MOVED_METERS) {
    return { ...f, spot, source: 'pin', address: '', city: '', zip: '', addressAt: undefined };
  }
  return { ...f, spot, source: 'pin' };
}

const MESSAGES: Record<string, string> = {
  'daily limit reached: 5 displays per day': 'You can post 5 displays a day. Try again tomorrow.',
  'this address has asked not to be listed': 'The people who live here have asked not to be listed.',
  'this address cannot be listed right now': 'This address cannot be added right now.',
  'duplicate pending': 'Someone already posted this display. It shows on the map once it is reviewed.',
};

/** A database refusal in plain words; a duplicate names the display already on the map. */
export function postError(message: string): { message: string; duplicate?: string } {
  const dup = /^duplicate:(.+)$/.exec(message);
  if (dup) return { message: 'This display is already on the map.', duplicate: dup[1] };
  return { message: MESSAGES[message] ?? message };
}

export type Posted = { id: string; slug: string; status: 'pending' | 'live' };

/** Posts the display, saying whether it is the poster's own house; throws `postError`'s shape when the database refuses it. */
export async function postDisplay(db: SupabaseClient, f: AddForm, self: boolean): Promise<Posted> {
  const { data, error } = await db.rpc('post_display', {
    p_title: f.title.trim(),
    p_description: f.description.trim(),
    p_lng: f.spot?.lng,
    p_lat: f.spot?.lat,
    p_address: f.address.trim(),
    p_city: f.city.trim(),
    p_zip: f.zip.trim() || null,
    p_tags: f.tags,
    p_hours: f.hours.trim() || null,
    p_address_source: f.source,
    p_self: self,
    p_lights_on: f.times.on,
    p_lights_off: f.times.off,
  });
  if (error) throw postError(error.message);
  track('display_posted');
  return (data as Posted[])[0];
}
