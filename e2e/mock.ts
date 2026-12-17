import type { Page, Route } from '@playwright/test';

import type { DisplayDetail, Pin } from '../src/lib/types';

export const APP_PORT = 8090;
const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;
export const MOCK_SUPABASE = 'http://supabase.e2e.test';
export const MOCK_TILES = 'http://tiles.e2e.test';
export const MOCK_GEOCODER = 'http://geocoder.e2e.test';
const STORAGE_KEY = 'sb-supabase-auth-token';

export const USER_ID = '00000000-0000-4000-8000-000000000001';
export const CENTER = { lng: -93.2, lat: 44.97 };

export const PIN: Pin = {
  id: '10000000-0000-4000-8000-000000000001',
  slug: 'maple-street-lights',
  title: 'Maple Street Lights',
  lng: CENTER.lng,
  lat: CENTER.lat,
  lit_state: 'lit',
  confirmed: true,
  like_count: 4,
  thumb: null,
};

export const DETAIL: DisplayDetail = {
  ...PIN,
  description: 'Synced to 99.1 FM every half hour.',
  address: '123 Maple St',
  city: 'Minneapolis',
  zip: '55401',
  state: 'MN',
  city_slug: 'minneapolis',
  on_city_page: true,
  tags: ['drive_by', 'music_sync'],
  hours: null,
  lights_on: null,
  lights_off: null,
  fm_station: '99.1',
  status: 'live',
  comment_count: 0,
  owner_listed: false,
  claimable: true,
  is_demo: false,
  source: null,
  website: null,
  starts_on: null,
  ends_on: null,
  light_count: null,
  cost: null,
  mine: false,
  last_lit_at: null,
  liked: false,
  saved: false,
  following: false,
  owner: false,
  claim: null,
  poster: null,
  photos: [],
  comments: [],
};

type RpcError = { status: number; body: { code: string; message: string } };
type Rpc = object | null | ((args: Record<string, unknown>) => unknown);
/** Answers for any other Supabase path, such as `/auth/v1/signup` or `/rest/v1/likes`. */
export type PathMock = (method: string, body: Record<string, unknown> | null) => { status: number; json?: unknown };
export type Mocks = Record<string, Rpc>;

const NIGHT_STYLE = {
  version: 8,
  glyphs: `${MOCK_TILES}/fonts/{fontstack}/{range}.pbf`,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#0b1020' } }],
};

export function rpcError(status: number, message: string): RpcError {
  return { status, body: { code: 'P0001', message } };
}

function isError(v: unknown): v is RpcError {
  return typeof v === 'object' && v !== null && 'status' in v && 'body' in v;
}

/** A Photon answer: features or an HTTP status, given the query ('' for a reverse lookup) and the whole URL. */
export type Geocode = (query: string, url: URL) => object[] | number;

/** Every map page asks for the near-me lists; tests that do not care get empty ones. */
const QUIET: Mocks = { admin_words: [], popular_tours: [], nearby_displays: [], my_home: [], hot_streets_in_bbox: [], light_neighborhoods_in_bbox: [], hot_streets_near: [], trending_near: [] };

export const MAP_FILES = '/storage/v1/object/public/map';
/** Until a test serves them, the map files are missing, as before the first upload, so the map asks the database. */
const NO_MAP_FILES: Record<string, PathMock> = Object.fromEntries(
  ['status', 'pins-christmas', 'pins-halloween', 'pins-easter', 'pins-july4'].map((f) => [`${MAP_FILES}/${f}.json`, () => ({ status: 404 })]),
);

/** A season's pins file as the database writes it (`map_pins` in 0036_map_files.sql). */
export function pinsFile(pins: Pin[], at: number, more: { tags?: string[]; created?: number; owner?: boolean } = {}) {
  const created = more.created ?? Math.floor(at / 1000) - 30 * 24 * 3600;
  return { at, rows: pins.map((p) => [p.id, p.slug, p.title, p.lng, p.lat, p.lit_state, p.confirmed, p.like_count, p.thumb, more.tags ?? [], created, more.owner ?? false]) };
}

