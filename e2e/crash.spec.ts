import { expect, test } from '@playwright/test';

import { DETAIL, mockBackend, PIN } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

test('a screen that crashes shows a way out instead of a blank page, and sends nothing while error reports are off', async ({ page }) => {
  // A display with no photo list makes its screen throw while drawing.
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, photos: null } as unknown as typeof DETAIL, displays_in_bbox: [PIN] });
  page.on('pageerror', () => {});
  await page.goto('/d/maple-street-lights');
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to the map' }).click();
  await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
});
