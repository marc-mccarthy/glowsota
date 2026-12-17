import { expect, type Page, test } from '@playwright/test';

import { CENTER, DETAIL, mockBackend, type Mocks, mockRouting, type PathMock, PIN, rpcError, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const TOUR_ID = '20000000-0000-4000-8000-000000000001';
const STOPS = [
  { kind: 'street', id: '41', slug: null, title: 'Candy Ln', city: 'Edina', lng: CENTER.lng + 0.004, lat: CENTER.lat + 0.002, displays: 6, lit: 4, popular: 18, lights: 10 },
  { kind: 'display', id: PIN.id, slug: PIN.slug, title: PIN.title, city: 'Minneapolis', lng: PIN.lng, lat: PIN.lat, displays: 1, lit: 1, popular: 9, lights: 2 },
  { kind: 'display', id: 'd3', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Minneapolis', lng: CENTER.lng - 0.006, lat: CENTER.lat - 0.002, displays: 1, lit: 0, popular: 4, lights: 1 },
];
const TOUR = {
  id: TOUR_ID, name: 'Lake loop', travel: 'drive', season: 'christmas', created_at: '2026-12-08T02:00:00Z',
  handle: 'snowfamily', mine: false, is_demo: false, star_count: 7, starred: false, stops: STOPS,
};

/** On phones the planner is in the bottom sheet; open it all the way. */
async function openPlanner(page: Page) {
  await page.getByRole('button', { name: 'Plan a lights route' }).click();
  await expect(page.getByTestId('route-planner')).toBeVisible();
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
}

async function openTour(page: Page, tour: object | null | ((args: Record<string, unknown>) => unknown), mocks: Mocks = {}, paths: Record<string, PathMock> = {}) {
  unmocked = await mockBackend(page, { tour_detail: tour, display_detail: DETAIL, ...mocks }, () => [], paths);
  const calls = await mockRouting(page);
  await page.goto(`/tour/${TOUR_ID}`);
  return calls;
}

test('a planned route saves as a named tour with only its stops, and opens its page', async ({ page }) => {
  await signIn(page);
  const saved: Record<string, unknown>[] = [];
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN],
    route_stops: STOPS,
    save_tour: (args) => {
      saved.push(args);
      return TOUR_ID;
    },
    tour_detail: { ...TOUR, mine: true },
  });
  await mockRouting(page);
  await page.goto('/?at=44.97000,-93.20000,14.00');
  await page.getByRole('button', { name: 'Best route here' }).click();
  const name = page.getByRole('textbox', { name: 'Tour name' });
  await expect(name).toHaveValue('Minneapolis lights, 60 min');
  await expect(page.getByText(/Anyone with the link can see it.*never where you start or finish\./)).toBeVisible();

  await name.fill('ab');
  await page.getByRole('button', { name: 'Save tour' }).click();
  await expect(page.getByText('Give the tour a name of at least 3 letters.')).toBeVisible();
  expect(saved).toHaveLength(0);

  await name.fill('Lake loop');
  await page.getByRole('button', { name: 'Save tour' }).click();
  await expect(page).toHaveURL(new RegExp(`/tour/${TOUR_ID}$`));
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ p_name: 'Lake loop', p_travel: 'drive', p_season: 'christmas' });
  const stops = saved[0].p_stops as { kind: string; id: string }[];
  expect(stops.map((s) => Object.keys(s).sort().join())).toEqual(['id,kind', 'id,kind', 'id,kind']);
  expect(stops.map((s) => s.id).sort()).toEqual(['41', PIN.id, 'd3'].sort());
  await expect(page.getByTestId('tour-page').getByRole('heading', { name: 'Lake loop' })).toBeVisible();
});

test('signed out, the route offers sign-in to save it, back to the same map', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], route_stops: STOPS });
  await mockRouting(page);
  await page.goto('/?at=44.97000,-93.20000,14.00');
  await page.getByRole('button', { name: 'Best route here' }).click();
  await expect(page.getByTestId('route-summary')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Tour name' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign in to save this tour' }).click();
  // Back to the map as it is now, fitted to the route.
  await expect(page).toHaveURL(/\/login\?next=%2F%3Fat%3D[-\d.]+%2C[-\d.]+%2C[\d.]+$/);
});

