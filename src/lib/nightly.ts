import type { LngLat } from '@/lib/geocoder';

const DAY = 1440;
/** Lights with unknown hours count as off at 10 p.m. */
export const DEFAULT_OFF = 22 * 60;
// When the sun can't be placed (far north in winter), lights are on from 5 p.m.
const FALLBACK_DUSK = 17 * 60;
const rad = Math.PI / 180;

/**
 * Civil dusk (the sun 6° below the horizon), in minutes after local midnight, from the sunset
 * formula in the US Naval Observatory's Almanac for Computers. `offset` is the local time's minutes
 * east of UTC.
 */
export function duskMinutes(day: Date, at: LngLat, offset = -day.getTimezoneOffset()): number {
  const n = Math.round((Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) - Date.UTC(day.getFullYear(), 0, 0)) / 86_400_000);
  const lngHour = at.lng / 15;
  const t = n + (18 - lngHour) / 24;
  const m = 0.9856 * t - 3.289;
  const l = (m + 1.916 * Math.sin(m * rad) + 0.02 * Math.sin(2 * m * rad) + 282.634 + 360) % 360;
  let ra = (Math.atan(0.91764 * Math.tan(l * rad)) / rad + 360) % 360;
  ra = (ra + Math.floor(l / 90) * 90 - Math.floor(ra / 90) * 90) / 15;
  const sinDec = 0.39782 * Math.sin(l * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(96 * rad) - sinDec * Math.sin(at.lat * rad)) / (cosDec * Math.cos(at.lat * rad));
  if (cosH > 1 || cosH < -1) return FALLBACK_DUSK;
  const h = Math.acos(cosH) / rad / 15;
  const ut = (((h + ra - 0.06571 * t - 6.622 - lngHour) % 24) + 24) % 24;
  return Math.round((((ut * 60 + offset) % DAY) + DAY) % DAY);
}

/** "17:30" to minutes after midnight. */
export function clockMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Whether lights are on at a moment, `at` minutes after midnight. Unknown times count as dusk to
 * 10 p.m.; an off time at or before the on time is after midnight.
 */
export function isOn(times: { lights_on?: string | null; lights_off?: string | null }, at: number, dusk: number): boolean {
  const on = times.lights_on ? clockMinutes(times.lights_on) : dusk;
  let off = times.lights_off ? clockMinutes(times.lights_off) : DEFAULT_OFF;
  if (off <= on) off += DAY;
  const t = ((at % DAY) + DAY) % DAY;
  return (t >= on && t <= off) || (t + DAY >= on && t + DAY <= off);
}

/** Minutes after local midnight. */
export const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;

export type Times = { on: string | null; off: string | null };

// "All night" is stored as 7 a.m., so the after-midnight rule keeps it lit until morning.
const ALL_NIGHT = '07:00';

/** The choices in the add form and owner panel; null is "not known", counted as dusk to 10 p.m. */
export const ON_TIMES: { value: string | null; label: string }[] = [
  { value: null, label: 'At dusk' }, { value: '16:00', label: '4 pm' }, { value: '16:30', label: '4:30 pm' },
  { value: '17:00', label: '5 pm' }, { value: '17:30', label: '5:30 pm' }, { value: '18:00', label: '6 pm' },
  { value: '19:00', label: '7 pm' },
];
export const OFF_TIMES: { value: string | null; label: string }[] = [
  { value: null, label: 'Not sure' }, { value: '20:00', label: '8 pm' }, { value: '21:00', label: '9 pm' },
  { value: '22:00', label: '10 pm' }, { value: '23:00', label: '11 pm' }, { value: '00:00', label: 'Midnight' },
  { value: '01:00', label: '1 am' }, { value: ALL_NIGHT, label: 'All night' },
];

/** "17:30" as "5:30 pm", and "00:00" as "midnight". */
function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (h === 0 && m === 0) return 'midnight';
  const hour = h % 12 || 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

/** The nightly times for the display page, such as "5 pm to midnight"; null when neither is set. */
export function timesLine({ on, off }: Times): string | null {
  if (!on && !off) return null;
  if (!off) return `From ${clockLabel(on!)}`;
  const start = on ? clockLabel(on) : 'Dusk';
  return off === ALL_NIGHT ? `${start} until morning` : `${start} to ${clockLabel(off)}`;
}

/** The database's "17:30:00" as "17:30". */
export const shortTime = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);
