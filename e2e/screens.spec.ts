import { test } from '@playwright/test';

import { DETAIL, mockBackend, PIN } from './mock';

// Screenshots for design review, not checks; the config leaves them out of normal runs.
// `npx playwright test e2e/screens.spec.ts` writes them to test-results/screens/.

const PINS = [PIN, { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'elm-glow', lng: PIN.lng + 0.01, lat: PIN.lat + 0.005, lit_state: null }];
const DETAIL_WITH_COMMENT = {
  ...DETAIL,
  comments: [{ id: 'c1', user_id: '00000000-0000-4000-8000-000000000002', handle: 'snowfan', body: 'Kids loved the music show!', created_at: '2026-12-01T00:00:00Z' }],
};
const SCREENS = {
  map: '/',
  display: '/?at=44.97000,-93.20000,13.00&d=maple-street-lights',
  // Close enough for star counts under the pins (the test build has no map font, so only the star icon draws).
  stars: '/?at=44.97000,-93.19500,15.00',
  filters: '/?at=44.97000,-93.20000,13.00&f=lit,music_sync',
};

for (const [name, url] of Object.entries(SCREENS)) {
  test(`${name} @screens`, async ({ page }, info) => {
    await mockBackend(page, { displays_in_bbox: PINS, display_detail: DETAIL_WITH_COMMENT });
    await page.goto(url);
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-${name}.png` });
  });
}

const FOUND = [
  { slug: 'maple-street-lights', title: 'Maple Street Lights', city: 'Minneapolis', lng: -93.25, lat: 44.95 },
  { slug: 'maple-grove-glow', title: 'Maple Grove Holiday Glow on the Lake', city: 'Maple Grove', lng: -93.45, lat: 45.07 },
];
const PLACES = [
  { geometry: { coordinates: [-93.46, 45.07] }, properties: { type: 'city', name: 'Maple Grove', city: 'Maple Grove', state: 'Minnesota', country: 'United States' } },
  { geometry: { coordinates: [-93.1, 44.9] }, properties: { type: 'street', name: 'Maple Street', city: 'St Paul', state: 'Minnesota', country: 'United States' } },
];

test('search @screens', async ({ page }, info) => {
  await mockBackend(page, { displays_in_bbox: PINS, search_displays: FOUND }, () => PLACES);
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await page.getByRole('combobox', { name: 'Search the map' }).fill('maple');
  await page.getByRole('option').first().waitFor();
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-search.png` });
});

const NEAR = [
  { ...PIN, meters: 640 },
  { ...PIN, id: '10000000-0000-4000-8000-000000000003', slug: 'candy-cane-lane', title: 'Candy Cane Lane', like_count: 31, meters: 1450 },
  { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'elm-glow', title: 'Elm Street Glow', lit_state: 'unknown', like_count: 2, meters: 5150 },
];

test('near me @screens', async ({ page }, info) => {
  await mockBackend(page, { displays_in_bbox: PINS, nearby_displays: (a) => NEAR.filter((r) => !a.p_lit_only || r.lit_state === 'lit') });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await page.getByTestId('near-row-candy-cane-lane').waitFor();
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-near.png` });
});

test('season chips @screens', async ({ page }, info) => {
  await mockBackend(page, { displays_in_bbox: PINS });
  await page.goto('/?at=44.97000,-93.20000,13.00&f=top');
  await page.getByRole('button', { name: 'Season: Christmas' }).click();
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-seasons.png` });
});