test('anyone with the link sees the tour, its route and its stops, and can hand it to a maps app', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = ((url: string) => void (window as unknown as { opened: string[] }).opened.push(String(url))) as unknown as typeof window.open;
  });
  const calls = await openTour(page, TOUR);
  await expect(page.getByTestId('tour-page').getByRole('heading', { name: 'Lake loop' })).toBeVisible();
  await expect(page.getByText('A driving tour by snowfamily')).toBeVisible();
  await expect(page.getByTestId('tour-summary')).toHaveText('3 stops · 34 min · 6.1 mi · 8 displays, 5 lit tonight');
  expect(calls).toEqual(['route']);
  await expect(page.locator('[data-route-stops="3"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Star, 7 stars' })).toBeVisible();
  // Only the owner may change a tour.
  await expect(page.getByRole('button', { name: /Take .* off the tour/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete this tour' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Open in Google Maps' }).click();
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(new URL(opened[0]).searchParams.get('waypoints')!.split('|')).toHaveLength(2);

  await page.getByRole('button', { name: /^Stop 2: Maple Street Lights.*Open$/ }).click();
  await expect(page).toHaveURL(/\/d\/maple-street-lights$/);
});

test('a shared tour leads on to the map, and a new account\'s made-up name stays off it', async ({ page }) => {
  await openTour(page, { ...TOUR, handle: 'user_3f9a1c0e7b2d', travel: 'walk' }, { displays_in_bbox: [PIN] });
  await expect(page.getByText('A walking tour', { exact: true })).toBeVisible();
  await expect(page.getByText(/user_3f9a1c0e7b2d/)).toHaveCount(0);
  await expect(page.getByText('Times are estimates; your maps app has the exact walk.')).toBeVisible();
  await page.getByRole('button', { name: 'See all lights on the map' }).click();
  await expect(page).toHaveURL(/\/\?at=44\.97200(,|%2C)-93\.19600(,|%2C)14\.00/);
});

test('the tour map fits its route, and keeps where you moved it when the page changes', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => undefined } });
  });
  await openTour(page, TOUR);
  const map = page.getByTestId('tour-map').locator('[data-route-stops="3"]');
  // Left, top, right and bottom of the route in the map's own pixels.
  const box = async () => ((await map.getAttribute('data-route-box')) ?? '').split(',').map(Number);
  const size = await map.evaluate((e) => ({ w: e.clientWidth, h: e.clientHeight }));
  await expect.poll(async () => {
    const [x0, y0, x1, y1] = await box();
    return x0 >= 0 && y0 >= 0 && x1 <= size.w && y1 <= size.h && (x1 - x0 > size.w / 2 || y1 - y0 > size.h / 2);
  }, { timeout: 10_000 }).toBe(true);

  const fitted = await box();
  const at = (await map.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 + 60, at.y + at.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(box).not.toEqual(fitted);
  const moved = await box();
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText('Link copied.', { exact: false })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await box()).toEqual(moved);
});

