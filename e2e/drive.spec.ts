import { expect, type Page, test } from '@playwright/test';

import { CENTER, MOCK_TILES, mockBackend, type Mocks, mockRouting, type PathMock, PIN, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const START = { lng: -93.21, lat: 44.96 };
const STOPS = [
  { kind: 'display', id: PIN.id, slug: PIN.slug, title: PIN.title, city: 'Minneapolis', lng: PIN.lng, lat: PIN.lat, displays: 1, lit: 1, popular: 9, lights: 2 },
  { kind: 'street', id: '41', slug: null, title: 'Candy Ln', city: 'Edina', lng: CENTER.lng + 0.004, lat: CENTER.lat + 0.002, displays: 6, lit: 4, popular: 18, lights: 10 },
  { kind: 'display', id: 'd3', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Minneapolis', lng: CENTER.lng - 0.006, lat: CENTER.lat - 0.002, displays: 1, lit: 0, popular: 4, lights: 1 },
];
const TRIP = { stops: STOPS, travel: 'drive', start: START, finish: START, at: 0, passenger: null };
const STATIONS = [{ id: PIN.id, fm_station: '106.7' }, { id: 'd3', fm_station: null }];

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

type Locks = { taken: number; released: number };

/** Records the browser's screen wake lock, and the maps links the page opens. */
async function watchPage(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { locks: Locks; opened: string[] };
    w.locks = { taken: 0, released: 0 };
    w.opened = [];
    window.open = ((url: string) => (w.opened.push(String(url)), null)) as typeof window.open;
    Object.defineProperty(navigator, 'wakeLock', {
      value: { request: async () => (w.locks.taken++, { release: async () => void w.locks.released++, addEventListener() {} }) },
    });
  });
}

const locks = (page: Page) => page.evaluate(() => (window as unknown as { locks: Locks }).locks);
const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened);

/** Opens drive mode on a trip kept on the phone, as Start leaves it. */
async function openDrive(page: Page, mocks: Mocks = {}, stations: unknown = STATIONS) {
  await watchPage(page);
  // Kept only once, so a reload shows where the trip got to.
  await page.addInitScript((trip) => window.localStorage.getItem('drive-trip') ?? window.localStorage.setItem('drive-trip', trip), JSON.stringify(TRIP));
  const asked: string[] = [];
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], ...mocks }, () => [], {
    '/rest/v1/displays': typeof stations === 'function' ? (stations as PathMock) : () => ({ status: 200, json: stations }),
  });
  page.on('request', (r) => r.url().includes('/rest/v1/displays') && asked.push(new URL(r.url()).search));
  await page.goto('/drive');
  return asked;
}

test('shows the next stop in big type with its station and how far, and keeps the screen awake until End', async ({ page }) => {
  const asked = await openDrive(page);
  await expect(page.getByTestId('drive-progress')).toHaveText('Stop 1 of 3');
  await expect(page.getByTestId('drive-stop')).toHaveText('Maple Street Lights');
  await expect(page.getByTestId('drive-fm')).toHaveText('Tune to 106.7 FM');
  await expect(page.getByTestId('drive-away')).toHaveText('About 5 min away');
  expect(decodeURIComponent(asked[0])).toContain(`id=in.(${PIN.id},d3)`);
  expect(await locks(page)).toEqual({ taken: 1, released: 0 });
  // Every target is at least 56 points.
  for (const name of ['End drive mode', 'Navigate to Maple Street Lights', 'Skip to the next stop']) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect(box!.height, name).toBeGreaterThanOrEqual(56);
    expect(box!.width, name).toBeGreaterThanOrEqual(56);
  }
  // The darkest colors: a black screen.
  expect(await page.getByTestId('drive-mode').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(0, 0, 0)');

  await page.getByRole('button', { name: 'End drive mode' }).click();
  await expect(page.getByRole('button', { name: 'Best route here' })).toBeVisible();
  expect(await locks(page)).toEqual({ taken: 1, released: 1 });
  expect(await page.evaluate(() => window.localStorage.getItem('drive-trip'))).toBeNull();
});