/** Answers every Supabase, map tile and geocoder request in the page; any other outside request fails the test. */
export async function mockBackend(page: Page, given: Mocks = {}, geocode: Geocode = () => [], paths: Record<string, PathMock> = {}) {
  const rpcs = { ...QUIET, ...given };
  // A signed-in planner lists the person's own tours.
  // The owner panel reads its listing's nightly times; unknown until a test says otherwise.
  const allPaths: Record<string, PathMock> = {
    '/rest/v1/tours': () => ({ status: 200, json: [] }),
    '/rest/v1/displays': () => ({ status: 200, json: { lights_on: null, lights_off: null } }),
    ...NO_MAP_FILES,
    ...paths,
  };
  const unmocked: string[] = [];
  // The Tonight card starts hidden ("Not tonight"), so a test run after 4 p.m. sees the same page; tonight.spec.ts shows it.
  await page.addInitScript(() => {
    const d = new Date();
    const night = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    window.localStorage.setItem('tonight-hidden', night);
  });
  // Registered first so the routes below take priority; this one only sees what they do not handle.
  await page.route('**', (route) => {
    if (route.request().url().startsWith(`${APP_ORIGIN}/`)) return route.fallback();
    unmocked.push(`${route.request().method()} ${route.request().url()}`);
    return route.abort('blockedbyclient');
  });
  await page.route(`${MOCK_TILES}/**`, (route) =>
    route.request().url().endsWith('/style.json') ? route.fulfill({ json: NIGHT_STYLE }) : route.fulfill({ status: 200, body: '' }),
  );
  await page.route(`${MOCK_GEOCODER}/**`, (route) => {
    const url = new URL(route.request().url());
    const answer = geocode(url.searchParams.get('q') ?? '', url);
    return typeof answer === 'number' ? route.fulfill({ status: answer, body: '' }) : route.fulfill({ json: { features: answer } });
  });
  await page.route(`${MOCK_SUPABASE}/**`, async (route: Route) => {
    const url = new URL(route.request().url());
    const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname)?.[1];
    if (rpc && rpc in rpcs) {
      const entry = rpcs[rpc];
      const value = typeof entry === 'function' ? entry(route.request().postDataJSON() ?? {}) : entry;
      return isError(value) ? route.fulfill({ status: value.status, json: value.body }) : route.fulfill({ json: value });
    }
    if (url.pathname === '/auth/v1/otp') return route.fulfill({ json: {} });
    const path = allPaths[url.pathname];
    if (path) {
      const answer = path(route.request().method(), route.request().postDataJSON() ?? null);
      return answer.json === undefined ? route.fulfill({ status: answer.status, body: '' }) : route.fulfill({ status: answer.status, json: answer.json });
    }
    unmocked.push(`${route.request().method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: `not mocked: ${url.pathname}` } });
  });
  return unmocked;
}

const OSRM = 'https://router.project-osrm.org';

/** The public OSRM server: every pair 2 minutes apart, and a straight road path between the points. */
export async function mockRouting(page: Page, { fail = false } = {}) {
  const calls: string[] = [];
  await page.route(`${OSRM}/**`, (route) => {
    const url = new URL(route.request().url());
    calls.push(url.pathname.split('/')[1]);
    if (fail) return route.fulfill({ status: 503, body: '' });
    const points = url.pathname.split('/').pop()!.split(';').map((p) => p.split(',').map(Number));
    if (url.pathname.startsWith('/table/')) {
      return route.fulfill({ json: { code: 'Ok', durations: points.map((_, i) => points.map((__, j) => (i === j ? 0 : 120))) } });
    }
    return route.fulfill({ json: { code: 'Ok', routes: [{ duration: 1500, distance: 9800, geometry: { type: 'LineString', coordinates: points } }] } });
  });
  return calls;
}

function fakeJwt(exp: number, sub: string, anonymous: boolean) {
  const part = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub, role: 'authenticated', aud: 'authenticated', exp, is_anonymous: anonymous })}.sig`;
}

export const ANON_ID = '00000000-0000-4000-8000-0000000000a0';

/** A session as Supabase Auth returns it; anonymous ones have no email. */
export function fakeSession(anonymous = false) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const id = anonymous ? ANON_ID : USER_ID;
  return {
    access_token: fakeJwt(exp, id, anonymous),
    refresh_token: 'e2e-refresh',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    user: {
      id, aud: 'authenticated', role: 'authenticated', is_anonymous: anonymous,
      ...(anonymous ? {} : { email: 'family@example.com' }),
      app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z',
    },
  };
}

/** Clicks the map's center, or `dx` pixels to its right: on phones the middle of the part above the bottom sheet, where the map keeps its center. */
export async function clickMapCenter(page: Page, dx = 0) {
  const map = await page.locator('canvas.maplibregl-canvas').boundingBox();
  if (!map) throw new Error('map canvas not rendered');
  const sheetLocator = page.getByTestId('sheet');
  const sheet = (await sheetLocator.count()) ? await sheetLocator.boundingBox() : null;
  const bottom = sheet ? sheet.y : map.y + map.height;
  await page.mouse.click(map.x + map.width / 2 + dx, map.y + (bottom - map.y) / 2);
}

/** Starts the page with a stored session, as if the user had followed their email link. */
export async function signIn(page: Page, anonymous = false) {
  const session = fakeSession(anonymous);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [STORAGE_KEY, JSON.stringify(session)]);
}
