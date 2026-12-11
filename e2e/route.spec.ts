import { expect, type Page, test } from '@playwright/test';

import { CENTER, DETAIL, type Geocode, mockBackend, type Mocks, mockRouting, PIN, rpcError, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const METERS_PER_MILE = 1609.344;

// Shaped like the DEV demo data: a hot street folded into one stop and lone displays around it.
const STOPS = [
  { kind: 'street', id: '41', slug: null, title: 'Candy Ln', city: 'Edina', lng: CENTER.lng + 0.004, lat: CENTER.lat + 0.002, displays: 6, lit: 4, popular: 18, lights: 10 },
  { kind: 'display', id: PIN.id, slug: PIN.slug, title: PIN.title, city: 'Minneapolis', lng: PIN.lng, lat: PIN.lat, displays: 1, lit: 1, popular: 9, lights: 2 },
  { kind: 'display', id: 'd3', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Minneapolis', lng: CENTER.lng - 0.006, lat: CENTER.lat - 0.002, displays: 1, lit: 0, popular: 4, lights: 1 },
];

const EDINA = { geometry: { coordinates: [-93.35, 44.89] }, properties: { type: 'city', name: 'Edina', state: 'Minnesota', country: 'United States' } };
const MALL = { geometry: { coordinates: [-93.24, 44.85] }, properties: { type: 'other', name: 'Mall of America', city: 'Bloomington', state: 'Minnesota', country: 'United States' } };
const geocode: Geocode = (q) => (q.toLowerCase().startsWith('edi') ? [EDINA] : q.toLowerCase().startsWith('mall') ? [MALL] : []);

type Asked = Record<string, unknown>[];
const candidates = (asked: Asked, rows: unknown = STOPS) => (args: Record<string, unknown>) => {
  asked.push(args);
  return rows;
};

/** Records the links the page opens instead of leaving it. */
async function catchLinks(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = ((url: string) => {
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
}

async function start(page: Page, mocks: Mocks, opts: { fail?: boolean } = {}) {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], search_displays: [], display_detail: DETAIL, ...mocks }, geocode);
  const calls = await mockRouting(page, opts);
  await catchLinks(page);
  await page.goto('/?at=44.97000,-93.20000,14.00');
  return calls;
}

/** On phones the planner is in the bottom sheet; open it all the way. */
async function openPlanner(page: Page) {
  await page.getByRole('button', { name: 'Plan a lights route' }).click();
  await expect(page.getByTestId('route-planner')).toBeVisible();
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
}

async function plan(page: Page) {
  await page.getByRole('button', { name: /^Plan (route|for this map area again)$/ }).click();
}

test('Best route here plans the map area in one tap, numbers the stops and draws them', async ({ page }) => {
  const asked: Asked = [];
  const calls = await start(page, { route_stops: candidates(asked) });
  await page.getByRole('button', { name: 'Best route here' }).click();
  await expect(page.getByTestId('route-summary')).toHaveText('3 stops · 34 min · 6.1 mi · 8 displays, 5 lit tonight');
  const args = asked.at(-1)!;
  expect(args).toMatchObject({ p_meters: 0, p_goal: 'popular', p_season: 'christmas', p_limit: 60 });
  const ring = (args.p_area as { type: string; coordinates: number[][][] });
  expect(ring.type).toBe('Polygon');
  expect(ring.coordinates[0][0][0]).toBeLessThan(CENTER.lng);
  expect(ring.coordinates[0][2][1]).toBeGreaterThan(CENTER.lat);
  expect(calls).toEqual(['table', 'route']);
  await expect(page.locator('[data-route-stops="3"]')).toHaveCount(1);
  await expect(page.getByTestId('route-stop-1')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Stop \d: Candy Ln, A street with 6 displays · Edina · 4 lit tonight\. Show on the map$/ })).toBeVisible();
  await expect(page.getByText('Times are estimates')).toHaveCount(0);

  await page.getByRole('button', { name: 'Open in Google Maps' }).click();
  await page.getByRole('button', { name: 'Open in Apple Maps' }).click();
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  const google = new URL(opened[0]);
  expect(google.origin + google.pathname).toBe('https://www.google.com/maps/dir/');
  expect(google.searchParams.get('origin')).toBeNull();
  expect(google.searchParams.get('waypoints')!.split('|')).toHaveLength(2);
  expect(google.searchParams.get('travelmode')).toBe('driving');
  const apple = new URL(opened[1]);
  expect(apple.origin + apple.pathname).toBe('https://maps.apple.com/directions');
  expect(apple.searchParams.get('source')).toBeNull();
  expect(apple.searchParams.getAll('waypoint')).toEqual(google.searchParams.get('waypoints')!.split('|'));
  expect(apple.searchParams.get('destination')).toBe(google.searchParams.get('destination'));
  expect(apple.searchParams.get('mode')).toBe('driving');
});

