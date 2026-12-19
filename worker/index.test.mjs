import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';

import worker, { PAGE_HEADERS } from './index.mjs';
import { headFor, headTags, pageFor, SCREENS, sitemapXml, withHead } from './meta.mjs';

const SHELL = '<!doctype html><html><head><meta charset="utf-8" /><title>Lit &amp; Found</title></head><body></body></html>';
const ORIGIN = 'https://lights.example';
const DB = 'https://db.example';
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const env = (extra = {}) => ({
  SUPABASE_URL: DB,
  SUPABASE_KEY: 'public-key',
  ASSETS: { fetch: async (req) => (new URL(req.url).pathname === '/' ? new Response(SHELL) : new Response('', { status: 404 })) },
  ...extra,
});

/** Answers database calls by function name and records them. */
function fakeDb(answers) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const name = String(url).split('/').pop();
    calls.push({ url: String(url), name, headers: init.headers, args: JSON.parse(init.body) });
    const answer = answers[name];
    if (answer instanceof Error) throw answer;
    return answer === undefined ? new Response('no', { status: 500 }) : Response.json(answer);
  };
  return calls;
}

const get = (path, e = env()) => worker.fetch(new Request(`${ORIGIN}${path}`), e);

const LIVE = {
  status: 'live', slug: 'candy-cane', title: 'Candy Cane Lane', city: 'Hudson, WI', state: 'WI', description: 'Forty houses & a "tunnel".',
  photos: [{ full: 'x/pending.jpg', pending: true }, { full: 'abc/1 big.jpg', pending: false }],
};

test('pageFor knows the home, display, city and tour links, the other app screens, and paths the app does not have', () => {
  assert.deepEqual(pageFor('/'), { kind: 'home' });
  assert.deepEqual(pageFor('/d/candy-cane'), { kind: 'display', rpc: 'display_detail', args: { p_slug: 'candy-cane' } });
  assert.deepEqual(pageFor('/mn/st-paul'), { kind: 'city', rpc: 'city_page', args: { p_state: 'mn', p_city: 'st-paul' } });
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  assert.deepEqual(pageFor(`/tour/${id}`), { kind: 'tour', rpc: 'tour_detail', args: { p_id: id } });
  for (const path of ['/about', '/u/someone', '/add']) assert.equal(pageFor(path), null, path);
  for (const path of ['/tour/not-an-id', '/u/someone/x', '/d/a/b', '/tours/x', '/d/%E0%A4%A', '/xyz']) assert.deepEqual(pageFor(path), { kind: 'missing' }, path);
});

test('a live display link gets its title, words, first approved photo and link, escaped', async () => {
  const calls = fakeDb({ display_detail: LIVE });
  const response = await get('/d/candy-cane');
  const html = await response.text();
  assert.equal(calls[0].name, 'display_detail');
  assert.deepEqual(calls[0].args, { p_slug: 'candy-cane' });
  assert.equal(calls[0].headers.apikey, 'public-key');
  assert.match(html, /<title>Candy Cane Lane · Holiday lights in Hudson, WI \| Lit &amp; Found<\/title>/);
  assert.match(html, /<meta name="description" content="Forty houses &amp; a &quot;tunnel&quot;." \/>/);
  assert.match(html, /<meta property="og:image" content="https:\/\/db.example\/storage\/v1\/object\/public\/photos\/abc\/1%20big.jpg" \/>/);
  assert.match(html, /<meta property="og:url" content="https:\/\/lights.example\/d\/candy-cane" \/>/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image" \/>/);
  assert.equal(html.match(/<title>/g).length, 1);
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  for (const [key, value] of Object.entries(PAGE_HEADERS)) assert.equal(response.headers.get(key), value);
});

test('a display that is not live, or not found, is kept out of search results', async () => {
  fakeDb({ display_detail: { ...LIVE, status: 'pending' } });
  assert.match(await (await get('/d/candy-cane')).text(), /<title>Lit &amp; Found<\/title><meta name="robots" content="noindex" \/>/);
  fakeDb({ display_detail: null });
  const gone = await get('/d/gone');
  assert.equal(gone.status, 404, 'a missing display answers 404, with the app page still in the body');
  const html = await gone.text();
  assert.match(html, /noindex/);
  assert.doesNotMatch(html, /og:/);
});

test('a missing city or tour answers 404 and is kept out of search results', async () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  fakeDb({ city_page: null, tour_detail: null });
  for (const path of ['/mn/nowhere', `/tour/${id}`]) {
    const gone = await get(path);
    assert.equal(gone.status, 404, path);
    const html = await gone.text();
    assert.match(html, /noindex/, path);
    assert.doesNotMatch(html, /og:/, path);
  }
});

test('a display with no approved photo or words gets the icon and a plain line', () => {
  const head = headFor(pageFor('/d/x'), { ...LIVE, description: null, photos: [] }, { origin: ORIGIN, supabaseUrl: DB });
  assert.equal(head.image, `${ORIGIN}/icon-512.png`);
  assert.equal(head.large, false);
  assert.equal(head.description, 'Holiday lights in Hudson, WI: photos, hours and whether they are lit tonight.');
});

