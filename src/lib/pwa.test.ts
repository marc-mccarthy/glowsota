import { registerServiceWorker, serviceWorkerUrl, tileOrigin } from './pwa';

type Req = { method: string; url: string; mode: string };
type Sw = {
  routeFor(r: Req, scope: string, tiles: string | null): string | null;
  shellAssets(html: string): string[];
  bundleFiles(js: string): string[];
  freshOrKept(fetching: Promise<Answer>, kept: Promise<Answer | undefined>, slowMs: number): Promise<Answer>;
  trim(cache: { keys(): Promise<{ url: string }[]>; delete(k: { url: string }): Promise<boolean> }, max: number, keep?: string[]): Promise<void>;
  remember(cacheName: string, request: string, response: { ok: boolean; headers: Map<string, string> }): Promise<void>;
  addMissing(cache: Awaited<ReturnType<ReturnType<typeof fakeCaches>['open']>>, paths: string[]): Promise<void>;
  TILE_ORIGIN: string | null;
};

type FakeCache = { urls: string[] };
type Answer = { ok: boolean; body: string };

/** A Cache Storage stand-in that keeps entries in the order they were put, as the real one does. */
function fakeCaches(stores: Record<string, FakeCache>) {
  return {
    open: async (name: string) => {
      const store = (stores[name] ??= { urls: [] });
      return {
        keys: async () => store.urls.map((url) => ({ url })),
        delete: async (k: string | { url: string }) => {
          const url = typeof k === 'string' ? k : k.url;
          const had = store.urls.includes(url);
          store.urls = store.urls.filter((u) => u !== url);
          return had;
        },
        put: async (k: string) => {
          store.urls.push(k);
        },
        match: async (k: string) => (store.urls.includes(k) ? {} : undefined),
      };
    },
  };
}

type FakeResponse = { ok: boolean; status: number; headers: Map<string, string> };

function loadWorker(
  href = 'https://lit.example/sw.js?tiles=https%3A%2F%2Ftiles.openfreemap.org',
  caches?: ReturnType<typeof fakeCaches>,
  fetch?: (path: string) => Promise<FakeResponse>,
): Sw {
  // Loaded this way because the app's type settings leave out Node's own types.
  const { readFileSync } = jest.requireActual('node:fs');
  const { dirname, join } = jest.requireActual('node:path');
  const { runInNewContext } = jest.requireActual('node:vm');
  const src = readFileSync(join(dirname(expect.getState().testPath), '../../public/sw.js'), 'utf8');
  return runInNewContext(`${src}\n;({ routeFor, shellAssets, bundleFiles, freshOrKept, trim, remember, addMissing, TILE_ORIGIN })`, {
    self: { location: { href } },
    caches,
    fetch,
    URL,
    setTimeout,
    clearTimeout,
  });
}

const APP = 'https://lit.example';
const TILES = 'https://tiles.openfreemap.org';
const get = (url: string, mode = 'cors'): Req => ({ method: 'GET', url, mode });

