import { expect, test } from '@playwright/test';

import { CENTER, DETAIL, mockBackend, PIN, rpcError } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const OAK = { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', lit_state: 'unknown', like_count: 2, lng: CENTER.lng + 0.01 };
const CITY = {
  name: 'Minneapolis', state: 'MN', slug: 'minneapolis', display_count: 42, lit_tonight: 12, contest_count: 3,
  bounds: [CENTER.lng - 0.05, CENTER.lat - 0.03, CENTER.lng + 0.05, CENTER.lat + 0.03], top: [PIN, OAK],
};
const STREETS = [{ id: 41, name: 'Candy Ln', city: 'Minneapolis', display_count: 6, lit_tonight: 4, glow_score: 14, lng: CENTER.lng, lat: CENTER.lat }];
const BLOCK = [{ id: 52, name: 'Star Ave', display_count: 7, lit_tonight: 3, score: 21.5, lng: CENTER.lng + 0.002, lat: CENTER.lat + 0.001 }];

test('a city page shows its lights, its Best block and its best streets, and opens a display', async ({ page }) => {
  const asked: Record<string, unknown>[] = [];
  unmocked = await mockBackend(page, {
    city_page: (args) => (asked.push(args), CITY),
    city_streets: STREETS,
    best_block: BLOCK,
    display_detail: DETAIL,
  });
  await page.goto('/mn/minneapolis');
  await expect(page.getByTestId('city-page').getByRole('heading', { name: 'Christmas lights in Minneapolis, MN' })).toBeVisible();
  expect(asked[0]).toEqual({ p_state: 'MN', p_city: 'minneapolis' });
  await expect(page.getByTestId('city-line')).toHaveText('42 displays · 12 lit tonight · 3 city contest entries');
  await expect(page.getByTestId('best-block')).toContainText('Best block in Minneapolis');
  await expect(page.getByTestId('best-block')).toContainText('Star Ave · 7 displays · 3 lit tonight');
  await expect(page.getByRole('button', { name: 'Candy Ln, 6 displays · 4 lit tonight. Show on the map' })).toBeVisible();
  await expect(page.getByTestId('city-row-oak-avenue-glow')).toContainText('★ 2');
  await expect(page.getByTestId('city-row-maple-street-lights')).toContainText('Lit tonight · ★ 4');

  await page.getByTestId('city-row-maple-street-lights').click();
  await expect(page).toHaveURL(/\/d\/maple-street-lights$/);
  await expect(page.getByRole('heading', { name: DETAIL.title, level: 1 }).last()).toBeVisible();
});

test('the contest button opens the map on the city with the contest filter on', async ({ page }) => {
  unmocked = await mockBackend(page, { city_page: CITY, city_streets: [], best_block: [], displays_in_bbox: [] });
  await page.goto('/mn/minneapolis');
  await expect(page.getByTestId('best-block')).toHaveCount(0);
  await page.getByRole('button', { name: 'See city contest entries on the map' }).click();
  await expect(page).toHaveURL((url) => /\/\?at=44\.97000,-93\.20000,12\.00&f=contest$/.test(decodeURIComponent(url.href)));
  await expect(page.getByRole('button', { name: /City contest/ })).toHaveAttribute('aria-pressed', 'true');
});

test('a display page links to its city page', async ({ page }) => {
  unmocked = await mockBackend(page, { display_detail: DETAIL, city_page: CITY, city_streets: [], best_block: [] });
  await page.goto(`/d/${DETAIL.slug}`);
  await page.getByTestId('city-link').click();
  await expect(page).toHaveURL(/\/mn\/minneapolis$/);
  await expect(page.getByTestId('city-page').getByRole('heading', { name: 'Christmas lights in Minneapolis, MN' })).toBeVisible();
});

test('a display its city page does not list, such as a Halloween one, has no city link', async ({ page }) => {
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, on_city_page: false } });
  await page.goto(`/d/${DETAIL.slug}`);
  await expect(page.getByRole('heading', { name: DETAIL.title, level: 1 }).last()).toBeVisible();
  await expect(page.getByTestId('city-link')).toHaveCount(0);
});

test('a city with no lights, a stray path and a failed load each say what to do', async ({ page }) => {
  let fail = true;
  unmocked = await mockBackend(page, {
    city_page: (args) => (args.p_city === 'nowhere' ? null : fail ? rpcError(500, 'down') : CITY),
    city_streets: [],
    best_block: [],
  });
  await page.goto('/mn/nowhere');
  await expect(page.getByText('No lights are listed for this city yet. Know a display here? Add it to the map.')).toBeVisible();

  await page.goto('/minnesota/blaine');
  await expect(page.getByTestId('city-missing')).toBeVisible();

  await page.goto('/mn/minneapolis');
  await expect(page.getByRole('alert')).toHaveText('Could not load this city. Check your connection and try again.');
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('city-line')).toHaveText('42 displays · 12 lit tonight · 3 city contest entries');
});

test('a failed Best block load says so and loads again on retry', async ({ page }) => {
  let fail = true;
  unmocked = await mockBackend(page, {
    city_page: CITY,
    city_streets: [],
    best_block: () => (fail ? rpcError(500, 'down') : BLOCK),
  });
  await page.goto('/mn/minneapolis');
  await expect(page.getByRole('alert')).toHaveText('Could not load the Best block.');
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('best-block')).toBeVisible();
});
