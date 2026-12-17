import { expect, type Page, test } from '@playwright/test';

import { CENTER, DETAIL, mockBackend, type Mocks, mockRouting, PIN, rpcError } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const METERS_PER_MILE = 1609.344;
// After dusk on a December night, so every stop with unknown hours is on.
const EVENING = new Date(2026, 11, 20, 19, 0);

const STOPS = [
  { kind: 'street', id: '41', slug: null, title: 'Candy Ln', city: 'Edina', lng: CENTER.lng + 0.004, lat: CENTER.lat + 0.002, displays: 6, lit: 4, popular: 18, lights: 10, lights_on: null, lights_off: null },
  { kind: 'display', id: PIN.id, slug: PIN.slug, title: PIN.title, city: 'Minneapolis', lng: PIN.lng, lat: PIN.lat, displays: 1, lit: 1, popular: 9, lights: 2, lights_on: null, lights_off: null },
  // Off at 6:30 p.m., so tonight's route leaves it out.
  { kind: 'display', id: 'd3', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Minneapolis', lng: CENTER.lng - 0.006, lat: CENTER.lat - 0.002, displays: 1, lit: 0, popular: 4, lights: 1, lights_on: '16:00', lights_off: '18:30' },
];

type Asked = Record<string, unknown>[];

/** Open-Meteo's current conditions; null fails the call. */
async function mockWeather(page: Page, now: { temperature_2m: number; wind_speed_10m: number } | null) {
  const asked: string[] = [];
  await page.route('https://api.open-meteo.com/**', (route) => {
    asked.push(route.request().url());
    return now ? route.fulfill({ json: { current: now } }) : route.fulfill({ status: 503, body: '' });
  });
  return asked;
}

async function start(page: Page, mocks: Mocks, opts: { at?: Date; weather?: { temperature_2m: number; wind_speed_10m: number } | null } = {}) {
  await page.clock.install({ time: opts.at ?? EVENING });
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], search_displays: [], display_detail: DETAIL, ...mocks });
  // mockBackend hides the card for other tests; this spec shows it.
  await page.addInitScript(() => window.localStorage.removeItem('tonight-hidden'));
  const routing = await mockRouting(page);
  const weather = await mockWeather(page, opts.weather === undefined ? { temperature_2m: 20, wind_speed_10m: 5 } : opts.weather);
  await page.goto('/?at=44.97000,-93.20000,14.00');
  return { routing, weather };
}

const stops = (asked: Asked, rows: unknown = STOPS) => (args: Record<string, unknown>) => {
  asked.push(args);
  return rows;
};