describe('service worker routes', () => {
  const sw = loadWorker();

  test('reads the tile host from its own URL', () => {
    expect(sw.TILE_ORIGIN).toBe(TILES);
    expect(loadWorker('https://lit.example/sw.js').TILE_ORIGIN).toBeNull();
  });

  test('every page of the app is answered from the one cached shell when offline', () => {
    expect(sw.routeFor(get(`${APP}/d/maple-lights`, 'navigate'), APP, TILES)).toBe('page');
    expect(sw.routeFor(get(`${APP}/`, 'navigate'), APP, TILES)).toBe('page');
  });

  test('hashed app files are cache-first, other files of the site are network-first', () => {
    expect(sw.routeFor(get(`${APP}/_expo/static/js/web/entry-abc.js`), APP, TILES)).toBe('static');
    expect(sw.routeFor(get(`${APP}/maplibre-gl-worker.mjs`), APP, TILES)).toBe('same-origin');
    expect(sw.routeFor(get(`${APP}/sw.js`), APP, TILES)).toBeNull();
  });

  test('map tiles from the style host are kept for the recent map area', () => {
    expect(sw.routeFor(get(`${TILES}/planet/20261201/14/3950/5890.pbf`), APP, TILES)).toBe('tiles');
    expect(sw.routeFor(get(`${TILES}/fonts/Noto/0-255.pbf`), APP, null)).toBeNull();
  });

  test('data, sign-in, routing and search calls and any write always go to the network untouched', () => {
    expect(sw.routeFor(get('https://abc.supabase.co/rest/v1/rpc/displays_in_bbox'), APP, TILES)).toBeNull();
    expect(sw.routeFor(get('https://router.project-osrm.org/route/v1/driving/1,2;3,4'), APP, TILES)).toBeNull();
    expect(sw.routeFor(get('https://photon.komoot.io/api?q=x'), APP, TILES)).toBeNull();
    expect(sw.routeFor({ method: 'POST', url: `${APP}/`, mode: 'navigate' }, APP, TILES)).toBeNull();
    expect(sw.routeFor({ method: 'POST', url: `${TILES}/x`, mode: 'cors' }, APP, TILES)).toBeNull();
  });

  test('the shell precache takes the site files the page links to and nothing from other hosts', () => {
    const html =
      '<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/favicon.ico">' +
      '<script src="/_expo/static/js/web/entry-abc.js" defer></script><a href="https://x.test/a">x</a><img src="//cdn.test/b.png">';
    expect(sw.shellAssets(html)).toEqual(['/manifest.webmanifest', '/favicon.ico', '/_expo/static/js/web/entry-abc.js']);
  });

  test('a file the page names twice (preload and stylesheet) is precached once, as the cache refuses duplicates', () => {
    const html = '<link rel="preload" href="/_expo/static/css/a.css" as="style"><link rel="stylesheet" href="/_expo/static/css/a.css">';
    expect(sw.shellAssets(html)).toEqual(['/_expo/static/css/a.css']);
  });

  test('the screens a bundle loads later are found, so every screen opens offline', () => {
    const js = 'x={"./about.tsx":"/_expo/static/js/web/about-f47b.js","./[city].tsx":"/_expo/static/js/web/[city]-d69e.js"};' +
      'y="/_expo/static/js/web/about-f47b.js";z="/maplibre-gl-worker.mjs";w="https://cdn.test/_expo/static/x.js"';
    expect(sw.bundleFiles(js)).toEqual(['/_expo/static/js/web/about-f47b.js', '/_expo/static/js/web/[city]-d69e.js']);
  });

  describe('a weak signal', () => {
    const fresh = { ok: true, body: 'fresh' };
    const kept = { ok: true, body: 'kept' };
    const later = (value: Answer, ms: number) => new Promise<Answer>((resolve) => setTimeout(() => resolve(value), ms));
    const never = () => new Promise<Answer>(() => {});
    const down = () => Promise.reject(new Error('offline'));

    test('a quick network answer wins over the kept copy', async () => {
      expect(await sw.freshOrKept(later(fresh, 1), Promise.resolve(kept), 50)).toBe(fresh);
    });

    test('a hanging network gives way to the kept copy after the wait', async () => {
      expect(await sw.freshOrKept(never(), Promise.resolve(kept), 10)).toBe(kept);
    });

    test('no network answers with the kept copy at once', async () => {
      expect(await sw.freshOrKept(down(), Promise.resolve(kept), 10_000)).toBe(kept);
    });

    test('a quick server error never wins over a good kept copy', async () => {
      expect(await sw.freshOrKept(later({ ok: false, body: '503' }, 1), Promise.resolve(kept), 10_000)).toBe(kept);
    });

    test('with nothing kept, a slow network is still waited for, and a failure still fails', async () => {
      expect(await sw.freshOrKept(later(fresh, 30), Promise.resolve(undefined), 1)).toBe(fresh);
      const error = { ok: false, body: '503' };
      expect(await sw.freshOrKept(later(error, 1), Promise.resolve(undefined), 50)).toBe(error);
      await expect(sw.freshOrKept(down(), Promise.resolve(undefined), 1)).rejects.toThrow('offline');
    });
  });

  describe('downloading the shell files', () => {
    const js = { ok: true, status: 200, headers: new Map([['content-type', 'application/javascript']]) };
    const fallback = { ok: true, status: 200, headers: new Map([['content-type', 'text/html; charset=utf-8']]) };

    test('only the missing files are fetched and kept', async () => {
      const stores = { 'shell-v1': { urls: ['/_expo/static/js/web/a.js'] } };
      const fetched: string[] = [];
      const worker = loadWorker(undefined, fakeCaches(stores), async (path) => (fetched.push(path), js));
      const cache = await fakeCaches(stores).open('shell-v1');
      await worker.addMissing(cache, ['/_expo/static/js/web/a.js', '/_expo/static/js/web/b.js', '/_expo/static/js/web/b.js']);
      expect(fetched).toEqual(['/_expo/static/js/web/b.js']);
      expect(stores['shell-v1'].urls).toEqual(['/_expo/static/js/web/a.js', '/_expo/static/js/web/b.js']);
    });

    test('a file gone after a new deploy, answered by the site page, is never kept and fails the step', async () => {
      const stores: Record<string, FakeCache> = {};
      const worker = loadWorker(undefined, fakeCaches(stores), async (path) => (path.endsWith('old.js') ? fallback : js));
      const cache = await fakeCaches(stores).open('shell-v1');
      await expect(worker.addMissing(cache, ['/_expo/static/js/web/new.js', '/_expo/static/js/web/old.js'])).rejects.toThrow('/_expo/static/js/web/old.js');
      expect(stores['shell-v1'].urls).not.toContain('/_expo/static/js/web/old.js');
    });

    test('a missing file that answers with an error fails the step', async () => {
      const stores: Record<string, FakeCache> = {};
      const worker = loadWorker(undefined, fakeCaches(stores), async () => ({ ok: false, status: 404, headers: new Map() }));
      const cache = await fakeCaches(stores).open('shell-v1');
      await expect(worker.addMissing(cache, ['/_expo/static/js/web/gone.js'])).rejects.toThrow('404');
      expect(stores['shell-v1'].urls).toEqual([]);
    });
  });

  test('trimming drops the oldest entries and keeps the newest', async () => {
    const keys = ['a', 'b', 'c', 'd', 'e'].map((k) => ({ url: `${APP}/${k}` }));
    const deleted: string[] = [];
    const cache = { keys: async () => keys, delete: async (k: { url: string }) => (deleted.push(k.url.slice(APP.length + 1)), true) };
    await sw.trim(cache, 3);
    expect(deleted).toEqual(['a', 'b']);
    deleted.length = 0;
    await sw.trim(cache, 10);
    expect(deleted).toEqual([]);
  });

  test('everyday loads never trim the shell, so a full cache cannot lose the current release\'s files', async () => {
    const stores = { 'shell-v1': { urls: ['/', '/_expo/static/js/web/__expo-metro-runtime-old-hash.js', ...Array.from({ length: 250 }, (_, i) => `/assets/${i}.png`)] } };
    const worker = loadWorker(undefined, fakeCaches(stores));
    await worker.remember('shell-v1', '/assets/new.png', { ok: true, headers: new Map([['content-type', 'image/png']]) });
    expect(stores['shell-v1'].urls).toHaveLength(253);
    expect(stores['shell-v1'].urls.slice(0, 2)).toEqual(['/', '/_expo/static/js/web/__expo-metro-runtime-old-hash.js']);
  });

  test('the tile cache keeps the 600 most recent tiles, and no page stands in for a file', async () => {
    const stores = { 'tiles-v1': { urls: Array.from({ length: 600 }, (_, i) => `${TILES}/t/${i}.pbf`) } };
    const worker = loadWorker(undefined, fakeCaches(stores));
    await worker.remember('tiles-v1', `${TILES}/t/new.pbf`, { ok: true, headers: new Map([['content-type', 'application/x-protobuf']]) });
    expect(stores['tiles-v1'].urls).toHaveLength(600);
    expect(stores['tiles-v1'].urls[0]).toBe(`${TILES}/t/1.pbf`);
    expect(stores['tiles-v1'].urls.at(-1)).toBe(`${TILES}/t/new.pbf`);
    await worker.remember('tiles-v1', `${TILES}/t/html.pbf`, { ok: true, headers: new Map([['content-type', 'text/html; charset=utf-8']]) });
    await worker.remember('tiles-v1', `${TILES}/t/missing.pbf`, { ok: false, headers: new Map() });
    expect(stores['tiles-v1'].urls.at(-1)).toBe(`${TILES}/t/new.pbf`);
  });

  test('trimming never drops the page or the files of the current release, however old', async () => {
    const keys = ['/', 'old1', 'entry', 'old2', 'e'].map((k) => ({ url: k === '/' ? `${APP}/` : `${APP}/${k}` }));
    const deleted: string[] = [];
    const cache = { keys: async () => keys, delete: async (k: { url: string }) => (deleted.push(k.url.slice(APP.length + 1)), true) };
    await sw.trim(cache, 3, ['/', '/entry']);
    expect(deleted).toEqual(['old1', 'old2']);
  });
});

