import { expect, type Page, test } from '@playwright/test';

import { clickMapCenter, DETAIL, mockBackend, type PathMock, PIN, rpcError, signIn } from './mock';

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

test('an open display has one solid gold button, and its links and badges are not gold', async ({ page }, info) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: FULL }, () => [], photoFiles);
  await page.goto('/?at=44.97000,-93.20000,13.00&d=maple-street-lights');
  await expect(page.getByRole('button', { name: 'Directions' })).toBeVisible();
  expect(await goldActions(page)).toEqual(['Directions']);
  const status = page.getByText(/^Lit tonight · seen/);
  expect(await status.evaluate((el) => getComputedStyle(el).backgroundColor), 'the lit status is not a gold block like a button').not.toBe(GOLD);
  for (const text of ['Listed by the owner', '‹ Back to the map', 'maple_family', 'Minneapolis']) {
    expect(await page.getByText(text, { exact: true }).first().evaluate((el) => getComputedStyle(el).color), text).not.toBe(GOLD);
  }
  // On a phone an open display hides the title row (tested below).
  if (info.project.name === 'desktop') {
    expect(await page.getByRole('heading', { name: 'Lit & Found' }).evaluate((el) => getComputedStyle(el).color)).not.toBe(GOLD);
  }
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
  expect(checkIn, 'the check-in comes before Add photos, which few families use').toBeLessThan(await top('Add photos'));
  expect(checkIn).toBeLessThan(await top('Add to tour'));
  // The city and poster links share one line, so they leave no gap under the address.
  expect(Math.abs((await top('More lights in', false)) - (await top('Posted by', false)))).toBeLessThan(4);
});

const LINE = 'rgb(39, 48, 79)';

/** Colors of every visible line under the page header: bottom borders and hairline shadows. */
function headerLines(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('*')) {
      const box = el.getBoundingClientRect();
      if (box.top > 120 || box.width < 300) continue;
      const st = getComputedStyle(el);
      if (parseFloat(st.borderBottomWidth) > 0 && st.borderBottomStyle !== 'none') found.push(st.borderBottomColor);
      if (st.boxShadow !== 'none') found.push(st.boxShadow);
    }
    return found;
  });
}

test('a page opened from a shared link leads back to the map, under a night header line', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  await page.goto('/about');
  await expect(page.getByText('Lit & Found beta')).toBeVisible();
  const lines = await headerLines(page);
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) expect(line).toContain(LINE);
  await page.getByRole('link', { name: 'Back to the map' }).click();
  await expect(page.getByRole('button', { name: 'Best route here' })).toBeVisible();
  await expect(page).toHaveURL(/\/(\?.*)?$/);
});

test('profile and city pages keep gold off links and headings', async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, {
    profile_detail: (args) => ({
      id: '00000000-0000-4000-8000-000000000002', handle: args.p_handle, joined: '2025-11-20T00:00:00Z', mine: true, blocked: false, following: false,
      displays: [{ slug: PIN.slug, title: PIN.title, city: 'Minneapolis', like_count: 12, status: 'live', thumb: null }],
      tours: [{ id: '20000000-0000-4000-8000-000000000001', name: 'Lake loop', stops: 6, star_count: 3 }],
    }),
    my_social: {
      saved: [{ slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Edina', thumb: null, lit_state: 'lit' }],
      following: [], people: [{ id: '00000000-0000-4000-8000-000000000004', handle: 'jingle_jo' }], blocked: [],
    },
    my_tours: [],
    city_page: { name: 'Minneapolis', state: 'MN', slug: 'minneapolis', display_count: 1, lit_tonight: 1, contest_count: 0, bounds: [PIN.lng - 0.03, PIN.lat - 0.02, PIN.lng + 0.03, PIN.lat + 0.02], top: [PIN] },
    city_streets: [],
    best_block: [{ id: 52, name: 'Star Ave', display_count: 7, lit_tonight: 3, score: 21.5, lng: PIN.lng, lat: PIN.lat }],
  });
  await page.goto('/u/user_0123456789ab');
  await expect(page.getByTestId('profile-page')).toBeVisible();
  for (const text of ['+ Add lights', 'Lake loop', 'Maple Street Lights', 'Oak Avenue Glow', 'jingle_jo']) {
    expect(await page.getByText(text, { exact: true }).first().evaluate((el) => getComputedStyle(el).color), text).not.toBe(GOLD);
  }
  await page.goto('/mn/minneapolis');
  const award = page.getByRole('heading', { name: /Best block in Minneapolis/ });
  await expect(award).toBeVisible();
  expect(await award.evaluate((el) => getComputedStyle(el).color)).not.toBe(GOLD);
});

