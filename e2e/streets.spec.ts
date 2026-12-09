import { expect, type Page, test } from '@playwright/test';

import { CENTER, mockBackend, PIN, rpcError } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const STREET = {
  id: 41, name: 'Candy Ln', city: 'Edina', display_count: 6, lit_tonight: 4, glow_score: 14,
  geom: { type: 'LineString', coordinates: [[CENTER.lng - 0.002, CENTER.lat + 0.001], [CENTER.lng + 0.002, CENTER.lat + 0.001]] },
};
const NEAR = { ...STREET, geom: undefined, lng: CENTER.lng + 0.01, lat: CENTER.lat + 0.01, meters: 1300 };
const HOOD = {
  id: 'n1', street: 'Candy Ln', city: 'Edina', display_count: 9, lit_tonight: 4, lng: CENTER.lng, lat: CENTER.lat,
  halo: { type: 'Polygon', coordinates: [[[CENTER.lng - 0.003, CENTER.lat], [CENTER.lng + 0.003, CENTER.lat], [CENTER.lng, CENTER.lat + 0.003], [CENTER.lng - 0.003, CENTER.lat]]] },
};

type Asked = Record<string, unknown>[];
const record = (asked: Asked, answer: unknown) => (args: Record<string, unknown>) => {
  asked.push(args);
  return answer;
};

async function showList(page: Page) {
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await expect(page.getByTestId('near-list')).toBeVisible();
}

test('the map draws hot streets and light neighborhoods for the view and season', async ({ page }) => {
  const streets: Asked = [];
  const hoods: Asked = [];
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN], hot_streets_in_bbox: record(streets, [STREET]), light_neighborhoods_in_bbox: record(hoods, [HOOD]),
  });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await expect(page.locator('[data-streets="1"]')).toHaveCount(1);
  await expect(page.locator('[data-neighborhoods="1"]')).toHaveCount(1);
  for (const args of [streets.at(-1)!, hoods.at(-1)!]) {
    expect(args).toMatchObject({ p_season: 'christmas' });
    expect(args.min_lng as number).toBeLessThan(CENTER.lng);
    expect(args.max_lat as number).toBeGreaterThan(CENTER.lat);
  }
});

test('zoomed out to the whole region, neither loads', async ({ page }) => {
  const asked: Asked = [];
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN], hot_streets_in_bbox: record(asked, [STREET]), light_neighborhoods_in_bbox: record(asked, [HOOD]),
  });
  await page.goto('/?at=44.97000,-93.20000,9.00');
  await expect(page.locator('[data-streets="0"]')).toHaveCount(1);
  expect(asked).toEqual([]);
});

test('the best streets near you list flies the map to a street', async ({ page }) => {
  const asked: Asked = [];
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], nearby_displays: [{ ...PIN, meters: 640 }], hot_streets_near: record(asked, [NEAR]) });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await showList(page);
  await expect(page.getByRole('heading', { name: 'Best streets near the map center' })).toBeVisible();
  const row = page.getByTestId('street-row-41');
  await expect(row).toHaveAccessibleName('Candy Ln, Edina · 0.8 mi · 6 displays · 4 lit tonight. Show on the map');
  expect(asked.at(-1)).toMatchObject({ p_lng: -93.2, p_lat: 44.97, p_miles: 5, p_season: 'christmas' });
  await row.click();
  await expect(page).toHaveURL(/at=44\.98000(,|%2C)-93\.19000(,|%2C)16\.00/);
});

test('no hot streets nearby shows no section; a failed load offers to try again', async ({ page }) => {
  let fail = false;
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN], nearby_displays: [{ ...PIN, meters: 640 }],
    hot_streets_near: () => (fail ? rpcError(500, 'boom') : []),
  });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await showList(page);
  await expect(page.getByRole('heading', { name: 'Lit tonight near the map center' })).toBeVisible();
  await expect(page.getByTestId('best-streets')).toHaveCount(0);
  fail = true;
  await page.getByRole('button', { name: 'Within 3 miles' }).click();
  await expect(page.getByText('Could not load the best streets.')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('best-streets')).toHaveCount(0);
});

test('with the lit tonight filter only streets with lights on glow', async ({ page }) => {
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN], hot_streets_in_bbox: [STREET, { ...STREET, id: 42, name: 'Dim St', lit_tonight: 0, glow_score: 3 }],
  });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await expect(page.locator('[data-streets="2"]')).toHaveCount(1);
  await page.goto('/?at=44.97000,-93.20000,13.00&f=lit');
  await expect(page.locator('[data-streets="1"]')).toHaveCount(1);
});

test('when the glowing streets fail to load the map says so', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], hot_streets_in_bbox: rpcError(500, 'boom') });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await expect(page.getByText('Could not load the glowing streets')).toBeVisible({ timeout: 30_000 });
});
