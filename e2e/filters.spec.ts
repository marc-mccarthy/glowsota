import { expect, type Page, test } from '@playwright/test';

import { mockBackend, PIN } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const LIT = { ...PIN, meters: 640 };
const DARK = { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', lit_state: 'dark', lng: -93.18, meters: 900 };

type Args = Record<string, unknown>;

/** Records each call and answers like the database: lit only keeps lit pins, a tag keeps none of these two. */
function answer(asked: Args[], rows: object[]) {
  return (args: Args) => {
    asked.push(args);
    if ((args.p_tags as string[] | undefined)?.length) return [];
    return rows.filter((r) => !args.p_lit_only || (r as { lit_state: string }).lit_state === 'lit');
  };
}

async function showList(page: Page) {
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await expect(page.getByTestId('near-list')).toBeVisible();
}

test('a filter chip narrows the map and the lists and goes into the link', async ({ page }) => {
  const pins: Args[] = [];
  const near: Args[] = [];
  unmocked = await mockBackend(page, { displays_in_bbox: answer(pins, [PIN, DARK]), nearby_displays: answer(near, [LIT, DARK]) });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await expect(page.getByText('2 displays, 1 lit tonight')).toBeVisible();

  const chip = page.getByTestId('filter-bar').getByRole('button', { name: 'Lit tonight', exact: true });
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/[?&]f=lit(&|$)/);
  await expect(page.getByText('1 matching display, 1 lit tonight')).toBeVisible();
  expect(pins.at(-1)).toMatchObject({ p_lit_only: true, p_season: 'christmas', p_tags: [], p_top: false });

  await showList(page);
  await expect(page.getByTestId('near-row-maple-street-lights')).toBeVisible();
  await expect(page.getByTestId('near-row-oak-avenue-glow')).toHaveCount(0);
  expect(near.at(-1)).toMatchObject({ p_lit_only: true, p_season: 'christmas' });
});

test('a shared link opens with its filters, and the season chip switches seasons', async ({ page }) => {
  const pins: Args[] = [];
  unmocked = await mockBackend(page, { displays_in_bbox: answer(pins, [PIN]), nearby_displays: answer([], [LIT]) });
  await page.goto('/?at=44.97000,-93.20000,13.00&f=top,free');
  const bar = page.getByTestId('filter-bar');
  await expect(bar.getByRole('button', { name: 'Top rated' })).toHaveAttribute('aria-pressed', 'true');
  await expect(bar.getByRole('button', { name: 'Free' })).toHaveAttribute('aria-pressed', 'true');
  await expect(bar.getByRole('button', { name: 'Clear 2 filters' })).toBeVisible();
  await expect(page.getByText('No displays here match your filters')).toBeVisible();
  expect(pins.at(-1)).toMatchObject({ p_top: true, p_tags: ['free'] });

  const season = bar.getByRole('button', { name: 'Season: Christmas' });
  await expect(season).toHaveAttribute('aria-expanded', 'false');
  await season.click();
  await expect(season).toHaveAttribute('aria-expanded', 'true');
  // The seasons take the row's place, so nothing new covers the map or its buttons.
  await expect(bar.getByRole('button', { name: 'Top rated' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Zoom in' }).click({ trial: true, timeout: 2_000 });
  await bar.getByRole('button', { name: 'Halloween', exact: true }).click();
  await expect(bar.getByRole('button', { name: 'Season: Halloween' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Fourth of July' })).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]f=halloween%2Ctop%2Cfree(&|$)|[?&]f=halloween,top,free(&|$)/);
  expect(pins.at(-1)).toMatchObject({ p_season: 'halloween', p_top: true });
});

test('when nothing nearby matches, one tap clears the filters', async ({ page }) => {
  const near: Args[] = [];
  unmocked = await mockBackend(page, { displays_in_bbox: answer([], [PIN]), nearby_displays: answer(near, [LIT]) });
  await page.goto('/?at=44.97000,-93.20000,13.00&f=music_sync');
  await showList(page);
  await expect(page.getByText('No displays match your filters within 5 miles.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByTestId('near-row-maple-street-lights')).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]f=/);
  await expect(page.getByTestId('filter-bar').getByRole('button', { name: /^Clear/ })).toHaveCount(0);
  expect(near.at(-1)).toMatchObject({ p_tags: [] });
});
