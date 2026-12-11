import { expect, test } from '@playwright/test';

import { MOCK_TILES, mockBackend } from './mock';

test.use({ serviceWorkers: 'allow' });

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#0b1020' } }] };

test('the app can be installed: the page links a manifest whose icons load', async ({ page, request }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [] });
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.json');
  // DEV sits behind Cloudflare Access, which refuses a manifest request that carries no cookies.
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('crossorigin', 'use-credentials');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0b1020');
  const manifest = await (await request.get('/manifest.json')).json();
  expect(manifest).toMatchObject({ name: 'Lit & Found', start_url: '/', display: 'standalone' });
  expect(manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
  for (const icon of [...manifest.icons, { src: '/apple-touch-icon.png' }]) {
    const res = await request.get(icon.src);
    expect(res.status(), icon.src).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
  }
});

test('after one visit the app opens offline with the map area seen last', async ({ page, context }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [] });
  // The worker's own fetches bypass page.route, and Playwright routes answer even offline, so this one refuses them itself.
  let offline = false;
  await context.route(`${MOCK_TILES}/**`, (route) => {
    if (offline) return route.abort('internetdisconnected');
    return route.request().url().endsWith('/style.json') ? route.fulfill({ json: STYLE }) : route.fulfill({ status: 200, body: '' });
  });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await expect(page.getByRole('combobox', { name: 'Search the map' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
  // Reload once under the worker so the map style goes through it and is remembered.
  await page.reload();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  await expect
    .poll(() => page.evaluate(async () => (await (await caches.open('tiles-v1')).keys()).map((r) => new URL(r.url).pathname)))
    .toContain('/style.json');

  offline = true;
  await context.setOffline(true);
  const style = page.waitForResponse((r) => r.url().endsWith('/style.json'));
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await expect(page.getByRole('combobox', { name: 'Search the map' })).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  const answered = await style;
  expect([answered.status(), answered.fromServiceWorker()], 'the map style came from the cache').toEqual([200, true]);
  await page.goto('/about');
  await expect(page.getByText('Lit & Found beta')).toBeVisible();
  await context.setOffline(false);
});

test('the first visit keeps the app\'s own map style, so a map opens offline before any reload', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [] });
  await page.goto('/');
  await expect
    .poll(() => page.evaluate(async () => (await (await caches.open('shell-v1')).keys()).map((r) => new URL(r.url).pathname)), { timeout: 15_000 })
    .toContain('/map-style.json');
});

test('each online visit puts back any screen file missing from the cache, as after a new release', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [] });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
  const aboutFile = () =>
    page.evaluate(async () => (await (await caches.open('shell-v1')).keys()).map((r) => new URL(r.url).pathname).find((p) => /\/about-\w+\.js$/.test(p)) ?? null);
  const about = await aboutFile();
  expect(about).not.toBeNull();
  await page.evaluate(async (path) => (await caches.open('shell-v1')).delete(path), about as string);
  expect(await aboutFile()).toBeNull();
  await page.reload();
  await expect.poll(aboutFile).toBe(about);
});

test('opening the manifest directly never replaces the kept app page', async ({ page, context }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [] });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
  await page.goto('/manifest.json');
  // Give the worker's background save time to run, if it wrongly does.
  await page.waitForTimeout(1_000);
  const kept = await page.evaluate(async () => (await (await caches.open('shell-v1')).match('/'))?.headers.get('content-type'));
  expect(kept).toContain('text/html');
  await context.setOffline(true);
  await page.goto('/about');
  await expect(page.getByText('Lit & Found beta')).toBeVisible();
  await context.setOffline(false);
});

test('a visit to another page keeps the app page itself, not that page with its own head tags', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [] });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
  await page.goto('/about');
  await expect(page.getByText('Lit & Found beta')).toBeVisible();
  const keptFrom = () => page.evaluate(async () => new URL((await (await caches.open('shell-v1')).match('/'))?.url ?? 'http://x/none').pathname);
  // Give the worker's background save time to run, then check which page it kept.
  await page.waitForTimeout(1_000);
  expect(await keptFrom()).toBe('/');
});

test('data calls never go through the worker cache', async ({ page, context }) => {
  let calls = 0;
  unmocked = await mockBackend(page, {
    displays_in_bbox: () => {
      calls += 1;
      return [];
    },
  });
  // The worker's own fetches bypass page.route, so the map style must also answer it, or the reloaded map never loads.
  await context.route(`${MOCK_TILES}/**`, (route) =>
    route.request().url().endsWith('/style.json') ? route.fulfill({ json: STYLE }) : route.fulfill({ status: 200, body: '' }),
  );
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
  await page.reload();
  await expect.poll(() => calls).toBeGreaterThan(1);
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) urls.push(r.url);
    return { origin: location.origin, urls };
  });
  expect(cached.urls.length).toBeGreaterThan(0);
  expect(cached.urls.filter((u) => !u.startsWith(cached.origin) && !u.startsWith(MOCK_TILES))).toEqual([]);
});
