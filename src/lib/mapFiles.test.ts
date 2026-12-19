import type { Session } from '@supabase/supabase-js';

import { NO_FILTERS } from './filters';
import { fetchMapFile, filePins, filesServe, freshOf, livePins, MAX_PINS, mapFileUrl, type PinsFile, STALE_MS, type StatusFile } from './mapFiles';
import type { DisplayDetail, Pin } from './types';

const NOW = Date.UTC(2026, 11, 10, 3);
const DAY = 24 * 3600;
const BOX = { minLng: -94, minLat: 44, maxLng: -93, maxLat: 45 };
type Row = NonNullable<PinsFile['rows']>[number];

function row(id: string, over: Partial<{ lng: number; lat: number; lit: Pin['lit_state']; thumb: string | null; tags: string[]; ageDays: number; owner: boolean; stars: number }> = {}): Row {
  const o = { lng: -93.5, lat: 44.5, lit: 'unknown' as const, thumb: null, tags: [], ageDays: 30, owner: false, stars: 0, ...over };
  return [id, `${id}-slug`, `Title ${id}`, o.lng, o.lat, o.lit, true, o.stars, o.thumb, o.tags, NOW / 1000 - o.ageDays * DAY, o.owner];
}

function pin(id: string, lit: Pin['lit_state'] = 'unknown', stars = 0): Pin {
  return { id, slug: `${id}-slug`, title: `Title ${id}`, lng: -93.5, lat: 44.5, lit_state: lit, confirmed: true, like_count: stars, thumb: null };
}

const session = (anonymous: boolean) => ({ user: { is_anonymous: anonymous } }) as Session;

describe('which visitors read the map files', () => {
  test('signed-out and anonymous visitors do; email accounts and the loading session do not', () => {
    expect(filesServe(null, NO_FILTERS)).toBe(true);
    expect(filesServe(session(true), NO_FILTERS)).toBe(true);
    expect(filesServe(session(false), NO_FILTERS)).toBe(false);
    expect(filesServe(undefined, NO_FILTERS)).toBe(false);
  });

  test('top rated asks the database, which knows the score', () => {
    expect(filesServe(null, { ...NO_FILTERS, flags: ['top'] })).toBe(false);
    expect(filesServe(null, { ...NO_FILTERS, flags: ['lit', 'photos'] })).toBe(true);
  });
});

describe('reading a file', () => {
  test('files live in the public map bucket', () => {
    expect(mapFileUrl('status.json', 'https://ref.supabase.co')).toBe('https://ref.supabase.co/storage/v1/object/public/map/status.json');
  });

  test("files come from the app's own Supabase, or the same site when none is set", () => {
    const before = process.env.EXPO_PUBLIC_SUPABASE_URL;
    try {
      process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://ref.supabase.co';
      expect(mapFileUrl('status.json')).toBe('https://ref.supabase.co/storage/v1/object/public/map/status.json');
      delete process.env.EXPO_PUBLIC_SUPABASE_URL;
      expect(mapFileUrl('status.json')).toBe('/storage/v1/object/public/map/status.json');
    } finally {
      if (before === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
      else process.env.EXPO_PUBLIC_SUPABASE_URL = before;
    }
  });

  test('a missing file is an error, so the map asks the database', async () => {
    const get = jest.fn(async () => ({ ok: false, status: 404, json: async () => null }));
    await expect(fetchMapFile('pins-christmas.json', get)).rejects.toThrow('answered 404');
  });

  test('a file is read as JSON', async () => {
    const get = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ at: NOW - 60_000, lit: [], dark: [] }) }));
    await expect(fetchMapFile<StatusFile>('status.json', get, () => NOW)).resolves.toEqual({ at: NOW - 60_000, lit: [], dark: [] });
    expect(get).toHaveBeenCalledWith(expect.stringMatching(/\/map\/status\.json$/), { cache: 'no-cache' });
  });

  test('a file 10 minutes old is an error, so stopped uploads never leave families with old news', async () => {
    const get = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ at: NOW - STALE_MS, rows: [] }) }));
    await expect(fetchMapFile<PinsFile>('pins-christmas.json', get, () => NOW)).rejects.toThrow('out of date');
  });
});