test('a stop opens its display, and Back returns to the same route', async ({ page }) => {
  await start(page, { route_stops: STOPS });
  await page.getByRole('button', { name: 'Best route here' }).click();
  const row = page.getByRole('button', { name: /Maple Street Lights.*Open$/ });
  await row.click();
  await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/);
  await page.getByRole('button', { name: '‹ Back to the route' }).click();
  await expect(page.getByTestId('route-summary')).toBeVisible();
  await expect(page.locator('[data-route-stops="3"]')).toHaveCount(1);
  await page.getByRole('button', { name: '‹ Back to the map' }).click();
  await expect(page.locator('[data-route-stops="0"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Best route here' })).toBeVisible();
  // Opened again from the list, the planner waits for a choice instead of planning by itself.
  await page.getByRole('button', { name: 'Plan a lights route' }).click();
  await expect(page.getByRole('button', { name: 'Plan route' })).toBeVisible();
  await expect(page.getByTestId('route-summary')).toHaveCount(0);
});

test('a route planned with the sheet open still fits the map to it', async ({ page }) => {
  await start(page, { route_stops: STOPS });
  await openPlanner(page);
  await plan(page);
  await expect(page.getByTestId('route-summary')).toBeVisible();
  await expectRouteInView(page);
});

test('Best route here fits the whole route above the sheet it raises', async ({ page }) => {
  await start(page, { route_stops: STOPS });
  await page.getByRole('button', { name: 'Best route here' }).click();
  await expect(page.getByTestId('route-summary')).toBeVisible();
  await expectRouteInView(page);
});

/** The route's on-screen box sits under the search and chips and above a phone's sheet, or right of the side panel. */
async function expectRouteInView(page: Page) {
  const map = page.locator('[data-route-stops="3"]');
  const sheet = page.getByTestId('sheet-handle');
  const phone = (await sheet.count()) > 0;
  const top = phone ? await page.getByTestId('filter-bar').evaluate((e) => e.getBoundingClientRect().bottom) : 0;
  const left = phone ? 0 : await page.getByTestId('side-panel').evaluate((e) => e.getBoundingClientRect().right);
  await expect.poll(async () => {
    const box = await map.getAttribute('data-route-box');
    if (!box) return 'no route box';
    // The box is in the map element's own pixels; the desktop map starts at the side panel's edge.
    const at = await map.evaluate((e) => e.getBoundingClientRect());
    const [x0, x1] = [0, 2].map((i) => Number(box.split(',')[i]) + at.left);
    const [y0, y1] = [1, 3].map((i) => Number(box.split(',')[i]) + at.top);
    const bottom = phone ? await sheet.evaluate((e) => e.getBoundingClientRect().top) : page.viewportSize()!.height;
    return x0 >= left && y0 >= top && x1 <= page.viewportSize()!.width && y1 <= bottom ? 'in view' : `${[x0, y0, x1, y1]} outside ${left},${top},${bottom}`;
  }, { timeout: 10_000 }).toBe('in view');
}

test.describe('with location on', () => {
  test.use({ geolocation: { latitude: 44.98, longitude: -93.21 }, permissions: ['geolocation'] });

  test('around me plans within the distance from my location; most lights and walking change the plan', async ({ page }) => {
    const asked: Asked = [];
    const calls = await start(page, { route_stops: candidates(asked) });
    await openPlanner(page);
    await page.getByRole('button', { name: 'Around me' }).click();
    await page.getByRole('button', { name: 'Within 3 miles' }).click();
    await plan(page);
    await expect(page.getByTestId('route-summary')).toBeVisible();
    expect(asked.at(-1)).toMatchObject({ p_area: { type: 'Point', coordinates: [-93.21, 44.98] }, p_goal: 'popular' });
    expect(asked.at(-1)!.p_meters as number).toBeCloseTo(3 * METERS_PER_MILE, 3);

    await page.getByRole('button', { name: 'Most lights' }).click();
    await expect.poll(() => asked.at(-1)!.p_goal).toBe('lights');
    // Each drive plan asks the road network twice: drive times, then the road path.
    await expect.poll(() => calls.length).toBe(4);
    const before = calls.length;
    await page.getByRole('button', { name: 'Walk', exact: true }).click();
    await expect(page.getByText('Times are estimates; your maps app has the exact walk.')).toBeVisible();
    expect(calls.length).toBe(before);
    await page.getByRole('button', { name: 'Open in Google Maps' }).click();
    const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
    expect(new URL(opened[0]).searchParams.get('travelmode')).toBe('walking');
  });

  test('start to finish plans along the way from my location, ending at the finish', async ({ page }) => {
    const asked: Asked = [];
    await start(page, { route_stops: candidates(asked) });
    await openPlanner(page);
    await page.getByRole('button', { name: 'Start to finish' }).click();
    await plan(page);
    await expect(page.getByText('Choose where you are going.')).toBeVisible();
    await page.getByRole('combobox', { name: 'Finish' }).fill('Mall');
    await page.getByRole('option', { name: /Mall of America/ }).click();
    await page.getByRole('button', { name: 'Up to 3 miles off the way' }).click();
    await expect(page.getByTestId('route-summary')).toBeVisible();
    await expect(page.getByText('Then on to your finish')).toBeVisible();
    const args = asked.at(-1)!;
    expect(args.p_area).toEqual({ type: 'LineString', coordinates: [[-93.21, 44.98], [-93.24, 44.85]] });
    expect(args.p_meters as number).toBeCloseTo(3 * METERS_PER_MILE, 3);
    await page.getByRole('button', { name: 'Open in Google Maps' }).click();
    const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
    expect(new URL(opened[0]).searchParams.get('destination')).toBe('44.850000,-93.240000');
  });
});

