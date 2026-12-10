import type { View } from '@/lib/mapView';
import { streetName } from '@/lib/streets';
import type { Pin } from '@/lib/types';

export type CityPage = {
  name: string;
  state: string;
  slug: string;
  display_count: number;
  lit_tonight: number;
  contest_count: number;
  bounds: [number, number, number, number];
  top: Pin[];
};

export type BestBlock = { id: number; name: string | null; display_count: number; lit_tonight: number; score: number; lng: number; lat: number };

/** "Hudson, WI" reads "Hudson"; the page already names the state. */
export const cityName = (city: string) => city.replace(/,\s*[A-Za-z]{2}\s*$/, '').trim();

// The same letters, in the same order, as the database's city_slug.
const ACCENTED = 'àáâäãåāçčèéêëēìíîïīñòóôöõøōšùúûüūýÿž';
const PLAIN = 'aaaaaaacceeeeeiiiiinooooooosuuuuuyyz';

/** Same as the database's city_slug: "Hudson, WI" is "hudson", "Saint Paul" and "St. Paul" are "st-paul". */
export function citySlug(city: string): string | null {
  const slug = [...cityName(city).toLowerCase()]
    .map((ch) => PLAIN[ACCENTED.indexOf(ch)] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^|-)saint(?=-|$)/g, '$1st')
    .replace(/^-+|-+$/g, '');
  return slug || null;
}

export function cityHref(state: string | null | undefined, slug: string | null | undefined): string | null {
  return state && slug ? `/${state.toLowerCase()}/${slug}` : null;
}

// Every state the database's zip_state can give.
const STATES = new Set(
  'AK AL AR AZ CA CO CT DC DE FL GA GU HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS MT NC ND NE NH NJ NM NV NY OH OK OR PA PR RI SC SD TN TX UT VA VI VT WA WI WV WY'.split(' '),
);

export function isCityPath(state: unknown, city: unknown): boolean {
  return typeof state === 'string' && STATES.has(state.toUpperCase()) && typeof city === 'string' && citySlug(city) !== null;
}

export const cityTitle = (name: string, state: string) => `Christmas lights in ${name}, ${state}`;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function cityLine(p: Pick<CityPage, 'display_count' | 'lit_tonight' | 'contest_count'>): string {
  return [
    count(p.display_count, 'display'),
    p.lit_tonight ? `${p.lit_tonight} lit tonight` : null,
    p.contest_count ? (p.contest_count === 1 ? '1 city contest entry' : `${p.contest_count} city contest entries`) : null,
  ].filter(Boolean).join(' · ');
}

export function awardLine(b: Pick<BestBlock, 'name' | 'display_count' | 'lit_tonight'>, city: string): string {
  return [streetName(b.name, city), count(b.display_count, 'display'), b.lit_tonight ? `${b.lit_tonight} lit tonight` : null]
    .filter(Boolean)
    .join(' · ');
}

const round = (n: number) => Number(n.toFixed(5));

/** The map view that fits a city's displays on a phone: between city level (10) and street level (15). */
export function cityView([minLng, minLat, maxLng, maxLat]: CityPage['bounds']): View {
  // A 390 px wide map shows 548 / 2^zoom degrees of longitude; latitude spans read about 1.5 times wider here.
  const span = Math.max(maxLng - minLng, (maxLat - minLat) * 1.5, 0.005) * 1.2;
  const zoom = Math.min(15, Math.max(10, Math.floor(Math.log2(548 / span))));
  return { lng: round((minLng + maxLng) / 2), lat: round((minLat + maxLat) / 2), zoom };
}