test('a computer gets no Waze, and an Android phone no Apple Maps', async ({ browser }) => {
  for (const [userAgent, apps] of [[undefined, ['Google Maps', 'Apple Maps']], [ANDROID, ['Google Maps', 'Waze']]] as const) {
    const page = await (await browser.newContext({ userAgent })).newPage();
    await openDrive(page);
    await page.getByRole('button', { name: 'Navigate to Maple Street Lights' }).click();
    await expect(page.getByRole('group', { name: 'Open directions in' }).getByRole('button')).toHaveText([...apps]);
    await page.context().close();
  }
});

test('Previous stop undoes a skipped stop, and is gone at stop 1', async ({ page }) => {
  await openDrive(page);
  const previous = page.getByRole('button', { name: 'Back to the previous stop' });
  await expect(previous).toHaveCount(0);
  await page.getByRole('button', { name: 'Skip to the next stop' }).dblclick();
  await expect(page.getByTestId('drive-progress')).toHaveText('Stop 3 of 3');
  await previous.click();
  await expect(page.getByTestId('drive-progress')).toHaveText('Stop 2 of 3');
  await expect(page.getByTestId('drive-stop')).toHaveText('Candy Ln');
  await page.reload();
  await expect(page.getByTestId('drive-stop')).toHaveText('Candy Ln');
  // By keyboard: the button goes at stop 1, and focus moves on to Next stop.
  await previous.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('drive-stop')).toHaveText('Maple Street Lights');
  await expect(previous).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Skip to the next stop' })).toBeFocused();
});