test("an action's message shows next to the button that was tapped", async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, { display_detail: DETAIL }, () => [], {
    '/rest/v1/display_follows': () => ({ status: 500, json: { message: 'Could not follow right now' } }),
  });
  await page.goto('/d/maple-street-lights');
  const follow = page.getByRole('button', { name: 'Follow this display' });
  await follow.click();
  const message = page.getByRole('alert').filter({ hasText: 'Could not follow right now' });
  await expect(message).toBeVisible();
  const button = (await follow.boundingBox())!;
  const box = (await message.boundingBox())!;
  expect(box.y).toBeGreaterThan(button.y + button.height);
  expect(box.y - (button.y + button.height)).toBeLessThan(24);
});

test('a tap beside a pin, inside a finger-sized circle, opens it', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
  await page.goto('/');
  await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
  await expect(async () => {
    await clickMapCenter(page, 17);
    await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
});

test("where two pins' tap circles overlap, the pin nearest the finger opens", async ({ page }) => {
  // 20 px apart at zoom 15, past clustering: 512 px tiles give 512 * 2^15 / 360 px per degree of longitude.
  const NEXT = { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'birch-lane-lights', title: 'Birch Lane Lights', lng: PIN.lng + 20 / ((512 * 2 ** 15) / 360) };
  for (const [dx, slug] of [[6, PIN.slug], [14, NEXT.slug]] as const) {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN, NEXT], display_detail: DETAIL });
    await page.goto(`/?at=${PIN.lat.toFixed(5)},${PIN.lng.toFixed(5)},15.00`);
    await expect(page.getByText('2 displays, 2 lit tonight')).toBeVisible();
    await expect(async () => {
      await clickMapCenter(page, dx);
      await expect(page).toHaveURL(new RegExp(`[?&]d=${slug}(&|$)`), { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
  }
});

test("on a phone an open display or route hides the map screen's title row", async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'the desktop side panel keeps it above the search');
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
  await page.goto('/?d=maple-street-lights');
  await expect(page.getByRole('heading', { name: 'Maple Street Lights' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lit & Found' })).toHaveCount(0);
  await expect(page.getByText('+ Add lights')).toHaveCount(0);
  await page.getByRole('button', { name: '‹ Back to the map' }).click();
  await expect(page.getByRole('heading', { name: 'Lit & Found' })).toBeVisible();
});

test('on a phone an open display still shows a failed load and the heat map hint', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'the desktop side panel always shows the title row');
  unmocked = await mockBackend(page, { displays_in_bbox: rpcError(500, 'database down'), display_detail: DETAIL });
  await page.goto('/?d=maple-street-lights');
  await expect(page.getByRole('heading', { name: 'Maple Street Lights' })).toBeVisible();
  await expect(page.getByText('Could not load displays')).toBeVisible();

  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
  await page.goto('/?at=40.00000,-95.00000,3.00&d=maple-street-lights');
  await expect(page.getByRole('heading', { name: 'Maple Street Lights' })).toBeVisible();
  await page.getByRole('button', { name: 'Heat map' }).click();
  await expect(page.getByText('Zoom in to see the heat map')).toBeVisible();
  await expect(page.getByText(/\d+ displays?,/)).toHaveCount(0);
});

test("the add form's fields have labels that stay, and its map needs two fingers to move", async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, {});
  await page.goto('/add');
  await page.getByRole('button', { name: 'A place I saw' }).click();
  for (const label of ['Name', 'Street address', 'City', 'ZIP', 'Description', 'Hours']) {
    const field = page.getByLabel(label, { exact: true });
    await expect(field, label).toBeVisible();
    await field.fill('x');
    await expect(page.getByText(label, { exact: true }), `${label} stays shown after typing`).toBeVisible();
  }
  await expect(page.locator('.maplibregl-cooperative-gesture-screen')).toHaveCount(1);
});