test.describe('around me', () => {
  test.use({ geolocation: { latitude: 44.971234, longitude: -93.201234 }, permissions: ['geolocation'] });

  test('after 4 p.m. the card plans a 60-minute drive past lights that are on, back home, and Go starts drive mode', async ({ page }) => {
    const asked: Asked = [];
    const { routing, weather } = await start(page, { route_stops: stops(asked) });
    const card = page.getByTestId('tonight-card');
    // Two stops, 2 minutes apart by the mock router's 1,500-second path, plus 3 minutes at each: 31 minutes.
    await expect(card.getByTestId('tonight-line')).toHaveText('31-minute drive · 7 displays · home by 7:31 pm');
    expect(asked.at(-1)).toMatchObject({ p_goal: 'lights', p_tonight: true, p_season: 'christmas', p_area: { type: 'Point', coordinates: [-93.201, 44.971] } });
    expect(asked.at(-1)!.p_meters).toBeCloseTo(5 * METERS_PER_MILE, 3);
    expect(routing).toEqual(['table', 'route']);
    const w = new URL(weather[0]);
    expect([w.searchParams.get('latitude'), w.searchParams.get('longitude')], 'the weather service gets about 1 km').toEqual(['44.97', '-93.20']);
    await expect(card.getByTestId('tonight-cold')).toHaveCount(0);

    await card.getByRole('button', { name: "Go: start tonight's drive" }).click();
    await expect(page).toHaveURL(/\/drive$/);
    await expect(page.getByTestId('drive-progress')).toHaveText('Stop 1 of 2');
    await expect(page.getByTestId('drive-stop')).not.toHaveText('Oak Avenue Glow');
    expect(routing, 'Go drives the route already planned').toEqual(['table', 'route']);
    const trip = await page.evaluate(() => JSON.parse(window.localStorage.getItem('drive-trip')!));
    expect(trip.stops).toHaveLength(2);
    expect(trip.finish, 'the drive ends back at the start').toEqual(trip.start);
  });

  test('a cold night says so, and Change opens the planner with tonight\'s settings and only driving', async ({ page }) => {
    await start(page, { route_stops: STOPS }, { weather: { temperature_2m: -5, wind_speed_10m: 20 } });
    const card = page.getByTestId('tonight-card');
    await expect(card.getByTestId('tonight-cold')).toHaveText('It feels like −29 °F out: a night to see the lights from the car.');
    await card.getByRole('button', { name: "Change tonight's route" }).click();
    const planner = page.getByTestId('route-planner');
    await expect(planner.getByRole('button', { name: 'Around me' })).toHaveAttribute('aria-pressed', 'true');
    await expect(planner.getByRole('button', { name: 'Most lights' })).toHaveAttribute('aria-pressed', 'true');
    await expect(planner.getByRole('button', { name: '60 min' })).toHaveAttribute('aria-pressed', 'true');
    await expect(planner.getByRole('button', { name: 'Drive', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(planner.getByRole('button', { name: 'Walk', exact: true })).toHaveCount(0);
    await expect(planner.getByRole('button', { name: 'Date night' })).toHaveCount(0);
    await expect(planner.getByText('Too cold to walk tonight, so walking and Date night are off.')).toBeVisible();
    await expect(planner.getByText('Tonight: only lights seen this season')).toBeVisible();
  });

  test('before dusk, the planner opened by Change says when to leave', async ({ page }) => {
    await start(page, { route_stops: STOPS }, { at: new Date(2026, 11, 20, 16, 20) });
    const card = page.getByTestId('tonight-card');
    await expect(card.getByTestId('tonight-line')).toContainText('Leave at 5:');
    await card.getByRole('button', { name: "Change tonight's route" }).click();
    await page.getByTestId('route-planner').getByRole('button', { name: 'Plan route' }).click();
    const result = page.getByTestId('route-result');
    await expect(result).toBeVisible();
    await expect(result.getByTestId('route-leave')).toHaveText(/^Leave at 5:\d\d pm, as the lights come on\.$/);
  });

  test('once the time to leave has passed, the card and the planner stop saying "Leave at" without a reload', async ({ page }) => {
    await start(page, { route_stops: STOPS }, { at: new Date(2026, 11, 20, 16, 20) });
    const card = page.getByTestId('tonight-card');
    await expect(card.getByTestId('tonight-line')).toContainText('Leave at 5:');
    await card.getByRole('button', { name: "Change tonight's route" }).click();
    await page.getByTestId('route-planner').getByRole('button', { name: 'Plan route' }).click();
    const result = page.getByTestId('route-result');
    await expect(result.getByTestId('route-leave')).toBeVisible();
    await page.clock.fastForward('55:00');
    await expect(result.getByTestId('route-leave')).toHaveCount(0);
    await page.getByRole('button', { name: /back/i }).first().click();
    await expect(page.getByTestId('tonight-line')).not.toContainText('Leave at');
  });

  test('a failed weather call shows no weather line', async ({ page }) => {
    await start(page, { route_stops: STOPS }, { weather: null });
    await expect(page.getByTestId('tonight-line')).toBeVisible();
    await expect(page.getByTestId('tonight-cold')).toHaveCount(0);
  });

  test('with nothing lit nearby, it says so and looks 10 miles out', async ({ page }) => {
    const asked: Asked = [];
    await start(page, { route_stops: stops(asked, []) });
    const card = page.getByTestId('tonight-card');
    await expect(card.getByText('Nothing confirmed lit near you yet tonight.')).toBeVisible();
    await card.getByRole('button', { name: 'Look 10 miles out' }).click();
    await expect.poll(() => asked.at(-1)?.p_meters).toBeCloseTo(10 * METERS_PER_MILE, 3);
    await expect(card.getByRole('button', { name: 'Look 10 miles out' })).toHaveCount(0);
  });

  // 4.1.3: the empty night and the ready route are read from one status region that stays on the page.
  test('the empty night and the route that follows are read from the same status region', async ({ page }) => {
    const asked: Asked = [];
    await start(page, { route_stops: (args) => (asked.push(args), asked.length > 1 ? STOPS : []) });
    const card = page.getByTestId('tonight-card');
    const region = card.getByRole('status');
    await expect(region).toHaveText('Nothing confirmed lit near you yet tonight.');
    const kept = await region.elementHandle();
    await card.getByRole('button', { name: 'Look 10 miles out' }).click();
    await expect(card.getByTestId('tonight-line')).toBeVisible();
    expect(await kept!.evaluate((e) => (e.isConnected ? e.textContent : 'gone'))).toContain('31-minute drive');
  });

  test('a failed plan says so and can try again', async ({ page }) => {
    let fail = true;
    await start(page, { route_stops: () => (fail ? rpcError(500, 'down') : STOPS) });
    const card = page.getByTestId('tonight-card');
    await expect(card.getByText("Could not plan tonight's route.")).toBeVisible();
    fail = false;
    await card.getByRole('button', { name: 'Try again' }).click();
    await expect(card.getByTestId('tonight-line')).toBeVisible();
  });

  test('Not tonight hides the card and remembers the night on the device', async ({ page }) => {
    await start(page, { route_stops: STOPS });
    await page.getByRole('button', { name: 'Not tonight: hide this until tomorrow' }).click();
    await expect(page.getByTestId('tonight-card')).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.getItem('tonight-hidden'))).toBe('2026-12-20');
  });

  test('Undo after Not tonight brings the card back and forgets the night', async ({ page }, info) => {
    await start(page, { route_stops: STOPS });
    await page.getByRole('button', { name: 'Not tonight: hide this until tomorrow' }).click();
    await expect(page.getByText('Hidden until tomorrow.')).toBeVisible();
    await page.screenshot({ path: info.outputPath('tonight-hidden.png') });
    const undo = page.getByRole('button', { name: 'Undo: show Tonight again' });
    await expect(undo).toBeFocused();
    await undo.click();
    await expect(page.getByTestId('tonight-line')).toBeVisible();
    await expect(page.getByText('Hidden until tomorrow.')).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.getItem('tonight-hidden'))).toBeNull();
  });

  test('with the route planner open after Not tonight, the sheet drops to the plain lowest stop', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'the sheet is a phone layout');
    await start(page, { route_stops: STOPS });
    await page.getByRole('button', { name: 'Not tonight: hide this until tomorrow' }).click();
    await expect(page.getByText('Hidden until tomorrow.')).toBeVisible();
    await page.getByRole('button', { name: 'Plan a lights route' }).click();
    await expect(page.getByTestId('route-planner')).toBeVisible();
    const handle = page.getByTestId('sheet-handle');
    for (let i = 0; i < 3 && (await handle.getAttribute('aria-label')) !== 'Expand the panel'; i++) await handle.click();
    await expect.poll(async () => Math.round((await page.getByTestId('sheet').boundingBox())!.height)).toBeLessThan(200);
  });

  test('on a small phone, "Hidden until tomorrow." and its Undo stay on the screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await start(page, { route_stops: STOPS });
    await page.getByRole('button', { name: 'Not tonight: hide this until tomorrow' }).click();
    await expect(page.getByText('Hidden until tomorrow.')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Undo: show Tonight again' })).toBeInViewport({ ratio: 1 });
  });

  test('with the card up, Go is the one gold button; Best route here turns gold once the card is hidden', async ({ page }) => {
    await start(page, { route_stops: STOPS });
    const gold = 'rgb(255, 209, 102)';
    const best = page.getByRole('button', { name: 'Best route here' });
    await expect(page.getByRole('button', { name: "Go: start tonight's drive" })).toHaveCSS('background-color', gold);
    await expect(best).not.toHaveCSS('background-color', gold);
    await page.getByRole('button', { name: 'Not tonight: hide this until tomorrow' }).click();
    await expect(best).toHaveCSS('background-color', gold);
  });

  test('before 4 p.m. there is no card', async ({ page }) => {
    await start(page, { route_stops: STOPS }, { at: new Date(2026, 11, 20, 15, 0) });
    await expect(page.getByRole('button', { name: 'Best route here' })).toBeVisible();
    await expect(page.getByTestId('tonight-card')).toHaveCount(0);
  });

  test('a map left open through 4 p.m. shows the card then, without a reload or a pan', async ({ page }) => {
    await start(page, { route_stops: STOPS }, { at: new Date(2026, 11, 20, 15, 58) });
    await expect(page.getByRole('button', { name: 'Best route here' })).toBeVisible();
    await expect(page.getByTestId('tonight-card')).toHaveCount(0);
    await page.clock.fastForward('03:00');
    await expect(page.getByTestId('tonight-card')).toBeVisible();
  });
});

