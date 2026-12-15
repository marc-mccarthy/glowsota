import { useEffect, useState } from 'react';

import type { LngLat } from '@/lib/geocoder';
import { roundPoint } from '@/lib/near';
import { DEFAULT_OFF } from '@/lib/nightly';
import { milesToMeters, type PlannedRoute, type RouteRequest, type Settings } from '@/lib/route';
import { meters } from '@/lib/router';

/** The card shows from 4 p.m. local time. */
export const EVENING_HOUR = 16;
/** Below this wind chill (°F) the card says so and offers only driving. */
export const COLD = -10;
export const NEAR_MILES = 5;
export const WIDER_MILES = 10;

export const isEvening = (now: Date) => now.getHours() >= EVENING_HOUR;

/** Whether it is evening, changing on its own at 4 p.m. and at midnight, so a map left open shows the card on time. */
export function useEvening(): boolean {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const next = new Date(now);
    next.setHours(isEvening(now) ? 24 : EVENING_HOUR, 0, 0, 0);
    // A new Date each time, so a timer that fires a moment early still sets the next one.
    const timer = setTimeout(() => setNow(new Date()), next.getTime() - now.getTime() + 100);
    return () => clearTimeout(timer);
  }, [now]);
  return isEvening(now);
}

export const isCold = (chill: number | null | undefined) => typeof chill === 'number' && chill < COLD;

/** The planner's choices behind the card: a 60-minute drive for the most lights. */
export function tonightSettings(located: boolean, miles: number): Settings {
  return { where: located ? 'me' : 'place', goal: 'lights', minutes: 60, travel: 'drive', miles, detour: 1 };
}

/**
 * Tonight's route: from the family's location (the map center when it is refused), back to the
 * same point. The start is rounded to about 100 m, so the map moving a little never plans again.
 */
export function tonightRequest(start: LngLat, located: boolean, miles: number): RouteRequest {
  const at = roundPoint(start);
  const set = tonightSettings(located, miles);
  return {
    where: set.where, goal: set.goal, minutes: set.minutes, travel: set.travel, start: at, finish: at,
    area: { type: 'Point', coordinates: [at.lng, at.lat] }, meters: milesToMeters(miles), tonight: true,
  };
}

const FOLLOW_METERS = 1609;

/** Without location the card plans around the map center, and plans again only once the map settles a mile away. */
export function followCenter(start: LngLat | null, center: LngLat): LngLat {
  return start && meters(start, center) < FOLLOW_METERS ? start : center;
}

/** A plan opened from the card keeps tonight's rules and, as the card's own route does, comes back to its start. */
export function asTonight(req: RouteRequest): RouteRequest {
  return { ...req, tonight: true, finish: req.finish ?? req.start };
}

/** "8:15 pm". */
export function clock(d: Date): string {
  const h = d.getHours() % 12 || 12;
  return `${h}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
}

// A plan kept from before dusk stops saying "Leave at" once that time has passed.
const waitUntil = (route: PlannedRoute, now: Date) => (route.leave && route.leave > now.getTime() ? route.leave : null);

/** "52-minute drive · 28 displays · home by 8:15 pm", led by "Leave at 5:05 pm" before dusk; "about" when estimated. */
export function tonightLine(route: PlannedRoute, now: Date, located: boolean): string {
  const minutes = Math.max(1, Math.round(route.seconds / 60));
  const wait = waitUntil(route, now);
  const back = clock(new Date((wait ?? now.getTime()) + route.seconds * 1000));
  const displays = `${route.displays} ${route.displays === 1 ? 'display' : 'displays'}`;
  const leave = wait ? [`Leave at ${clock(new Date(wait))}`] : [];
  const about = route.estimated ? 'about ' : '';
  const line = [...leave, `${about && 'about a '}${minutes}-minute drive`, displays, `${located ? 'home' : 'back'} by ${about}${back}`].join(' · ');
  return line[0].toUpperCase() + line.slice(1);
}

/** The card's line when nothing near is confirmed lit; after 10 p.m. more are unlikely to come on. */
export function emptyLine(now: Date): string {
  const late = now.getHours() * 60 + now.getMinutes() >= DEFAULT_OFF;
  return `Nothing confirmed lit near you ${late ? '' : 'yet '}tonight.`;
}

/** The planner's line for a tonight route planned before dusk. */
export function leaveNote(route: PlannedRoute, now: Date): string | null {
  const wait = waitUntil(route, now);
  return wait ? `Leave at ${clock(new Date(wait))}, as the lights come on.` : null;
}

/** "It feels like −14 °F out: a night to see the lights from the car." */
export function coldLine(chill: number): string {
  return `It feels like ${Math.round(chill).toString().replace('-', '−')} °F out: a night to see the lights from the car.`;
}

/** The device key that hides the card for one night. */
export const HIDDEN_KEY = 'tonight-hidden';

/** The local date, "2026-12-20", that "Not tonight" hides the card for. */
export function nightOf(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
