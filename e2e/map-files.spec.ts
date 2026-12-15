import { expect, type Page, test } from '@playwright/test';

import { DETAIL, MAP_FILES, mockBackend, type PathMock, PIN, pinsFile, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const AT = '/?at=44.97000,-93.20000,13.00';
const OTHER = { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'oak-avenue', title: 'Oak Avenue', lng: PIN.lng + 0.01, lit_state: 'unknown' as const };

/** Serves the Christmas pins file and the status file; counts the database map calls and file reads. */
async function serve(page: Page, pins: object | (() => object), status: object | (() => object), dbPins: object[] = []) {
  const calls = { db: 0, pins: 0, status: 0 };
  const file = (key: 'pins' | 'status', body: object | (() => object)): PathMock => () => {
    calls[key] += 1;
    return { status: 200, json: typeof body === 'function' ? body() : body };
  };
  unmocked = await mockBackend(
    page,
    { displays_in_bbox: () => ((calls.db += 1), dbPins), display_detail: { ...DETAIL, lit_state: 'unknown' } },
    () => [],
    { [`${MAP_FILES}/pins-christmas.json`]: file('pins', pins), [`${MAP_FILES}/status.json`]: file('status', status) },
  );
  return calls;
}

/** Map pixels in the lit pin color (#ffd166) at full opacity; a faded pin blends with the glow beneath it and has none. */
async function litPixels(page: Page) {
  const hide = await page.addStyleTag({ content: 'body * { visibility: hidden !important } canvas.maplibregl-canvas { visibility: visible !important }' });
  const png = (await page.locator('canvas.maplibregl-canvas').screenshot()).toString('base64');
  await hide.evaluate((el) => (el as Element).remove());
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - 255) + Math.abs(px[i + 1] - 209) + Math.abs(px[i + 2] - 102) < 8) n += 1;
    return n;
  }, png);
}

test.describe('map files', () => {
  test('a signed-out visitor sees pins from the files, with the newer status, and the database is not asked', async ({ page }) => {
    const now = Date.now();
    const calls = await serve(page, pinsFile([{ ...PIN, lit_state: 'unknown' }, OTHER], now - 60_000), { at: now, lit: [PIN.id], dark: [] });
    await page.goto(AT);
    await expect(page.getByText('2 displays, 1 lit tonight')).toBeVisible();
    expect(calls.db).toBe(0);
    expect(calls.pins).toBeGreaterThan(0);
  });

  test('a status file older than the pins file changes nothing', async ({ page }) => {
    const now = Date.now();
    await serve(page, pinsFile([PIN], now), { at: now - 120_000, lit: [], dark: [PIN.id] });
    await page.goto(AT);
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
  });

  test('a pin the status file lights is drawn at full strength, not faded as unseen this season', async ({ page }) => {
    const now = Date.now();
    await serve(page, pinsFile([{ ...PIN, lit_state: 'unknown', confirmed: false }], now - 60_000), { at: now, lit: [PIN.id], dark: [] });
    await page.goto(AT);
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    await expect.poll(() => litPixels(page), 'pixels of a full-strength lit pin').toBeGreaterThan(0);
  });

  test('lit tonight keeps only the pins the status file says are lit', async ({ page }) => {
    const now = Date.now();
    await serve(page, pinsFile([{ ...PIN, lit_state: 'unknown' }, OTHER], now - 60_000), { at: now, lit: [OTHER.id], dark: [] });
    await page.goto(`${AT}&f=lit`);
    await expect(page.getByText('1 matching display, 1 lit tonight')).toBeVisible();
  });

  test('without the files the map asks the database, as before', async ({ page }) => {
    const calls = { db: 0 };
    unmocked = await mockBackend(page, { displays_in_bbox: () => ((calls.db += 1), [PIN]) });
    await page.goto(AT);
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    expect(calls.db).toBeGreaterThan(0);
  });

  test('an email account asks the database, which hides the places of people it blocked', async ({ page }) => {
    await signIn(page);
    const now = Date.now();
    const calls = await serve(page, pinsFile([PIN, OTHER], now), { at: now, lit: [], dark: [] }, [PIN]);
    await page.goto(AT);
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    expect(calls.db).toBeGreaterThan(0);
    expect(calls.pins + calls.status).toBe(0);
  });

  test('the status file is read again every minute while the map is open', async ({ page }) => {
    await page.clock.install();
    const start = Date.now();
    let lit: string[] = [];
    await serve(page, pinsFile([{ ...PIN, lit_state: 'unknown' }], start - 60_000), () => ({ at: Date.now(), lit, dark: [] }));
    await page.goto(AT);
    await expect(page.getByText('1 display, 0 lit tonight')).toBeVisible();
    lit = [PIN.id];
    await page.clock.fastForward(61_000);
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
  });

  test("a display's own newer state stays on the map after it closes, so a visitor's check-in is not undone by the files", async ({ page }) => {
    const now = Date.now();
    await serve(page, pinsFile([{ ...PIN, lit_state: 'unknown' }], now - 120_000), { at: now - 60_000, lit: [], dark: [] });
    await page.route('**/rest/v1/rpc/display_detail', (route) => route.fulfill({ json: { ...DETAIL, lit_state: 'lit' } }));
    await page.goto(`${AT}&d=${PIN.slug}`);
    await expect(page.getByRole('heading', { name: PIN.title })).toBeVisible();
    await page.getByRole('button', { name: '‹ Back to the map' }).click();
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
  });

  test('a pins file of 20,000 displays, the most the database writes, draws at most 2,000 and the map still pans', async ({ page }) => {
    const now = Date.now();
    const many = Array.from({ length: 20_000 }, (_, i) => ({
      ...PIN,
      id: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      slug: `display-${i}`,
      lng: PIN.lng - 0.3 + ((i * 7919) % 20_000) / 33_333,
      lat: PIN.lat - 0.2 + ((i * 104_729) % 20_000) / 50_000,
      lit_state: 'unknown' as const,
    }));
    await serve(page, pinsFile(many, now), { at: now - 60_000, lit: [], dark: [] });
    await page.goto('/?at=44.97000,-93.20000,10.00');
    await expect(page.getByText('Over 2000 displays here. Zoom in to see them all.'), 'the count never stops at the drawing limit').toBeVisible();

    const before = new URL(page.url()).searchParams.get('at');
    await page.evaluate(() => {
      const w = window as unknown as { frameGaps: number[] };
      w.frameGaps = [];
      let last = performance.now();
      const tick = (t: number) => {
        w.frameGaps.push(t - last);
        last = t;
        if (w.frameGaps.length < 120) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.getByRole('region', { name: 'Map' }).focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await expect.poll(() => new URL(page.url()).searchParams.get('at')).not.toBe(before);
    const worst = await page.evaluate(() => Math.max(...(window as unknown as { frameGaps: number[] }).frameGaps));
    expect(worst, 'longest frame while panning, in ms').toBeLessThan(500);
  });
});