test('start to finish with a searched start', async ({ page }) => {
  const asked: Asked = [];
  await start(page, { route_stops: candidates(asked) });
  await openPlanner(page);
  await page.getByRole('button', { name: 'Start to finish' }).click();
  await page.getByRole('combobox', { name: 'Start' }).fill('Edina');
  await page.getByRole('option', { name: /Edina/ }).click();
  await page.getByRole('combobox', { name: 'Finish' }).fill('Mall');
  await page.getByRole('option', { name: /Mall of America/ }).click();
  await plan(page);
  await expect(page.getByTestId('route-summary')).toBeVisible();
  expect(asked.at(-1)).toMatchObject({ p_area: { type: 'LineString', coordinates: [[-93.35, 44.89], [-93.24, 44.85]] } });
});

test('around a place plans from the searched place', async ({ page }) => {
  const asked: Asked = [];
  await start(page, { route_stops: candidates(asked) });
  await openPlanner(page);
  await page.getByRole('button', { name: 'Around a place' }).click();
  await plan(page);
  await expect(page.getByText('Search for a place to plan around.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Place to plan around' }).fill('Edina');
  await page.getByRole('option', { name: /Edina/ }).click();
  await expect(page.getByTestId('route-summary')).toBeVisible();
  expect(asked.at(-1)).toMatchObject({ p_area: { type: 'Point', coordinates: [-93.35, 44.89] } });
  expect(asked.at(-1)!.p_meters as number).toBeCloseTo(5 * METERS_PER_MILE, 3);
});

test('around home plans from the saved home', async ({ page }) => {
  const asked: Asked = [];
  await signIn(page);
  await start(page, { route_stops: candidates(asked), my_home: [{ lng: -93.25, lat: 44.93 }] });
  await openPlanner(page);
  await page.getByRole('button', { name: 'Around home' }).click();
  await plan(page);
  await expect(page.getByTestId('route-summary')).toBeVisible();
  expect(asked.at(-1)).toMatchObject({ p_area: { type: 'Point', coordinates: [-93.25, 44.93] } });
});

test('without a saved home there is no home choice; around me asks for location', async ({ page }) => {
  await start(page, { route_stops: STOPS });
  await openPlanner(page);
  await expect(page.getByRole('button', { name: 'Around home' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Around me' }).click();
  await plan(page);
  await expect(page.getByText('Turn on your location to plan a route around you.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use my location' })).toBeVisible();
});

test('when routing is down the route still comes, with estimated times', async ({ page }) => {
  await start(page, { route_stops: STOPS }, { fail: true });
  await page.getByRole('button', { name: 'Best route here' }).click();
  await expect(page.getByTestId('route-summary')).toContainText('3 stops · about ');
  await expect(page.getByText('Times are estimates; your maps app has the exact drive.')).toBeVisible();
  await expect(page.locator('[data-route-stops="3"]')).toHaveCount(1);
});

test('no displays in reach, and a failed plan that can be tried again', async ({ page }) => {
  let answer: unknown = [];
  await start(page, { route_stops: () => answer });
  await page.getByRole('button', { name: 'Best route here' }).click();
  await expect(page.getByText('No displays within reach here. Try more time, a wider distance or another area.')).toBeVisible();
  answer = rpcError(500, 'boom');
  await page.getByRole('button', { name: '30 min' }).click();
  await expect(page.getByText('Could not plan a route. Check your connection and try again.')).toBeVisible();
  answer = STOPS;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('route-summary')).toBeVisible();
});

test('zoomed out past a metro, the map area asks to zoom in', async ({ page }) => {
  const asked: Asked = [];
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], route_stops: candidates(asked) });
  await page.goto('/?at=44.97000,-93.20000,6.00');
  await page.getByRole('button', { name: 'Best route here' }).click();
  await expect(page.getByText('Zoom in to plan a route for this area.')).toBeVisible();
  expect(asked).toEqual([]);
});
