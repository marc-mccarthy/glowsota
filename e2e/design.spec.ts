import { expect, type Page, test } from '@playwright/test';

import { DETAIL, mockBackend, type PathMock, PIN } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const GOLD = 'rgb(255, 209, 102)';
const CARD = 'rgb(20, 27, 51)';

const PHOTOS = [{ id: 'p1', full: 'demo/a.webp', thumb: 'demo/a_t.webp', pending: false }];
const photoFiles = Object.fromEntries(
  PHOTOS.flatMap((p) => [p.full, p.thumb]).map((f): [string, PathMock] => [`/storage/v1/object/public/photos/${f}`, () => ({ status: 200 })]),
);
const FULL = { ...DETAIL, photos: PHOTOS, poster: 'maple_family', owner_listed: true, last_lit_at: new Date(Date.now() - 25 * 60_000).toISOString() };

/** Visible buttons and links drawn solid gold, leaving out chosen chips and on/off buttons that are on. */
function goldActions(page: Page) {
  return page.evaluate((gold) => {
    const found: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, a, [role="button"], [role="link"]')) {
      if (['aria-pressed', 'aria-checked', 'aria-selected'].some((a) => el.getAttribute(a) === 'true')) continue;
      const box = el.getBoundingClientRect();
      const onScreen = box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
      if (onScreen && getComputedStyle(el).backgroundColor === gold) found.push(el.textContent?.trim() || el.getAttribute('aria-label') || el.tagName);
    }
    return found;
  }, GOLD);
}

test('the map screen has one solid gold button', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await expect(page.getByRole('button', { name: 'Best route here' })).toBeVisible();
  await expect(page.getByText('+ Add lights')).toBeVisible();
  expect(await goldActions(page)).toEqual(['Best route here']);
});

test('the map buttons sit on the night card, not white', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  const zoom = page.getByRole('button', { name: 'Zoom in' });
  await expect(zoom).toBeVisible();
  const group = zoom.locator('xpath=..');
  expect(await group.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(CARD);
  // The stock dark icons are inverted so they read on the card.
  expect(await zoom.locator('.maplibregl-ctrl-icon').evaluate((el) => getComputedStyle(el).filter)).toContain('invert(1)');
  expect(await page.getByRole('button', { name: 'Heat map' }).evaluate((el) => getComputedStyle(el).color)).toBe('rgb(238, 242, 255)');
});

test('an open display has one solid gold button, and its links and badges are not gold', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: FULL }, () => [], photoFiles);
  await page.goto('/?at=44.97000,-93.20000,13.00&d=maple-street-lights');
  await expect(page.getByRole('button', { name: 'Directions' })).toBeVisible();
  expect(await goldActions(page)).toEqual(['Directions']);
  for (const text of ['Listed by the owner', '‹ Back to the map', 'maple_family', 'Minneapolis']) {
    expect(await page.getByText(text, { exact: true }).first().evaluate((el) => getComputedStyle(el).color), text).not.toBe(GOLD);
  }
  expect(await page.getByRole('heading', { name: 'Lit & Found' }).evaluate((el) => getComputedStyle(el).color)).not.toBe(GOLD);
});

test('the display panel shows photos and the check-in right after its actions', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: FULL }, () => [], photoFiles);
  await page.goto('/?at=44.97000,-93.20000,13.00&d=maple-street-lights');
  const top = async (name: string, exact = true) => (await page.getByText(name, { exact }).first().boundingBox())!.y;
  const photo = (await page.getByRole('button', { name: 'Open photo 1 of 1 full screen' }).boundingBox())!;
  const share = await top('Share');
  const checkIn = await top('Are you there now?');
  expect(share).toBeLessThan(photo.y);
  expect(photo.y + photo.height).toBeLessThan(checkIn);
  expect(checkIn).toBeLessThan(await top('Add to tour'));
  // The city and poster links share one line, so they leave no gap under the address.
  expect(Math.abs((await top('More lights in', false)) - (await top('Posted by', false)))).toBeLessThan(4);
});