test.describe('on an iPhone', () => {
  test.use({ userAgent: IPHONE });

  test('Navigate opens this stop in Google Maps, Apple Maps or Waze; Next stop moves on to the way back', async ({ page }) => {
    await openDrive(page);
    const navigate = page.getByRole('button', { name: 'Navigate to Maple Street Lights' });
    await expect(navigate).toHaveAttribute('aria-expanded', 'false');
    await navigate.click();
    await expect(navigate).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Open directions in Google Maps' }).click();
    await page.getByRole('button', { name: 'Open directions in Apple Maps' }).click();
    await page.getByRole('button', { name: 'Open directions in Waze' }).click();
    expect(await opened(page)).toEqual([
      'https://www.google.com/maps/dir/?api=1&destination=44.970000%2C-93.200000&travelmode=driving',
      'https://maps.apple.com/?daddr=44.970000,-93.200000&dirflg=d',
      'https://waze.com/ul?ll=44.970000,-93.200000&navigate=yes',
    ]);

    await page.getByRole('button', { name: 'Skip to the next stop' }).click();
    await expect(page.getByTestId('drive-progress')).toHaveText('Stop 2 of 3');
    await expect(page.getByTestId('drive-stop')).toHaveText('Candy Ln');
    // A street has no one display to check in to, and no station.
    await expect(page.getByRole('button', { name: /^Lit:/ })).toHaveCount(0);
    await expect(page.getByTestId('drive-fm')).toHaveCount(0);
    await page.getByRole('button', { name: 'Skip to the next stop' }).click();
    await expect(page.getByTestId('drive-stop')).toHaveText('Oak Avenue Glow');
    // Without the phone's location there is no display to check in to.
    await expect(page.getByRole('button', { name: /^(Lit|Dark):/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Skip to the next stop' }).click();
    await expect(page.getByTestId('drive-progress')).toHaveText('All 3 stops done');
    await expect(page.getByText("That's every stop.")).toBeVisible();
    await page.getByRole('button', { name: 'Navigate back to the start' }).click();
    await page.getByRole('button', { name: 'Open directions in Waze' }).click();
    expect((await opened(page)).at(-1)).toBe('https://waze.com/ul?ll=44.960000,-93.210000&navigate=yes');

    // The place in the trip is kept on the phone.
    await page.reload();
    await expect(page.getByTestId('drive-progress')).toHaveText('All 3 stops done');
  });
});

test.describe('with location allowed', () => {
  test.use({ geolocation: { latitude: START.lat, longitude: START.lng }, permissions: ['geolocation'] });

  test('moves on within 150 m, and a passenger checks in to the display in front of them, wherever the card is', async ({ page, context }) => {
    await signIn(page);
    const sent: Record<string, unknown>[] = [];
    await openDrive(page, { check_in: (args) => (sent.push(args), 'lit') });
    await expect(page.getByTestId('drive-progress')).toHaveText('Stop 1 of 3');
    // About 130 m short of the house.
    await context.setGeolocation({ latitude: PIN.lat - 0.0012, longitude: PIN.lng });
    await expect(page.getByTestId('drive-progress')).toHaveText('Stop 2 of 3');
    await expect(page.getByTestId('drive-stop')).toHaveText('Candy Ln');
    await expect(page.getByText('Is Maple Street Lights lit?')).toBeVisible();
    // The card has moved on, but the station playing outside is the house in front of them.
    await expect(page.getByTestId('drive-fm-here')).toHaveText('Maple Street Lights: Tune to 106.7 FM');

    await page.getByRole('button', { name: 'Lit: Maple Street Lights is lit tonight' }).click();
    await expect(page.getByText('Are you a passenger?')).toBeVisible();
    expect(sent).toHaveLength(0);
    await page.getByRole('button', { name: 'Yes, I am a passenger' }).click();
    await expect(page.getByText('Thanks: marked lit tonight.')).toBeVisible();
    expect(sent).toEqual([{ p_display: PIN.id, p_lng: PIN.lng, p_lat: PIN.lat - 0.0012, p_state: 'lit' }]);
    // Asked once a trip.
    await page.getByRole('button', { name: 'Dark: Maple Street Lights is dark tonight' }).click();
    await expect.poll(() => sent.length).toBe(2);
    await expect(page.getByText('Are you a passenger?')).toHaveCount(0);

    // Next stop by hand still checks in to the house the family is at, not the one on the card.
    await page.getByRole('button', { name: 'Skip to the next stop' }).click();
    await expect(page.getByTestId('drive-stop')).toHaveText('Oak Avenue Glow');
    await expect(page.getByText('Is Maple Street Lights lit?')).toBeVisible();
    // Away from every display there is nothing to check in to.
    await context.setGeolocation({ latitude: START.lat, longitude: START.lng });
    await expect(page.getByRole('button', { name: /^(Lit|Dark):/ })).toHaveCount(0);
  });

  test('a rough fix says it waits for a closer location, and moves nothing', async ({ page, context }) => {
    await context.setGeolocation({ latitude: PIN.lat, longitude: PIN.lng, accuracy: 400 });
    await openDrive(page);
    await expect(page.getByText('Waiting for a closer location to check in…')).toBeVisible();
    await expect(page.getByTestId('drive-progress')).toHaveText('Stop 1 of 3');
    await expect(page.getByRole('button', { name: /^(Lit|Dark):/ })).toHaveCount(0);
    await context.setGeolocation({ latitude: PIN.lat, longitude: PIN.lng, accuracy: 10 });
    await expect(page.getByTestId('drive-progress')).toHaveText('Stop 2 of 3');
    await expect(page.getByText('Waiting for a closer location to check in…')).toHaveCount(0);
  });

  test('a driver who answers No never sees Lit or Dark again on this trip', async ({ page, context }) => {
    await context.setGeolocation({ latitude: PIN.lat, longitude: PIN.lng });
    await openDrive(page);
    await expect(page.getByTestId('drive-progress')).toHaveText('Stop 2 of 3');
    // By keyboard: the question takes focus from the button it replaced, and the answer hands it on.
    await page.getByRole('button', { name: 'Dark: Maple Street Lights is dark tonight' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Yes, I am a passenger' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'No, I am driving' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: /^(Lit|Dark):/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Skip to the next stop' })).toBeFocused();
    await expect(page.getByRole('button', { name: "Open the kids' light hunt" }), 'the hunt is for passengers').toHaveCount(0);
    await page.getByRole('button', { name: 'Skip to the next stop' }).click();
    await expect(page.getByTestId('drive-stop')).toHaveText('Oak Avenue Glow');
    await expect(page.getByRole('button', { name: /^(Lit|Dark):/ })).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('drive-stop')).toHaveText('Oak Avenue Glow');
    await expect(page.getByRole('button', { name: /^(Lit|Dark):/ })).toHaveCount(0);
  });
});

test('with no route kept on the phone, it says so and goes back to the map', async ({ page }) => {
  await watchPage(page);
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  await page.goto('/drive');
  await expect(page.getByText('No route is loaded. Plan one on the map, then tap Start.')).toBeVisible();
  expect((await locks(page)).taken, 'no screen lock with no route').toBe(0);
  await page.getByRole('button', { name: 'Back to the map' }).click();
  await expect(page.getByRole('button', { name: 'Best route here' })).toBeVisible();
});

test('Start on a planned route opens drive mode at its first stop', async ({ page }) => {
  await watchPage(page);
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], route_stops: STOPS }, () => [], {
    '/rest/v1/displays': () => ({ status: 200, json: STATIONS }),
  });
  await mockRouting(page);
  await page.goto('/?at=44.97000,-93.20000,14.00');
  await page.getByRole('button', { name: 'Best route here' }).click();
  const first = await page.getByTestId('route-stop-1').getAttribute('aria-label');
  // A double tap opens one drive screen, so one End is back at the route.
  await page.getByRole('button', { name: 'Start: go stop by stop in drive mode' }).dblclick();
  await expect(page).toHaveURL(/\/drive$/);
  await expect(page.getByTestId('drive-progress')).toHaveText('Stop 1 of 3');
  expect(first).toContain(await page.getByTestId('drive-stop').textContent());
  // Back returns to the route.
  await page.getByRole('button', { name: 'End drive mode' }).click();
  await expect(page.getByTestId('route-summary')).toBeVisible();
});

