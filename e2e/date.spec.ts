import { expect, type Page, test } from '@playwright/test';

import { CENTER, DETAIL, type Geocode, MOCK_GEOCODER, mockBackend, type Mocks, mockRouting, PIN } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));
test.use({ geolocation: { latitude: 44.975, longitude: -93.206 }, permissions: ['geolocation'] });

const STOPS = [
  { kind: 'display', id: PIN.id, slug: PIN.slug, title: PIN.title, city: 'Minneapolis', lng: PIN.lng, lat: PIN.lat, displays: 1, lit: 1, popular: 9, lights: 2 },
  { kind: 'display', id: 'd3', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Minneapolis', lng: CENTER.lng - 0.002, lat: CENTER.lat - 0.001, displays: 1, lit: 0, popular: 4, lights: 1 },
];
const CAFE = { geometry: { coordinates: [CENTER.lng - 0.002, CENTER.lat - 0.002] }, properties: { name: 'Cocoa Corner', housenumber: '12', street: 'Main St', city: 'Minneapolis', osm_key: 'amenity', osm_value: 'cafe' } };

async function start(page: Page, mocks: Mocks, treats: object[]) {
  const reverse: URL[] = [];
  const geocode: Geocode = (_q, url) => {
    if (url.pathname !== '/reverse') return [];
    reverse.push(url);
    return treats;
  };
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], search_displays: [], display_detail: DETAIL, ...mocks }, geocode);
  await mockRouting(page);
  await page.addInitScript(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = ((url: string) => {
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  await page.goto('/?at=44.97000,-93.20000,14.00');
  await page.getByRole('button', { name: 'Plan a lights route' }).click();
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await page.getByRole('button', { name: 'Around me' }).click();
  await page.getByRole('button', { name: 'Date night' }).click();
  return reverse;
}

const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened);

test('date night is a short walk past favored displays that ends at a nearby cafe', async ({ page }, info) => {
  const asked: Record<string, unknown>[] = [];
  const reverse = await start(page, { route_stops: (args: Record<string, unknown>) => (asked.push(args), STOPS) }, [CAFE]);
  // Walking only, 30 or 60 minutes.
  await expect(page.getByRole('button', { name: 'Drive', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '90 min' })).toHaveCount(0);
  await expect(page.getByText('A walk past walk-throughs and photo spots, ending at a cafe or dessert place nearby.')).toBeVisible();
  await page.getByRole('button', { name: /^Plan route$/ }).click();

  await expect(page.getByTestId('route-treat')).toContainText('Cocoa Corner');
  await expect(page.getByTestId('route-treat')).toContainText('12 Main St, Minneapolis');
  // The treat is the walk's own finish: marked on the map apart from the numbered stops, and its row says so.
  await expect(page.locator(`[data-route-stops="${STOPS.length}"][data-route-end="treat"]`)).toHaveCount(1);
  await expect(page.getByTestId('route-treat')).toContainText('Finish');
  await page.getByTestId('route-treat').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-date-night.png` });
  expect(asked.at(-1)).toMatchObject({ p_goal: 'date' });
  // The lookup gets the last stop to about 100 m.
  expect(reverse.at(-1)!.searchParams.get('lat')!.split('.')[1].length).toBeLessThanOrEqual(3);

  await page.getByRole('link', { name: 'Check the hours for Cocoa Corner' }).click();
  expect(new URL((await opened(page))[0]).searchParams.get('query')).toBe('Cocoa Corner, 12 Main St, Minneapolis');
  await page.getByRole('button', { name: 'Open in Google Maps' }).click();
  const maps = new URL((await opened(page))[1]);
  expect(maps.searchParams.get('destination')).toBe(`${(CENTER.lat - 0.002).toFixed(6)},${(CENTER.lng - 0.002).toFixed(6)}`);
  expect(maps.searchParams.get('travelmode')).toBe('walking');

  await page.getByRole('button', { name: 'Start: go stop by stop in drive mode' }).click();
  await expect(page).toHaveURL(/\/drive$/);
  await expect(page.getByTestId('drive-progress')).toHaveText(`Stop 1 of ${STOPS.length}`);
  for (const _ of STOPS) await page.getByRole('button', { name: 'Skip to the next stop' }).click();
  await expect(page.getByText('Time to warm up at Cocoa Corner.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Navigate to Cocoa Corner' })).toBeVisible();
});

test('with no cafe or dessert place near the last stop, the walk loops back to the start', async ({ page }) => {
  await start(page, { route_stops: STOPS }, []);
  await page.getByRole('button', { name: /^Plan route$/ }).click();
  await expect(page.getByText('Then back to the start: no cafe or dessert place is a short walk from the last stop.')).toBeVisible();
  await expect(page.getByTestId('route-treat')).toHaveCount(0);
  await expect(page.locator(`[data-route-stops="${STOPS.length}"][data-route-end="none"]`)).toHaveCount(1);
});

test('a place search that never answers still gives the walk, looping back', async ({ page }) => {
  await start(page, { route_stops: STOPS }, [CAFE]);
  await page.route(`${MOCK_GEOCODER}/reverse**`, () => new Promise<void>(() => {}));
  await page.getByRole('button', { name: /^Plan route$/ }).click();
  await expect(page.getByText('Then back to the start: no cafe or dessert place is a short walk from the last stop.')).toBeVisible({ timeout: 15_000 });
});

test('on start to finish, the date night hint ends at the finish, not a cafe', async ({ page }) => {
  await start(page, { route_stops: STOPS }, [CAFE]);
  await page.getByRole('button', { name: 'Start to finish' }).click();
  await expect(page.getByText('A walk past walk-throughs and photo spots, ending at your finish.')).toBeVisible();
  await expect(page.getByText(/ending at a cafe or dessert place/)).toHaveCount(0);
});
