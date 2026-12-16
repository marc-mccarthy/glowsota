import { Platform } from 'react-native';

import { fmText } from '@/lib/display';
import type { LngLat } from '@/lib/geocoder';
import { appleUrl, type RouteStop } from '@/lib/route';
import { estimateSeconds, meters, type Travel } from '@/lib/router';

/** The device key that keeps the trip, so a reload or a lost signal never loses the family's place. */
export const TRIP_KEY = 'drive-trip';
/** Within this distance of the next stop the card moves on by itself; check-ins use the same rule. */
export const ARRIVE_METERS = 150;

export type Trip = {
  stops: RouteStop[];
  travel: Travel;
  /** Where the route starts and ends; null for a tour, which starts at stop 1. */
  start: LngLat | null;
  finish: LngLat | null;
  /** Date night's finish, a cafe or dessert place, by name; unnamed finishes are the way back. */
  finishName?: string;
  /** The next stop's index; stops.length once every stop is done. */
  at: number;
  /** Unasked, or the answer to "Are you a passenger?"; "No" hides Lit and Dark for the trip. */
  passenger: boolean | null;
  /** Each display stop's FM station, once loaded; kept with the trip so it works offline. */
  stations?: Record<string, string>;
};

export function newTrip(stops: RouteStop[], travel: Travel, start: LngLat | null, finish: LngLat | null, finishName?: string): Trip {
  return { stops, travel, start, finish, at: 0, passenger: null, ...(finishName ? { finishName } : {}) };
}

/** A stored trip, or null for anything that is not one (an old or broken copy). */
export function readTrip(raw: string | null): Trip | null {
  if (!raw) return null;
  const t = JSON.parse(raw) as Partial<Trip>;
  if (!(Array.isArray(t.stops) && typeof t.at === 'number' && (t.travel === 'drive' || t.travel === 'walk'))) return null;
  return { ...t, passenger: typeof t.passenger === 'boolean' ? t.passenger : null } as Trip;
}

/** A first fix can be hundreds of meters off, which would move the card on or check in to a neighbor. */
export const usableFix = (accuracy: number | null | undefined) => accuracy == null || accuracy <= 50;

/**
 * Moves to the next stop when the family is within 150 m of it and nearer it than the stop just passed, so on a
 * street of houses closer than 150 m the card moves on one house at a time.
 */
export function arrive(trip: Trip, here: LngLat): Trip {
  const next = trip.stops[trip.at];
  if (!next || meters(here, next) > ARRIVE_METERS) return trip;
  const passed = trip.stops[trip.at - 1];
  if (passed && meters(here, passed) < meters(here, next)) return trip;
  return { ...trip, at: trip.at + 1 };
}

/** "Next stop" by hand. */
export const skip = (trip: Trip): Trip => ({ ...trip, at: Math.min(trip.at + 1, trip.stops.length) });

/** "Previous stop": undoes a skipped stop or a double tap on Next stop. */
export const back = (trip: Trip): Trip => (trip.at > 0 ? { ...trip, at: trip.at - 1 } : trip);

/**
 * The display Lit and Dark check in to: the one nearest the phone within 150 m, wherever the card
 * has got to, so a report never lands on a neighbor. None without a location (a check-in needs one)
 * and never a street, which has no single display.
 */
export function checkStop(trip: Trip, here: LngLat | null): RouteStop | null {
  if (!here) return null;
  let best: RouteStop | null = null;
  for (const s of trip.stops) {
    if (s.kind === 'display' && meters(here, s) <= ARRIVE_METERS && (!best || meters(here, s) < meters(here, best))) best = s;
  }
  return best;
}

/** Where the family is coming from: their location, else the stop before, else the start. */
function comingFrom(trip: Trip, here: LngLat | null): LngLat | null {
  return here ?? trip.stops[trip.at - 1] ?? trip.start;
}

/** "About 4 min away", from the straight-line estimate; null when there is nothing to measure from. */
export function awayText(trip: Trip, here: LngLat | null): string | null {
  const next = trip.stops[trip.at];
  const from = comingFrom(trip, here);
  if (!next || !from) return null;
  const minutes = Math.max(1, Math.round(estimateSeconds(from, next, trip.travel) / 60));
  return `About ${minutes} min away`;
}

/** "Tune to 106.7 FM" for a display stop with a station. */
export const stationText = (trip: Trip, stop: RouteStop) => (stop.kind === 'display' ? fmText(trip.stations?.[stop.id] ?? null) : null);

/** The display ids to look up stations for. */
export const displayIds = (stops: RouteStop[]) => stops.filter((s) => s.kind === 'display').map((s) => s.id);

/** Station rows as the database returns them, keyed by display; displays with none are left out. */
export function stationMap(rows: { id: string; fm_station: string | null }[]): Record<string, string> {
  return Object.fromEntries(rows.filter((r) => r.fm_station?.trim()).map((r) => [r.id, r.fm_station!.trim()]));
}

const at = (p: LngLat) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

export type NavApp = { name: string; url: string };

/** Which maps apps the device can open: Android has no Apple Maps, and a computer has no Waze. */
export type Device = 'apple' | 'android' | 'computer';

/** The device from the platform, and on the web from the browser's user agent (an iPad says Macintosh with touch). */
export function deviceKind(os: string, userAgent = '', touchPoints = 0): Device {
  if (os === 'ios') return 'apple';
  if (os === 'android' || /Android/i.test(userAgent)) return 'android';
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'apple';
  return /Mobi/i.test(userAgent) ? 'android' : 'computer';
}

/** This phone or computer, read once: the app's platform, else the browser's. */
export const thisDevice: Device = deviceKind(
  Platform.OS,
  typeof navigator === 'undefined' ? '' : (navigator.userAgent ?? ''),
  typeof navigator === 'undefined' ? 0 : (navigator.maxTouchPoints ?? 0),
);

/** Directions to one point in the family's maps app; Waze only drives, and only on a phone. */
export function navApps(p: LngLat, travel: Travel, device: Device): NavApp[] {
  const google = new URL('https://www.google.com/maps/dir/');
  google.searchParams.set('api', '1');
  google.searchParams.set('destination', at(p));
  google.searchParams.set('travelmode', travel === 'walk' ? 'walking' : 'driving');
  const apps = [{ name: 'Google Maps', url: google.toString() }];
  if (device !== 'android') apps.push({ name: 'Apple Maps', url: appleUrl(p, travel) });
  if (travel === 'drive' && device !== 'computer') apps.push({ name: 'Waze', url: `https://waze.com/ul?ll=${at(p)}&navigate=yes` });
  return apps;
}
