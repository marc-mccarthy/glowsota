import { expect, type Page, test } from '@playwright/test';

import { DETAIL, mockBackend, PIN, rpcError } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const NEAR = [{ ...PIN, meters: 640 }];
const BUSY = { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', lit_state: 'unknown', like_count: 12, lng: -93.18, meters: 1600, people: 6 };

async function showList(page: Page) {
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await expect(page.getByTestId('near-list')).toBeVisible();
}

test('trending tonight lists the busiest displays near you, with the same filters, and opens one', async ({ page }) => {
  const asked: Record<string, unknown>[] = [];
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN],
    nearby_displays: NEAR,
    trending_near: (args) => (asked.push(args), [BUSY]),
    display_detail: { ...DETAIL, ...BUSY },
  });
  await page.goto('/?at=44.97000,-93.20000,13.00&f=free');
  await showList(page);
  await expect(page.getByRole('heading', { name: 'Trending tonight near the map center' })).toBeVisible();
  await expect(page.getByTestId('trend-row-oak-avenue-glow')).toHaveAccessibleName('Oak Avenue Glow, 1.0 mi · ★ 12 · 6 people tonight');
  expect(asked.at(-1)).toMatchObject({ p_lng: -93.2, p_lat: 44.97, p_miles: 5, p_limit: 5, p_tags: ['free'] });
  expect(asked.at(-1)).not.toHaveProperty('p_top');
  await page.getByTestId('trend-row-oak-avenue-glow').click();
  await expect(page).toHaveURL(/[?&]d=oak-avenue-glow(&|$)/);
});

test('with nothing trending the section stays hidden, and a failed load says so and retries', async ({ page }) => {
  let answer: unknown = [];
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], nearby_displays: NEAR, trending_near: () => answer });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await showList(page);
  await expect(page.getByTestId('near-row-maple-street-lights')).toBeVisible();
  await expect(page.getByTestId('trending')).toHaveCount(0);

  answer = rpcError(500, 'down');
  await page.getByRole('button', { name: 'Within 3 miles' }).click();
  await expect(page.getByRole('alert')).toHaveText('Could not load what is trending.');
  answer = [BUSY];
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('trend-row-oak-avenue-glow')).toBeVisible();
});

test('the heat map button shows where displays are in place of the clusters, and turns off again', async ({ page }) => {
  const asked: Record<string, unknown>[] = [];
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN],
    display_heat: (args) => (asked.push(args), [{ lng: -93.2, lat: 44.97, n: 12 }, { lng: -93.1, lat: 44.95, n: 3 }]),
  });
  await page.goto('/?at=44.97000,-93.20000,11.00&f=lit,free');
  const button = page.getByRole('button', { name: 'Heat map' });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-heat="off"]')).toHaveCount(1);
  await expect(page.locator('[data-clusters="shown"]')).toHaveCount(1);
  expect(asked).toEqual([]);

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-heat="2"]')).toHaveCount(1);
  await expect(page.locator('[data-clusters="hidden"]')).toHaveCount(1);
  expect(asked.at(-1)).toMatchObject({ p_cell: 11.25 / 2048, p_season: 'christmas', p_lit_only: true, p_tags: ['free'] });
  expect(asked.at(-1)).not.toHaveProperty('p_top');
  await expect(page.getByText(/The heat map glows where displays crowd together/)).toBeVisible();

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-heat="off"]')).toHaveCount(1);
  await expect(page.locator('[data-clusters="shown"]')).toHaveCount(1);
});

test('a failed heat map load is said in the map status', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_heat: rpcError(500, 'down') });
  await page.goto('/?at=44.97000,-93.20000,11.00');
  await page.getByRole('button', { name: 'Heat map' }).click();
  await expect(page.getByText(/Could not load the heat map/)).toBeVisible();
  await expect(page.locator('[data-clusters="shown"]')).toHaveCount(1);
});

test('the heat map asks for nothing at street level, and asks to zoom in over a very wide view', async ({ page }) => {
  const asked: Record<string, unknown>[] = [];
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_heat: (args) => (asked.push(args), []) });
  await page.goto('/?at=44.97000,-93.20000,17.00');
  await page.getByRole('button', { name: 'Heat map' }).click();
  await expect(page.getByText(/The heat map glows where displays crowd together/)).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);

  await page.goto('/?at=40.00000,-95.00000,3.00');
  await page.getByRole('button', { name: 'Heat map' }).click();
  await expect(page.getByText(/Zoom in to see the heat map/)).toBeVisible();
  await expect(page.locator('[data-clusters="shown"]')).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);
});