const PAGE = 'https://lit.example/d/x';
const OFM = 'https://tiles.openfreemap.org';
const noStyle = () => Promise.resolve({ sources: {} });

describe('registering the service worker', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete (globalThis as { fetch?: unknown }).fetch;
  });

  test('the worker URL names only the tile host', () => {
    expect(serviceWorkerUrl(OFM)).toBe('/sw.js?tiles=https%3A%2F%2Ftiles.openfreemap.org');
  });

  test('the tile host is read from a style served by the site itself', () => {
    const style = { glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`, sources: { base: { type: 'vector', url: 'https://tiles.example/planet' } } };
    expect(tileOrigin(style, '/map-style.json', PAGE)).toBe('https://tiles.example');
    expect(tileOrigin({ sources: { base: { tiles: ['https://t2.example/{z}/{x}/{y}.pbf'] } } }, '/map-style.json', PAGE)).toBe('https://t2.example');
    expect(tileOrigin({ sources: {}, glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf` }, '/map-style.json', PAGE)).toBe(OFM);
    expect(tileOrigin({ sources: { m: { url: 'mapbox://x' } }, sprite: `${OFM}/sprites/ofm` }, '/map-style.json', PAGE)).toBe(OFM);
  });

  test('with no readable style the tile host falls back to the style URL host', () => {
    expect(tileOrigin(null, 'https://style.example/s.json', PAGE)).toBe('https://style.example');
    expect(tileOrigin({ sources: {} }, '/map-style.json', PAGE)).toBe('https://lit.example');
  });

  test("the site's own style file names the OpenFreeMap tile host", () => {
    expect(tileOrigin(require('../../public/map-style.json'), '/map-style.json', PAGE)).toBe(OFM);
  });

  test('registers at the site root in production builds only, naming the tile host from the style', async () => {
    const register = jest.fn().mockResolvedValue({});
    const load = jest.fn().mockResolvedValue({ sources: { base: { url: 'https://tiles.example/planet' } } });
    expect(await registerServiceWorker({ register }, false, load, '/map-style.json', PAGE)).toBe(false);
    expect(register).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
    expect(await registerServiceWorker(undefined, true, load, '/map-style.json', PAGE)).toBe(false);
    expect(await registerServiceWorker({ register }, true, load, '/map-style.json', PAGE)).toBe(true);
    expect(load).toHaveBeenCalledWith('/map-style.json');
    expect(register).toHaveBeenCalledWith('/sw.js?tiles=https%3A%2F%2Ftiles.example', { scope: '/' });
  });

  test('a style that will not load skips registering this visit, so a working worker keeps its tile host', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const register = jest.fn().mockResolvedValue({});
    const load = jest.fn().mockRejectedValue(new Error('The map style answered 503'));
    expect(await registerServiceWorker({ register }, true, load, '/map-style.json', PAGE)).toBe(false);
    expect(register).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Offline use is off'), expect.any(Error));
    warn.mockRestore();
  });

  test('reads the style from the site, with a time limit, to name the tile host', async () => {
    const register = jest.fn().mockResolvedValue({});
    const fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ sources: { base: { url: 'https://tiles.example/planet' } } }) });
    globalThis.fetch = fetch;
    expect(await registerServiceWorker({ register }, true, undefined, '/map-style.json', PAGE)).toBe(true);
    expect(fetch).toHaveBeenCalledWith('/map-style.json', { signal: expect.any(AbortSignal) });
    expect(register).toHaveBeenCalledWith('/sw.js?tiles=https%3A%2F%2Ftiles.example', { scope: '/' });
  });

  test('a style answering with an error skips registering, saying what it answered', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const register = jest.fn().mockResolvedValue({});
    globalThis.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503 });
    expect(await registerServiceWorker({ register }, true, undefined, '/map-style.json', PAGE)).toBe(false);
    expect(register).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Offline use is off'), new Error('The map style answered 503'));
  });

  test("uses the browser's service worker, and does nothing where there is no browser", async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
    const register = jest.fn().mockResolvedValue({});
    try {
      Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker: { register } }, configurable: true });
      expect(await registerServiceWorker(undefined, true, noStyle, '/map-style.json', PAGE)).toBe(true);
      expect(register).toHaveBeenCalledTimes(1);
      Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true });
      expect(await registerServiceWorker(undefined, true, noStyle, '/map-style.json', PAGE)).toBe(false);
      expect(register).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, 'navigator', saved);
    }
  });

  test('is on in production builds and off in any other', async () => {
    const register = jest.fn().mockResolvedValue({});
    const mode = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      expect(await registerServiceWorker({ register }, undefined, noStyle, '/map-style.json', PAGE)).toBe(true);
      process.env.NODE_ENV = 'development';
      expect(await registerServiceWorker({ register }, undefined, noStyle, '/map-style.json', PAGE)).toBe(false);
      expect(register).toHaveBeenCalledTimes(1);
    } finally {
      process.env.NODE_ENV = mode;
    }
  });

  test('a refused registration is reported and the app carries on online', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const register = jest.fn().mockRejectedValue(new Error('blocked'));
    expect(await registerServiceWorker({ register }, true, noStyle, '/map-style.json', PAGE)).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Offline use is off'), expect.any(Error));
    warn.mockRestore();
  });
});
