import { expect, type Page, test } from '@playwright/test';

import { DETAIL, mockBackend, PIN, rpcError, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const LIT = { ...PIN, meters: 640 };
const DARK = { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', lit_state: 'dark', like_count: 12, lng: -93.18, lat: 44.97, meters: 5150 };

type Asked = { p_lng: number; p_lat: number; p_miles: number; p_lit_only: boolean };

function nearby(asked: Asked[], rows = [LIT, DARK]) {
  return (args: Record<string, unknown>) => {
    const a = args as Asked;
    asked.push(a);
    return rows.filter((r) => r.meters <= a.p_miles * 1609.344 && (!a.p_lit_only || r.lit_state === 'lit'));
  };
}

/** On phones the lists live in the bottom sheet, which opens to half height. */
async function showList(page: Page) {
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await expect(page.getByTestId('near-list')).toBeVisible();
}

test('without location the lists measure from the map center and open a display', async ({ page }) => {
  const asked: Asked[] = [];
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], nearby_displays: nearby(asked), display_detail: DETAIL });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await showList(page);
  await expect(page.getByText('Location is off, so distances are from the map center.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lit tonight near the map center' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'More displays near the map center' })).toBeVisible();
  await expect(page.getByTestId('near-row-maple-street-lights')).toHaveAccessibleName('Maple Street Lights, 0.4 mi · Lit tonight · ★ 4');
  await expect(page.getByTestId('near-row-oak-avenue-glow')).toHaveAccessibleName('Oak Avenue Glow, 3.2 mi · Dark tonight · ★ 12');
  await expect(page.getByTestId('near-row-maple-street-lights')).toHaveCount(1);
  expect(asked.at(-1)).toMatchObject({ p_lng: -93.2, p_lat: 44.97, p_miles: 5 });
  await expect(page.getByRole('button', { name: 'From Map center' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('near-row-oak-avenue-glow').click();
  await expect(page).toHaveURL(/[?&]d=oak-avenue-glow(&|$)/);
});

test('a shorter distance asks again and offers a wider one when nothing is near', async ({ page }) => {
  const asked: Asked[] = [];
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], nearby_displays: nearby(asked, [DARK]) });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await showList(page);
  await expect(page.getByRole('heading', { name: 'Displays near the map center' })).toBeVisible();
  await expect(page.getByText('Nobody has seen lights on within 5 miles tonight yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Look within 10 miles' })).toBeVisible();
  await page.getByRole('button', { name: 'Within 1 mile', exact: true }).click();
  await expect(page.getByText('No displays within 1 mile yet.')).toBeVisible();
  expect(asked.at(-1)).toMatchObject({ p_miles: 1 });
  await page.getByRole('button', { name: 'Look within 3 miles' }).click();
  await expect(page.getByRole('button', { name: 'Within 3 miles' })).toHaveAttribute('aria-pressed', 'true');
});

test.describe('with location allowed', () => {
  test.use({ geolocation: { latitude: 45.05, longitude: -93.1 }, permissions: ['geolocation'] });

  test('the lists measure from the browser location', async ({ page }) => {
    const asked: Asked[] = [];
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], nearby_displays: nearby(asked) });
    await page.goto('/?at=44.97000,-93.20000,13.00');
    await showList(page);
    await expect(page.getByRole('button', { name: 'From My location' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => asked.at(-1)).toMatchObject({ p_lng: -93.1, p_lat: 45.05 });
    await expect(page.getByRole('heading', { name: 'Lit tonight near you' })).toBeVisible();
  });
});

test('choosing My location when the browser blocks it says how to turn it on', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], nearby_displays: nearby([]) });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await showList(page);
  await expect(page.getByText('Location is off, so distances are from the map center.')).toBeVisible();
  await page.getByRole('button', { name: 'From My location' }).click();
  await expect(page.getByText('Location is blocked for this site.', { exact: false })).toBeVisible();
});

test('a signed-in person saves a home, measures from it and removes it in one tap', async ({ page }) => {
  const asked: Asked[] = [];
  let home: { lng: number; lat: number } | null = null;
  await signIn(page);
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN],
    nearby_displays: nearby(asked),
    my_home: () => (home ? [home] : []),
    set_home: (a) => {
      home = { lng: a.p_lng as number, lat: a.p_lat as number };
      return null;
    },
    clear_home: () => {
      home = null;
      return null;
    },
  });
  await page.goto('/?at=44.95000,-93.25000,13.00');
  await showList(page);
  await page.getByRole('button', { name: 'From Home' }).click();
  await expect(page.getByText('Save your home to find lights near it. Only you can see it.')).toBeVisible();
  await page.getByRole('button', { name: 'Use the map center' }).click();
  await expect(page.getByRole('button', { name: 'Remove my home' })).toBeVisible();
  expect(home).toEqual({ lng: -93.25, lat: 44.95 });
  await expect.poll(() => asked.at(-1)).toMatchObject({ p_lng: -93.25, p_lat: 44.95 });
  await page.getByRole('button', { name: 'Remove my home' }).click();
  await expect(page.getByText('Save your home to find lights near it.', { exact: false })).toBeVisible();
  expect(home).toBeNull();
});

test('a home that fails to load says so and can be tried again', async ({ page }) => {
  let fail = true;
  await signIn(page);
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN],
    nearby_displays: nearby([]),
    my_home: () => (fail ? rpcError(500, 'down') : [{ lng: -93.25, lat: 44.95 }]),
  });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await showList(page);
  await page.getByRole('button', { name: 'From Home' }).click();
  await expect(page.getByText('Could not load your home.')).toBeVisible();
  await expect(page.getByText('Save your home', { exact: false })).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Remove my home' })).toBeVisible();
});

test('a button that leaves when pressed says what changed and hands focus to a chip', async ({ page }) => {
  let home: { lng: number; lat: number } | null = null;
  await signIn(page);
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN],
    nearby_displays: nearby([], []),
    my_home: () => (home ? [home] : []),
    set_home: (a) => {
      home = { lng: a.p_lng as number, lat: a.p_lat as number };
      return null;
    },
    clear_home: () => {
      home = null;
      return null;
    },
  });
  await page.goto('/?at=44.95000,-93.25000,13.00');
  await showList(page);
  const homeChip = page.getByRole('button', { name: 'From Home' });
  await homeChip.click();
  await page.getByRole('button', { name: 'Use the map center' }).press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Saved your home.' })).toBeAttached();
  await expect(homeChip).toBeFocused();
  await page.getByRole('button', { name: 'Remove my home' }).press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Removed your home.' })).toBeAttached();
  await expect(homeChip).toBeFocused();
  await page.getByRole('button', { name: 'Look within 10 miles' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Within 10 miles' })).toBeFocused();
  await page.getByRole('button', { name: 'Ticketed' }).click();
  await page.getByRole('button', { name: 'Clear filters' }).press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Filters cleared.' })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Within 10 miles' })).toBeFocused();
});

test('signed-out visitors are asked to sign in for a home', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], nearby_displays: nearby([]) });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await showList(page);
  await page.getByRole('button', { name: 'From Home' }).click();
  await expect(page.getByText('Sign in to save your home and find lights near it.')).toBeVisible();
});

test('hovering a row rings its pin on the map', async ({ page, viewport }) => {
  test.skip((viewport?.width ?? 0) < 768, 'hover is a desktop pointer');
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], nearby_displays: nearby([]) });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await page.getByTestId('near-row-maple-street-lights').hover();
  await expect(page.locator('[data-hovered]')).toHaveAttribute('data-hovered', PIN.id);
});