test('Start on a tour opens drive mode at stop 1, with no way back to a start it never had', async ({ page }) => {
  await watchPage(page);
  const id = '20000000-0000-4000-8000-000000000001';
  unmocked = await mockBackend(page, {
    tour_detail: { id, name: 'Lake loop', travel: 'drive', season: 'christmas', created_at: '2026-12-01T00:00:00Z', handle: 'glowfan', mine: false, is_demo: false, star_count: 0, starred: false, stops: STOPS },
  }, () => [], { '/rest/v1/displays': () => ({ status: 200, json: STATIONS }) });
  await mockRouting(page);
  await page.goto(`/tour/${id}`);
  await page.getByRole('button', { name: 'Start: go stop by stop in drive mode' }).click();
  await expect(page.getByTestId('drive-stop')).toHaveText('Maple Street Lights');
  // A tour starts at stop 1, so there is nothing to measure the first stop from.
  await expect(page.getByTestId('drive-away')).toHaveCount(0);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Skip to the next stop' }).click();
  await expect(page.getByRole('button', { name: 'End the drive' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Navigate/ })).toHaveCount(0);
});

// In a car the signal often returns with no "online" event, so the stations are asked for again on a timer.
test('a drive that opens without signal shows the stations once the signal comes back', async ({ page }) => {
  let signal = false;
  let failed = 0;
  await openDrive(page, {}, () => (signal ? { status: 200, json: STATIONS } : (failed++, { status: 503, json: { message: 'no signal' } })));
  await expect(page.getByTestId('drive-stop')).toHaveText('Maple Street Lights');
  // The database client tries 4 times over a few seconds before it gives up.
  await expect.poll(() => failed, { timeout: 15_000 }).toBe(4);
  await expect(page.getByTestId('drive-fm')).toHaveCount(0);
  signal = true;
  await expect(page.getByTestId('drive-fm')).toHaveText('Tune to 106.7 FM', { timeout: 20_000 });
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });

  test('a route that has loaded keeps working without signal, also after a reload', async ({ page, context }) => {
    let offline = false;
    await context.route(`${MOCK_TILES}/**`, (route) => (offline ? route.abort('internetdisconnected') : route.fulfill({ status: 200, body: '' })));
    await openDrive(page);
    await expect(page.getByTestId('drive-fm')).toHaveText('Tune to 106.7 FM');
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
    await expect.poll(() => page.evaluate(() => JSON.parse(window.localStorage.getItem('drive-trip') ?? '{}').stations)).toEqual({ [PIN.id]: '106.7' });

    offline = true;
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('drive-stop')).toHaveText('Maple Street Lights');
    await expect(page.getByTestId('drive-fm')).toHaveText('Tune to 106.7 FM');
    await page.getByRole('button', { name: 'Skip to the next stop' }).click();
    await expect(page.getByTestId('drive-progress')).toHaveText('Stop 2 of 3');
    await context.setOffline(false);
  });
});