test('with location refused, the card plans around the map center and says "back by"', async ({ page }) => {
  const asked: Asked = [];
  await start(page, { route_stops: stops(asked) });
  await expect(page.getByTestId('tonight-line')).toHaveText(/ · back by 7:31 pm$/);
  expect(asked.at(-1)).toMatchObject({ p_tonight: true, p_area: { type: 'Point', coordinates: [-93.2, 44.97] } });
});

test('with location refused, the card follows the map once it moves more than a mile', async ({ page }) => {
  const asked: Asked = [];
  await start(page, { route_stops: stops(asked) });
  await expect(page.getByTestId('tonight-line')).toHaveText(/ · back by 7:31 pm$/);
  const map = page.locator('canvas.maplibregl-canvas');
  await map.focus();
  // Each arrow pans 100 px, about 340 m at zoom 14: one press keeps the route, six move it.
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/at=44\.97000(,|%2C)-93\.19/);
  expect(asked.at(-1)).toMatchObject({ p_area: { coordinates: [-93.2, 44.97] } });
  for (let i = 0; i < 5; i++) {
    const before = page.url();
    await page.keyboard.press('ArrowRight');
    await expect(page).not.toHaveURL(before);
  }
  await expect.poll(() => (asked.at(-1)!.p_area as { coordinates: number[] }).coordinates[0]).toBeGreaterThan(-93.18);
});

test('with location refused, the route planned from Change also comes back to the start', async ({ page }) => {
  await start(page, { route_stops: STOPS });
  await page.getByTestId('tonight-card').getByRole('button', { name: "Change tonight's route" }).click();
  const planner = page.getByTestId('route-planner');
  await expect(planner.getByRole('button', { name: 'Around a place' })).toHaveAttribute('aria-pressed', 'true');
  await planner.getByRole('button', { name: 'Plan route' }).click();
  await expect(page.getByTestId('route-result').getByText('Then back to the start')).toBeVisible();
});
