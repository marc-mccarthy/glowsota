// Offline shell and recent map area. Data calls (Supabase, routing, search) always go to the network.
const SHELL = 'shell-v1';
const TILES = 'tiles-v1';
const MAX_STATIC = 200;
const MAX_TILES = 600;
// On one bar of signal a request can hang for a long time; after this long a kept copy answers instead.
const SLOW_MS = 3000;
const TILE_ORIGIN = new URL(self.location.href).searchParams.get('tiles');
// MapLibre loads this while the first visit is still uncontrolled, so the runtime cache would miss it.
const MAP_WORKER = '/maplibre-gl-worker.mjs';
const MAP_STYLE = '/map-style.json';

function routeFor(request, scopeOrigin, tileOrigin) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (request.mode === 'navigate' && url.origin === scopeOrigin) return 'page';
  if (url.origin === scopeOrigin) {
    if (url.pathname === '/sw.js') return null;
    return url.pathname.startsWith('/_expo/static/') ? 'static' : 'same-origin';
  }
  if (tileOrigin && url.origin === tileOrigin) return 'tiles';
  return null;
}

function shellAssets(html) {
  return [...new Set([...html.matchAll(/(?:src|href)="(\/(?!\/)[^"]+)"/g)].map((m) => m[1]))];
}

/** The screens' own bundles, which the main bundle loads only when a screen opens. */
function bundleFiles(js) {
  return [...new Set([...js.matchAll(/"(\/_expo\/static\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]))];
}

async function trim(cache, max, keep = []) {
  const kept = new Set(keep.map((p) => new URL(p, self.location.href).href));
  const keys = (await cache.keys()).filter((k) => !kept.has(k.url));
  const over = keys.length + kept.size - max;
  await Promise.all(keys.slice(0, Math.max(0, over)).map((k) => cache.delete(k)));
}

function isHtml(response) {
  return (response.headers.get('content-type') ?? '').includes('text/html');
}

/** The network's good answer, or the kept copy when the network is down, slow or failing; with no copy, waits for the network. */
async function freshOrKept(fetching, kept, slowMs) {
  const copy = await kept;
  if (!copy) return fetching;
  const good = fetching.then((response) => (response.ok ? response : copy));
  let timer;
  const slow = new Promise((resolve) => {
    timer = setTimeout(() => resolve(copy), slowMs);
  });
  try {
    return await Promise.race([good, slow]);
  } catch {
    return copy;
  } finally {
    clearTimeout(timer);
  }
}

/** Keeps one answer; only the tile cache is trimmed here, as the shell is trimmed by keepShell, which knows the current release. */
async function remember(cacheName, request, response) {
  // A page answering for a missing file (the site's single-page fallback) must never stand in for that file.
  if (!response.ok || isHtml(response)) return;
  const cache = await caches.open(cacheName);
  await cache.delete(request);
  await cache.put(request, response);
  if (cacheName === TILES) await trim(cache, MAX_TILES);
}

function networkFirst(event, cacheName, key) {
  const fetching = fetch(event.request);
  event.waitUntil(fetching.then((response) => remember(cacheName, key, response.clone())));
  return freshOrKept(fetching, caches.match(key, { cacheName }), SLOW_MS);
}

async function cacheFirst(event) {
  const cached = await caches.match(event.request, { cacheName: SHELL });
  if (cached) return cached;
  const response = await fetch(event.request);
  event.waitUntil(remember(SHELL, event.request, response.clone()));
  return response;
}

/** Fetches each file not yet kept; a failure or a page standing in for the file (a deploy mid-download) fails the step. */
async function addMissing(cache, paths) {
  const missing = [];
  for (const path of new Set(paths)) if (!(await cache.match(path))) missing.push(path);
  const answers = await Promise.all(missing.map(async (path) => [path, await fetch(path)]));
  for (const [path, response] of answers) {
    if (!response.ok || isHtml(response)) throw new Error(`${path} answered ${response.status}${response.ok ? ' with a page' : ''}`);
  }
  await Promise.all(answers.map(([path, response]) => cache.put(path, response)));
}

/** Keeps the page and every file it can load, so all screens open offline, also after a new release. */
async function keepShell(response) {
  const cache = await caches.open(SHELL);
  const first = shellAssets(await response.clone().text());
  await addMissing(cache, first);
  const later = [MAP_WORKER, MAP_STYLE];
  for (const path of first.filter((p) => p.endsWith('.js'))) later.push(...bundleFiles(await (await cache.match(path)).text()));
  await addMissing(cache, later);
  // The page goes in last, so a download cut short never leaves a kept page whose files are missing.
  await cache.delete('/');
  await cache.put('/', response);
  await trim(cache, MAX_STATIC, ['/', ...first, ...later]);
}

async function precacheShell() {
  const response = await fetch('/', { cache: 'no-cache' });
  if (!response.ok || !isHtml(response)) throw new Error(`The app page answered ${response.status}`);
  await keepShell(response);
}

/** Keeps the app page after a visit; another path's page carries its own head tags (title, preview), so `/` is fetched instead. */
function refreshShell(url, response) {
  // Opening the manifest or an icon directly is a page visit too; only the app page itself is kept.
  if (!response.ok || !isHtml(response)) return undefined;
  return new URL(url).pathname === '/' ? keepShell(response.clone()) : precacheShell();
}

function page(event) {
  const fetching = fetch(event.request);
  event.waitUntil(fetching.then((response) => refreshShell(event.request.url, response)));
  return freshOrKept(fetching, caches.match('/', { cacheName: SHELL }), SLOW_MS);
}

async function dropOldCaches() {
  const keep = [SHELL, TILES];
  await Promise.all((await caches.keys()).filter((k) => !keep.includes(k)).map((k) => caches.delete(k)));
}

if (typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope) {
  self.addEventListener('install', (event) => event.waitUntil(precacheShell().then(() => self.skipWaiting())));
  self.addEventListener('activate', (event) => event.waitUntil(dropOldCaches().then(() => self.clients.claim())));
  self.addEventListener('fetch', (event) => {
    const route = routeFor(event.request, self.location.origin, TILE_ORIGIN);
    // Every route of this single-page app serves the same page, so one cached copy stands in for all of them.
    if (route === 'page') event.respondWith(page(event));
    else if (route === 'static') event.respondWith(cacheFirst(event));
    else if (route === 'same-origin') event.respondWith(networkFirst(event, SHELL, event.request));
    else if (route === 'tiles') event.respondWith(networkFirst(event, TILES, event.request));
  });
}
