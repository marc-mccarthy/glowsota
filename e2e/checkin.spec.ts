import { expect, test } from '@playwright/test';

import { DETAIL, mockBackend, PIN, rpcError, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const AT_THE_HOUSE = { latitude: DETAIL.lat, longitude: DETAIL.lng };

test.describe('at the display', () => {
  test.use({ geolocation: AT_THE_HOUSE, permissions: ['geolocation'] });

  test('a lone dark report says it waits for more people', async ({ page }) => {
    const sent: Record<string, unknown>[] = [];
    await signIn(page);
    unmocked = await mockBackend(page, {
      display_detail: DETAIL,
      check_in: (args) => (sent.push(args), 'dark_pending'),
    });
    await page.goto('/d/maple-street-lights');
    await page.getByRole('button', { name: "It's dark" }).click();
    await expect(page.getByText('Thanks. It shows as dark once more people say so.')).toBeVisible();
    expect(sent).toEqual([{ p_display: DETAIL.id, p_lng: DETAIL.lng, p_lat: DETAIL.lat, p_state: 'dark' }]);
  });

  test('a second check-in within 6 hours is explained in plain words', async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page, { display_detail: DETAIL, check_in: rpcError(400, 'already checked in') });
    await page.goto('/d/maple-street-lights');
    await page.getByRole('button', { name: 'Lit tonight' }).click();
    await expect(page.getByText('You already checked in here in the last 6 hours.')).toBeVisible();
  });
});

test.describe('away from the display', () => {
  test.use({ geolocation: { latitude: 45.2, longitude: -93.5 }, permissions: ['geolocation'] });

  test('a check-in from far away says to go there first', async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page, { display_detail: DETAIL, check_in: rpcError(400, 'too far from display') });
    await page.goto('/d/maple-street-lights');
    await page.getByRole('button', { name: 'Lit tonight' }).click();
    await expect(page.getByText('Check in when you are at the display. Your location shows you more than 500 feet away; if you are there, wait a moment for it to settle and try again.')).toBeVisible();
  });
});

test('a display nobody has seen lit this season says so on the panel and in the list', async ({ page }) => {
  const lastYear = new Date(Date.now() - 360 * 86_400_000).toISOString();
  unmocked = await mockBackend(page, {
    display_detail: { ...DETAIL, lit_state: 'unknown', confirmed: false, last_lit_at: lastYear },
    displays_in_bbox: [{ ...PIN, lit_state: 'unknown', confirmed: false }],
    nearby_displays: [{ ...PIN, lit_state: 'unknown', confirmed: false, meters: 644 }],
  });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await expect(page.getByText('0.4 mi · Not seen this season · ★', { exact: false })).toBeVisible();
  await page.goto('/d/maple-street-lights');
  await expect(page.getByText(/^Not seen lit yet this season · last seen lit \w+ \d+/)).toBeVisible();
});