test('a long description is cut at a word under 160 characters', () => {
  const head = headFor(pageFor('/d/x'), { ...LIVE, description: 'word '.repeat(60) }, { origin: ORIGIN, supabaseUrl: DB });
  assert.ok(head.description.length <= 160, String(head.description.length));
  assert.match(head.description, /word…$/);
});

test('city and tour links get their own titles', async () => {
  fakeDb({ city_page: { name: 'Saint Paul', state: 'MN', slug: 'st-paul', display_count: 1 } });
  const city = await (await get('/mn/st-paul')).text();
  assert.match(city, /<title>Christmas lights in Saint Paul, MN \| Lit &amp; Found<\/title>/);
  assert.match(city, /content="1 holiday light display in Saint Paul, MN, with the best streets and what is lit tonight."/);
  fakeDb({ tour_detail: { id: '0f8fad5b-d9cb-469f-a165-70867728950e', name: 'Our loop', travel: 'walk', stops: [{}, {}, {}] } });
  const tour = await (await get('/tour/0f8fad5b-d9cb-469f-a165-70867728950e')).text();
  assert.match(tour, /<title>Our loop · a holiday lights tour \| Lit &amp; Found<\/title>/);
  assert.match(tour, /A walking tour of holiday lights with 3 stops\./);
});

test('a failed or slow database call still sends the plain app page', async () => {
  fakeDb({ display_detail: new Error('timed out') });
  const errors = [];
  const log = console.error;
  console.error = (m) => errors.push(m);
  try {
    const response = await get('/d/candy-cane');
    assert.equal(response.status, 200);
    assert.equal(await response.text(), SHELL);
  } finally {
    console.error = log;
  }
  assert.deepEqual(errors, ['page head for /d/candy-cane: timed out']);
});

test('other app paths get the plain page with no database call; missing files are a 404', async () => {
  const calls = fakeDb({});
  assert.equal(await (await get('/about')).text(), SHELL);
  assert.match(await (await get('/', env({ SUPABASE_URL: '' }))).text(), /og:title/, 'the home page needs no database');
  assert.equal(await (await get('/d/x', env({ SUPABASE_URL: '' }))).text(), SHELL);
  assert.equal(calls.length, 0);
  assert.equal((await get('/_expo/static/js/web/old-123.js')).status, 404);
});

test('a path the app does not have answers 404, kept out of search results, with the app page that says so', async () => {
  const calls = fakeDb({});
  for (const path of ['/xyz', '/a/b/c', '/d', '/x/y']) {
    const res = await get(path);
    assert.equal(res.status, 404, path);
    const html = await res.text();
    assert.match(html, /noindex/, path);
    assert.match(html, /<div id="root">|<body>/, `${path} still sends the app`);
  }
  for (const path of ['/about', '/me', '/hunt', '/u/jingle_jo', '/login']) assert.equal((await get(path)).status, 200, path);
  assert.equal(calls.length, 0);
});

test('the sitemap lists the home page, city pages and displays; robots.txt points to it', async () => {
  fakeDb({ sitemap_entries: { displays: ['candy-cane', 'a&b'], cities: ['mn/st-paul'] } });
  const response = await get('/sitemap.xml');
  assert.equal(response.headers.get('content-type'), 'application/xml; charset=utf-8');
  const xml = await response.text();
  assert.deepEqual([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), [
    `${ORIGIN}/`, `${ORIGIN}/mn/st-paul`, `${ORIGIN}/d/candy-cane`, `${ORIGIN}/d/a%26b`,
  ]);
  assert.match(await (await get('/robots.txt')).text(), /Sitemap: https:\/\/lights.example\/sitemap.xml/);
});

test('the sitemap and robots.txt use SITE_ORIGIN, with or without a trailing slash', async () => {
  fakeDb({ sitemap_entries: { displays: ['candy-cane'], cities: [] }, display_detail: LIVE });
  const site = env({ SITE_ORIGIN: 'https://litandfound.example/' });
  assert.match(await (await get('/sitemap.xml', site)).text(), /<loc>https:\/\/litandfound.example\/d\/candy-cane<\/loc>/);
  assert.match(await (await get('/robots.txt', site)).text(), /Sitemap: https:\/\/litandfound.example\/sitemap.xml/);
  assert.match(await (await get('/d/candy-cane', site)).text(), /href="https:\/\/litandfound.example\/d\/candy-cane"/);
});

test('a failed sitemap call is a 503 to try later, not an empty sitemap', async () => {
  fakeDb({});
  const log = console.error;
  console.error = () => {};
  try {
    assert.equal((await get('/sitemap.xml')).status, 503);
  } finally {
    console.error = log;
  }
});

