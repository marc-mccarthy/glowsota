import { expect, test } from '@playwright/test';

import { clickMapCenter, DETAIL, mockBackend, MOCK_TILES, PIN } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

// Any PNG serves as the sprite sheet; its "star" is the top-left pixel.
const SPRITE_PNG = 'assets/images/favicon.png';

// The live style (OpenFreeMap liberty) ships its own sprite with an image named "star".
const STYLE_WITH_SPRITE = {
  version: 8,
  glyphs: `${MOCK_TILES}/fonts/{fontstack}/{range}.pbf`,
  sprite: `${MOCK_TILES}/sprites/ofm`,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#0b1020' } }],
};

test('a map style whose sprite already has a "star" image keeps our own star, with no errors, and pins still open', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('image')) errors.push(m.text());
  });
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN, { ...PIN, id: 'p2', slug: 'p2', lng: PIN.lng + 0.01 }], display_detail: DETAIL });
  await page.route(`${MOCK_TILES}/**`, (route) => {
    const url = route.request().url();
    if (url.endsWith('/style.json')) return route.fulfill({ json: STYLE_WITH_SPRITE });
    if (/\/sprites\/ofm(@2x)?\.json$/.test(url)) return route.fulfill({ json: { star: { x: 0, y: 0, width: 1, height: 1, pixelRatio: 1 } } });
    if (/\/sprites\/ofm(@2x)?\.png$/.test(url)) return route.fulfill({ path: SPRITE_PNG, contentType: 'image/png' });
    return route.fulfill({ status: 200, body: '' });
  });
  await page.goto('/?at=44.97000,-93.20000,15.00');
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  await page.waitForTimeout(1_500);
  await clickMapCenter(page);
  await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/);
  expect(errors).toEqual([]);
});

test('each map button shows a focus ring inside its rounded group when reached by keyboard', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  const buttons = page.locator('.maplibregl-ctrl-group button');
  await expect(buttons.first()).toBeVisible();
  for (const label of ['Zoom in', 'Find my location', 'Heat map']) {
    const button = page.getByRole('button', { name: label, exact: true });
    await button.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    // The group clips anything drawn outside a button, so the ring must be drawn inside it.
    const ring = await button.evaluate((b) => getComputedStyle(b).boxShadow);
    expect(ring, label).toMatch(/inset/);
    expect(ring, label).toContain('rgb(238, 242, 255)');
  }
});

test("the site serves its own night map style, naming the tile host", async ({ request }) => {
  unmocked = [];
  const res = await request.get('/map-style.json');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/json');
  const style = await res.json();
  expect(style.version).toBe(8);
  expect(style.layers.find((l: { type: string }) => l.type === 'background').paint['background-color']).toBe('#0b1020');
  expect(style.sources.openmaptiles.url).toMatch(/^https:\/\//);
});