test('share copies the tour link where the browser has no share sheet', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void ((window as unknown as { copied: string }).copied = t) } });
  });
  await openTour(page, TOUR);
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText('Link copied. Paste it anywhere to share this tour.')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:\\d+/tour/${TOUR_ID}$`));
});

test('the owner takes a stop off and deletes the tour with a second tap', async ({ page }) => {
  await signIn(page);
  let stops = STOPS;
  const removed: Record<string, unknown>[] = [];
  const deletes: string[] = [];
  await openTour(page, () => ({ ...TOUR, mine: true, stops }), {
    remove_tour_stop: (args) => {
      removed.push(args);
      stops = stops.filter((s) => s.id !== args.p_id);
      return null;
    },
  }, {
    '/rest/v1/tours': (method) => {
      deletes.push(method);
      return { status: 204 };
    },
  });
  await page.getByRole('button', { name: 'Take Oak Avenue Glow off the tour' }).click();
  await expect(page.getByTestId('route-stop-3')).toHaveCount(0);
  expect(removed).toEqual([{ p_tour: TOUR_ID, p_kind: 'display', p_id: 'd3' }]);

  await page.getByRole('button', { name: 'Delete this tour' }).click();
  expect(deletes).toEqual([]);
  await page.getByRole('button', { name: 'Tap again to delete the tour' }).click();
  await expect(page).toHaveURL(/\/(\?.*)?$/);
  expect(deletes).toEqual(['DELETE']);
});

// 4.1.3: the Remove button goes away with its stop, so the change is read out from the status region.
test('taking a stop off says so in the status region', async ({ page }) => {
  await signIn(page);
  let stops = STOPS;
  await openTour(page, () => ({ ...TOUR, mine: true, stops }), {
    remove_tour_stop: (args) => {
      stops = stops.filter((s) => s.id !== args.p_id);
      return null;
    },
  });
  await page.getByRole('button', { name: 'Take Oak Avenue Glow off the tour' }).press('Enter');
  await expect(page.getByTestId('tour-page').getByRole('status')).toHaveText('Took Oak Avenue Glow off the tour.');
  await expect(page.getByRole('button', { name: 'Start: go stop by stop in drive mode' }), 'focus stays near the change, not the top of the page').toBeFocused();
});

test('a missing tour, a broken link and a failed load each say what happened', async ({ page }) => {
  await openTour(page, null);
  await expect(page.getByText('This tour is not available. Its owner may have deleted it.')).toBeVisible();

  // A cut-short link is never sent to the database, where it could only fail.
  const asked: unknown[] = [];
  unmocked = await mockBackend(page, { tour_detail: (args) => asked.push(args) });
  await page.goto('/tour/abc');
  await expect(page.getByText('This tour is not available. Its owner may have deleted it.')).toBeVisible();
  expect(asked).toEqual([]);

  let answer: unknown = rpcError(500, 'boom');
  await openTour(page, () => answer);
  await expect(page.getByText('Could not load this tour. Check your connection and try again.')).toBeVisible();
  answer = TOUR;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('tour-page').getByRole('heading', { name: 'Lake loop' })).toBeVisible();
});

test('the planner lists your own tours, and an error in the popular list is said', async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], popular_tours: rpcError(500, 'boom'), tour_detail: TOUR }, () => [], {
    '/rest/v1/tours': () => ({ status: 200, json: [{ id: TOUR_ID, name: 'Lake loop', stops: [{}, {}, {}] }] }),
  });
  await mockRouting(page);
  await page.goto('/?at=44.97000,-93.20000,14.00');
  await openPlanner(page);
  await expect(page.getByText('Could not load popular tours nearby.')).toBeVisible();
  const mine = page.getByTestId('your-tours');
  await expect(mine.getByText(/3 stops/)).toBeVisible();
  await mine.getByRole('link', { name: /Lake loop/ }).click();
  await expect(page).toHaveURL(new RegExp(`/tour/${TOUR_ID}$`));
});

test('the planner lists popular tours near you, and one opens its page', async ({ page }) => {
  const asked: Record<string, unknown>[] = [];
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN],
    popular_tours: (args) => {
      asked.push(args);
      return [{ id: TOUR_ID, name: 'Lake loop', stops: 3, star_count: 7, handle: 'snowfamily', meters: 3400, is_demo: false }];
    },
    tour_detail: TOUR,
  });
  await mockRouting(page);
  await page.goto('/?at=44.97000,-93.20000,14.00');
  await openPlanner(page);
  const list = page.getByTestId('popular-tours');
  await expect(list.getByText('3 stops · ★ 7 · by snowfamily · 2.1 mi away')).toBeVisible();
  // The middle of the map, to about 100 m.
  const args = asked.at(-1)!;
  expect(args).toMatchObject({ p_season: 'christmas' });
  for (const [key, want] of [['p_lng', CENTER.lng], ['p_lat', CENTER.lat]] as const) {
    expect(Math.abs((args[key] as number) - want)).toBeLessThan(0.01);
    expect(String(args[key])).toMatch(/^-?\d+(\.\d{1,3})?$/);
  }
  await list.getByRole('link', { name: /Lake loop/ }).click();
  await expect(page).toHaveURL(new RegExp(`/tour/${TOUR_ID}$`));
  await expect(page.getByTestId('tour-page').getByRole('heading', { name: 'Lake loop' })).toBeVisible();
});

test('Add to tour on a display adds it to one of your tours', async ({ page }) => {
  await signIn(page);
  const added: Record<string, unknown>[] = [];
  unmocked = await mockBackend(page, {
    display_detail: DETAIL,
    add_to_tour: (args) => {
      added.push(args);
      return added.length === 1 ? 2 : null;
    },
    tour_detail: TOUR,
  }, () => [], {
    '/rest/v1/tours': () => ({ status: 200, json: [{ id: TOUR_ID, name: 'Lake loop', stops: [{}, {}] }] }),
  });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Add to tour', exact: true }).click();
  await page.getByRole('button', { name: 'Add to Lake loop' }).click();
  await expect(page.getByText('Added to Lake loop as stop 2.')).toBeVisible();
  expect(added).toEqual([{ p_tour: TOUR_ID, p_display: PIN.id }]);
  await page.getByRole('button', { name: 'Add to tour', exact: true }).click();
  await page.getByRole('button', { name: 'Add to Lake loop' }).click();
  await expect(page.getByText('Already on Lake loop.')).toBeVisible();
  await page.getByRole('link', { name: 'Open the tour' }).click();
  await expect(page).toHaveURL(new RegExp(`/tour/${TOUR_ID}$`));
});

test('Add to tour asks a signed-out visitor to sign in, and a new account to plan a tour first', async ({ page }) => {
  unmocked = await mockBackend(page, { display_detail: DETAIL });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Add to tour', exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fd%2Fmaple-street-lights$/);

  const other = await page.context().newPage();
  await signIn(other);
  unmocked = await mockBackend(other, { display_detail: DETAIL }, () => [], { '/rest/v1/tours': () => ({ status: 200, json: [] }) });
  await other.goto('/d/maple-street-lights');
  await other.getByRole('button', { name: 'Add to tour', exact: true }).click();
  await expect(other.getByText('You have no tours yet.', { exact: false })).toBeVisible();
});

test('a tour is reported from its page; your own tour has no Report', async ({ page }, info) => {
  await signIn(page);
  const reports: unknown[] = [];
  await openTour(page, TOUR, {
    report: (args) => {
      reports.push(args);
      return false;
    },
  });
  const report = page.getByRole('button', { name: 'Report the tour Lake loop' });
  await report.click();
  await expect(report).toHaveAttribute('aria-expanded', 'true');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-tour-report.png`, fullPage: true });
  await page.getByRole('button', { name: 'Offensive name' }).click();
  await expect(page.getByText('Thanks: we review reports within 24 hours.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Offensive name' })).toHaveCount(0);
  expect(reports).toEqual([{ p_target_type: 'tour', p_target_id: TOUR_ID, p_reason: 'offensive' }]);

  await openTour(page, { ...TOUR, mine: true });
  await expect(page.getByTestId('tour-page').getByRole('heading', { name: 'Lake loop' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Report the tour/ })).toHaveCount(0);
});

test('signed out, Report on a tour goes to sign-in and back', async ({ page }) => {
  await openTour(page, TOUR);
  await page.getByRole('button', { name: 'Report the tour Lake loop' }).click();
  await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(`/tour/${TOUR_ID}`)}`));
});

test.describe('on an Android phone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36' });

  test('the tour offers Google Maps, not Apple Maps, which only opens a web page there', async ({ page }) => {
    await openTour(page, TOUR);
    await expect(page.getByRole('button', { name: /Google Maps/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Apple Maps/ })).toHaveCount(0);
  });
});