describe('pins from the file', () => {
  test('a row becomes a pin, and only pins in view are kept', () => {
    const pins = filePins([row('a', { thumb: 't.jpg', stars: 3 }), row('out', { lng: -92.5 }), row('north', { lat: 45.2 })], BOX, NO_FILTERS, NOW);
    expect(pins).toEqual([{ ...pin('a', 'unknown', 3), thumb: 't.jpg' }]);
    expect(filePins([row('west', { lng: -94.5 }), row('south', { lat: 43.8 })], BOX, NO_FILTERS, NOW)).toEqual([]);
  });

  test('a pin on the edge of the view is kept', () => {
    const edges = [row('w', { lng: -94 }), row('e', { lng: -93 }), row('s', { lat: 44 }), row('n', { lat: 45 })];
    expect(filePins(edges, BOX, NO_FILTERS, NOW).map((p) => p.id)).toEqual(['w', 'e', 's', 'n']);
  });

  test('new means posted less than 7 days ago', () => {
    const rows = [row('week', { ageDays: 7 }), row('almost', { ageDays: 6.99 })];
    expect(filePins(rows, BOX, { ...NO_FILTERS, flags: ['new'] }, NOW).map((p) => p.id)).toEqual(['almost']);
  });

  test('tags, photos, new and owner-listed filters match the database call', () => {
    const rows = [
      row('tagged', { tags: ['drive_by', 'music_sync'] }),
      row('one-tag', { tags: ['drive_by'] }),
      row('photo', { thumb: 'p.jpg' }),
      row('new', { ageDays: 2 }),
      row('owner', { owner: true }),
    ];
    const ids = (f: Partial<typeof NO_FILTERS>) => filePins(rows, BOX, { ...NO_FILTERS, ...f }, NOW).map((p) => p.id);
    expect(ids({ tags: ['drive_by', 'music_sync'] })).toEqual(['tagged']);
    expect(ids({ flags: ['photos'] })).toEqual(['photo']);
    expect(ids({ flags: ['new'] })).toEqual(['new']);
    expect(ids({ flags: ['owner'] })).toEqual(['owner']);
    expect(ids({ flags: ['lit'] })).toHaveLength(5);
  });
});

describe('the newest lit state', () => {
  const status: StatusFile = { at: 2000, lit: ['b'], dark: ['a'] };

  test('a newer status file sets every pin, and a pin it does not name is not checked tonight', () => {
    const pins = livePins([pin('a', 'lit'), pin('b'), pin('c', 'dark')], 1000, status, {}, false);
    expect(pins.map((p) => [p.id, p.lit_state])).toEqual([['a', 'dark'], ['b', 'lit'], ['c', 'unknown']]);
  });

  test('an older status file never undoes newer pins', () => {
    const pins = livePins([pin('a', 'lit'), pin('b')], 3000, status, {}, false);
    expect(pins.map((p) => p.lit_state)).toEqual(['lit', 'unknown']);
    expect(livePins([pin('a', 'lit'), pin('b')], 2000, status, {}, false).map((p) => p.lit_state)).toEqual(['lit', 'unknown']);
  });

  test("a display's own fresh state wins until a newer file has it, so a visitor's check-in and star show at once", () => {
    const fresh = { id: 'a', lit_state: 'lit' as const, confirmed: true, like_count: 5, at: 2500 };
    const pins = livePins([pin('a'), pin('b')], 1000, status, { a: fresh }, false);
    expect(pins[0]).toMatchObject({ id: 'a', lit_state: 'lit', like_count: 5 });
    expect(pins[1]).toMatchObject({ id: 'b', lit_state: 'lit', like_count: 0 });
    expect(livePins([pin('a')], 1000, status, { a: { ...fresh, at: 1500 } }, false)[0].lit_state).toBe('dark');
    expect(livePins([pin('a')], 1000, status, { a: { ...fresh, at: 2000 } }, false)[0].lit_state).toBe('dark');
  });

  test('a pin lit by the newer news is no longer faded, as a lit check-in confirms the season', () => {
    const faded = { ...pin('b'), confirmed: false };
    expect(livePins([faded], 1000, status, {}, false)[0]).toMatchObject({ lit_state: 'lit', confirmed: true });
    const own = { id: 'b', lit_state: 'unknown' as const, confirmed: true, like_count: 0, at: 2500 };
    expect(livePins([faded], 1000, undefined, { b: own }, false)[0]).toMatchObject({ lit_state: 'unknown', confirmed: true });
    expect(livePins([{ ...pin('a'), confirmed: false }], 1000, status, {}, false)[0].confirmed).toBe(false);
    expect(livePins([{ ...pin('b', 'lit'), confirmed: false }], 1000, status, {}, false)[0]).toMatchObject({ lit_state: 'lit', confirmed: false });
  });

  test('lit tonight keeps only pins lit as of the newest news', () => {
    const pins = livePins([pin('a', 'lit'), pin('b'), pin('c', 'lit')], 1000, status, {}, true);
    expect(pins.map((p) => p.id)).toEqual(['b']);
  });

  test('the map draws at most 2,000 pins, as the database call does', () => {
    const many = Array.from({ length: MAX_PINS + 5 }, (_, i) => pin(String(i)));
    expect(livePins(many, 1000, undefined, {}, false)).toHaveLength(MAX_PINS);
  });
});

describe("a display's own state", () => {
  const detail = { id: 'a', lit_state: 'lit', confirmed: true, like_count: 3 } as DisplayDetail;

  test("is dated by the server's clock, so a phone clock minutes off cannot hide a newer file", () => {
    expect(freshOf({ ...detail, as_of: 2000 }, 9_000_000)).toEqual({ id: 'a', lit_state: 'lit', confirmed: true, like_count: 3, at: 2000 });
  });

  test('falls back to when it was fetched when the database gives no time', () => {
    expect(freshOf(detail, 1500).at).toBe(1500);
  });
});