test('the canonical link comes from the row and the site origin, not the address as typed', async () => {
  fakeDb({ display_detail: LIVE, city_page: { name: 'Saint Paul', state: 'MN', slug: 'st-paul', display_count: 2 } });
  const display = await (await get('/d/candy-cane/')).text();
  assert.match(display, /<link rel="canonical" href="https:\/\/lights.example\/d\/candy-cane" \/>/);
  const city = await (await get('/MN/St-Paul', env({ SITE_ORIGIN: 'https://litandfound.example' }))).text();
  assert.match(city, /<link rel="canonical" href="https:\/\/litandfound.example\/mn\/st-paul" \/>/);
  assert.match(city, /<meta property="og:url" content="https:\/\/litandfound.example\/mn\/st-paul" \/>/);
  assert.match(city, /<meta property="og:image" content="https:\/\/litandfound.example\/icon-512.png" \/>/);
});

test('preview images say what they show; the icon gives its size', async () => {
  fakeDb({ display_detail: LIVE });
  const display = await (await get('/d/candy-cane')).text();
  assert.match(display, /<meta property="og:image:alt" content="Holiday lights at Candy Cane Lane" \/>/);
  assert.doesNotMatch(display, /og:image:width/, 'a photo size is not known');
  const home = await (await get('/')).text();
  assert.match(home, /<meta property="og:image:alt" content="Lit &amp; Found app icon" \/>/);
  assert.match(home, /<meta property="og:image:width" content="512" \/><meta property="og:image:height" content="512" \/>/);
});

test('the home page gets a description and preview, and wrangler sends `/` to the Worker', async () => {
  const calls = fakeDb({});
  const html = await (await get('/?display=candy-cane')).text();
  assert.equal(calls.length, 0);
  assert.match(html, /<title>Lit &amp; Found<\/title>/);
  assert.match(html, /<meta name="description" content="A night map of Christmas and holiday lights/);
  assert.match(html, /<link rel="canonical" href="https:\/\/lights.example\/" \/>/);
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(config, /"run_worker_first": \["\/"\]/);
});

test('the page file and the database call start together', async () => {
  const order = [];
  globalThis.fetch = async () => {
    order.push('db');
    return Response.json(LIVE);
  };
  const assets = { fetch: async () => { order.push('shell'); await new Promise((r) => setTimeout(r, 5)); order.push('shell done'); return new Response(SHELL); } };
  await get('/d/candy-cane', env({ ASSETS: assets }));
  assert.deepEqual(order.slice(0, 2).sort(), ['db', 'shell']);
});

test('withHead adds the tags when the page has no title', () => {
  assert.equal(withHead('<head></head>', headTags({ title: 'Lit & Found', noindex: true })), '<head><title>Lit &amp; Found</title><meta name="robots" content="noindex" /></head>');
  assert.equal(sitemapXml(ORIGIN, { displays: [], cities: [] }).match(/<url>/g).length, 1);
});

test('the page headers equal the `/*` block of public/_headers', () => {
  const block = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').split(/\n\s*\n/)[0];
  const lines = block.split('\n').slice(1).map((l) => l.trim()).filter(Boolean);
  assert.deepEqual(lines, Object.entries(PAGE_HEADERS).map(([k, v]) => `${k}: ${v}`));
});

/** A stand-in for Cloudflare's `caches.default`, keyed by URL. */
function fakeCache() {
  const store = new Map();
  globalThis.caches = {
    default: {
      match: async (req) => store.get(new URL(req.url ?? req).href)?.clone(),
      put: async (req, res) => void store.set(new URL(req.url ?? req).href, res),
    },
  };
  return store;
}
afterEach(() => {
  delete globalThis.caches;
});

test('a page head is kept at the edge for five minutes, so the next load skips the database', async () => {
  const store = fakeCache();
  const calls = fakeDb({ display_detail: LIVE });
  const waits = [];
  const first = await worker.fetch(new Request(`${ORIGIN}/d/candy-cane`), env(), { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(store.size, 1);
  assert.equal([...store.values()][0].headers.get('cache-control'), 'max-age=300');
  const second = await get('/d/candy-cane');
  assert.equal(calls.length, 1, 'the second load used the kept head');
  assert.equal(await second.text(), await first.text());
});

test('a failed database call is not kept, and other links and hosts get their own head', async () => {
  const store = fakeCache();
  fakeDb({ display_detail: new Error('timed out') });
  const log = console.error;
  console.error = () => {};
  try {
    await get('/d/candy-cane');
  } finally {
    console.error = log;
  }
  assert.equal(store.size, 0);
  const calls = fakeDb({ display_detail: LIVE, city_page: { name: 'Saint Paul', state: 'MN', slug: 'st-paul', display_count: 2 } });
  await get('/d/candy-cane');
  await get('/mn/st-paul');
  await worker.fetch(new Request('https://other.example/d/candy-cane'), env());
  assert.equal(calls.length, 3);
  assert.equal(store.size, 3);
  await get('/');
  assert.equal(store.size, 3, 'the home page needs no database, so nothing is kept for it');
});

test("the Worker's list of one-word screens matches the app's screen files, so a new screen never answers 404", () => {
  const app = new URL('../src/app/', import.meta.url);
  const screens = readdirSync(app, { withFileTypes: true })
    .filter((e) => e.isFile() && /^[a-z]+\.tsx$/.test(e.name) && e.name !== 'index.tsx')
    .map((e) => e.name.replace('.tsx', ''));
  assert.deepEqual([...SCREENS].sort(), screens.sort());
});
