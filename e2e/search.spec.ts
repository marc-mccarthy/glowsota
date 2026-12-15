import { expect, type Page, test } from '@playwright/test';

import { DETAIL, mockBackend, PIN, rpcError } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const at = (page: Page) => new URL(page.url()).searchParams.get('at');
const box = (page: Page) => page.getByRole('combobox', { name: 'Search the map' });

const EDINA = { geometry: { coordinates: [-93.35, 44.89] }, properties: { type: 'city', name: 'Edina', city: 'Edina', state: 'Minnesota', country: 'United States' } };
const SHOW = { slug: 'maple-street-lights', title: 'Maple Street Lights', city: 'Minneapolis', lng: -93.25, lat: 44.95 };

async function ready(page: Page) {
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
}

test('a display found by name opens in the panel', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL, search_displays: [SHOW] }, () => [EDINA]);
  await ready(page);
  await box(page).fill('maple');
  const option = page.getByRole('option', { name: 'Maple Street Lights, Minneapolis' });
  await expect(page.getByRole('option')).toHaveCount(2);
  await option.click();
  await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/);
  await expect(page.getByRole('heading', { name: 'Maple Street Lights' })).toBeVisible();
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect.poll(() => at(page)).toBe('44.95000,-93.25000,16.00');
});

test('with another season on, search finds that season\'s displays', async ({ page }) => {
  const asked: Record<string, unknown>[] = [];
  const PUMPKIN = { ...SHOW, slug: 'pumpkin-patch-house', title: 'Pumpkin Patch House' };
  unmocked = await mockBackend(page, {
    displays_in_bbox: [PIN],
    search_displays: (args) => (asked.push(args), args.p_season === 'halloween' ? [PUMPKIN] : []),
  }, () => []);
  await page.goto('/?at=44.97000,-93.20000,13.00&f=halloween');
  await box(page).fill('pumpkin');
  await expect(page.getByRole('option', { name: 'Pumpkin Patch House, Minneapolis' })).toBeVisible();
  expect(asked.at(-1)).toMatchObject({ p_query: 'pumpkin', p_season: 'halloween' });
});

test('a city named in full comes first and the keyboard moves through the list', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], search_displays: [{ ...SHOW, title: 'Lights of Edina' }] }, () => [EDINA]);
  await ready(page);
  await box(page).fill('edina');
  await expect(page.getByRole('option')).toHaveCount(2);
  const city = page.getByRole('option', { name: 'Edina, Minnesota' });
  const show = page.getByRole('option', { name: 'Lights of Edina, Minneapolis' });
  await expect(page.getByRole('option').first()).toHaveAccessibleName('Edina, Minnesota');
  await expect(page.getByText('2 results')).toBeAttached();
  await box(page).press('ArrowDown');
  await expect(show).toHaveAttribute('aria-selected', 'true');
  await expect(box(page)).toHaveAttribute('aria-activedescendant', (await show.getAttribute('id'))!);
  await box(page).press('ArrowUp');
  await expect(city).toHaveAttribute('aria-selected', 'true');
  await box(page).press('Enter');
  await expect.poll(() => at(page)).toBe('44.89000,-93.35000,12.00');
  await expect(box(page)).toHaveValue('Edina');
  await expect(page.getByTestId('search-marker')).toHaveCount(1);
});

test('Enter pressed straight after typing chooses the first result', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], search_displays: [] }, () => [EDINA]);
  await ready(page);
  await box(page).fill('edina');
  await box(page).press('Enter');
  await expect.poll(() => at(page)).toBe('44.89000,-93.35000,12.00');
});

test('choosing a place closes the open display, and clearing removes its marker', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL, search_displays: [] }, () => [EDINA]);
  await page.goto('/?at=44.97000,-93.20000,13.00&d=maple-street-lights');
  await expect(page.getByRole('heading', { name: 'Maple Street Lights' })).toBeVisible();
  await box(page).fill('edina');
  await page.getByRole('option', { name: 'Edina, Minnesota' }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('d')).toBeNull();
  await expect(page.getByTestId('search-marker')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByTestId('search-marker')).toHaveCount(0);
});

test('a Twin Cities address comes from the address points, not the outside geocoder', async ({ page }) => {
  const asked: string[] = [];
  const address = { full_address: '123 Maple St', city: 'Minneapolis', zip: '55401', lng: -93.26, lat: 44.98 };
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], search_displays: [], search_addresses: [address] }, (q) => {
    asked.push(q);
    return [];
  });
  await ready(page);
  await box(page).fill('123 maple');
  await page.getByRole('option', { name: '123 Maple St, Minneapolis 55401' }).click();
  await expect.poll(() => at(page)).toBe('44.98000,-93.26000,17.00');
  expect(asked).toEqual([]);
});

test('search explains short, empty and failed searches', async ({ page }) => {
  let fail = false;
  unmocked = await mockBackend(
    page,
    { displays_in_bbox: [PIN], search_displays: () => (fail ? rpcError(500, 'down') : []) },
    () => (fail ? 503 : []),
  );
  await ready(page);
  await box(page).fill('ed');
  await expect(page.getByText('Type at least 3 letters.')).toBeVisible();
  await box(page).fill('zzqx');
  await expect(page.getByText('Nothing found for “zzqx”.', { exact: false })).toBeVisible();
  fail = true;
  await box(page).fill('zzqy');
  await expect(page.getByText('Search is not working right now.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(box(page)).toHaveValue('');
  await expect(box(page)).toBeFocused();
});

test('a failed place search is never reported as nothing found', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], search_displays: (args) => (args.p_query === 'maple' ? [SHOW] : []) }, () => 503);
  await ready(page);
  await box(page).fill('denver');
  await expect(page.getByText('Search is not working right now.', { exact: false })).toBeVisible();
  await box(page).fill('maple');
  await expect(page.getByRole('option', { name: 'Maple Street Lights, Minneapolis' })).toBeVisible();
  await expect(page.getByText('Some results could not load.', { exact: false })).toBeVisible();
});
