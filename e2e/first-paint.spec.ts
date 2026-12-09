import { expect, test } from '@playwright/test';

import { mockBackend } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

test('the page paints dark with a loading message before the app code arrives, then the app replaces it', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [] });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_expo\/static\/js\/web\/entry-.*\.js$/, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto('/', { waitUntil: 'commit' });

  const loading = page.getByText('Loading the lights map');
  await expect(loading).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(11, 16, 32)');
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length)).toBe(1);

  release();
  await expect(page.getByRole('combobox', { name: 'Search the map' })).toBeVisible();
  await expect(loading).toHaveCount(0);
});
