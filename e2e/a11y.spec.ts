import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { expectNamesListed } from './feature-names';
import { DETAIL, mockBackend, mockRouting, PIN, signIn } from './mock';

// WCAG 2.2 AA scan of every screen in its main states (axe-core rules for levels A and AA).
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// axe joins the text of a button's inner blocks with no space ("Lights" + "Lit tonight" reads "lightslit tonight"),
// so its label-in-name finds are checked again against innerText, which keeps the line between blocks.
async function labelHoldsText(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
    const name = words(el.getAttribute('aria-label') ?? '').join(' ');
    return ` ${name} `.includes(` ${words((el as HTMLElement).innerText).join(' ')} `);
  });
}

// `data` holds control names that are nothing but mock data, such as a comment's author or a hunt square.
async function expectNoViolations(page: Page, data: string[] = []) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const found: string[] = [];
  for (const v of violations) {
    const nodes: string[] = [];
    for (const n of v.nodes) {
      const target = n.target.join(' ');
      if (v.id === 'label-content-name-mismatch' && (await labelHoldsText(page, target))) continue;
      nodes.push(target);
    }
    if (nodes.length) found.push(`${v.id}: ${v.help} [${nodes.slice(0, 4).join(' | ')}]`);
  }
  expect(found).toEqual([]);
  await expectNamesListed(page, data);
}

// On a phone axe skips what sits below the half-open sheet, so the sheet opens fully first.
async function openSheet(page: Page) {
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await page.waitForTimeout(400);
}

const PINS = [PIN, { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'elm-glow', lng: PIN.lng + 0.01, lat: PIN.lat + 0.005, lit_state: null }];
const NEAR = [
  { ...PIN, meters: 640 },
  { ...PIN, id: '10000000-0000-4000-8000-000000000003', slug: 'candy-cane-lane', title: 'Candy Cane Lane', like_count: 31, meters: 1450 },
];
const STOPS = [
  { kind: 'street', id: '41', slug: null, title: 'Candy Ln', city: 'Edina', lng: -93.196, lat: 44.972, displays: 6, lit: 4, popular: 18, lights: 10 },
  { kind: 'display', id: PIN.id, slug: PIN.slug, title: PIN.title, city: 'Minneapolis', lng: PIN.lng, lat: PIN.lat, displays: 1, lit: 1, popular: 9, lights: 2 },
];
const DETAIL_FULL = {
  ...DETAIL,
  poster: 'maple_family',
  hours: '5 to 10 pm',
  tags: ['drive_by', 'music_sync'],
  comments: [{ id: 'c1', user_id: '00000000-0000-4000-8000-000000000002', handle: 'snowfan', body: 'Kids loved it!', created_at: '2026-12-01T00:00:00Z', reply_to: null, mine: false, by_owner: false }],
};
const BASE = { displays_in_bbox: PINS, display_detail: DETAIL_FULL, nearby_displays: NEAR, route_stops: STOPS };

test.describe('map', () => {
  test.beforeEach(async ({ page }) => {
    await mockBackend(page, BASE);
    await mockRouting(page);
  });

  test('map and near list', async ({ page }) => {
    await page.goto('/?at=44.97000,-93.20000,13.00');
    await page.getByTestId('near-row-candy-cane-lane').waitFor();
    await openSheet(page);
    await expectNoViolations(page);
  });

  test('display panel', async ({ page }) => {
    await page.goto('/?at=44.97000,-93.20000,13.00&d=maple-street-lights');
    await page.getByText('Kids loved it!').waitFor();
    await openSheet(page);
    await expectNoViolations(page, ['snowfan']);
  });

  test('search suggestions', async ({ page }) => {
    await page.goto('/?at=44.97000,-93.20000,13.00');
    await page.getByRole('combobox', { name: 'Search the map' }).fill('maple');
    await page.waitForTimeout(800);
    await expectNoViolations(page);
  });

  test('route planned', async ({ page }) => {
    await page.goto('/?at=44.97000,-93.20000,14.00');
    await page.getByRole('button', { name: 'Best route here' }).click();
    await page.getByTestId('route-summary').waitFor();
    await openSheet(page);
    await expectNoViolations(page);
  });
});

test('photo viewer', async ({ page }) => {
  const photos = [1, 2].map((n) => ({ id: `p${n}`, full: `demo/${n}.svg`, thumb: `demo/${n}_t.svg`, pending: false }));
  await mockBackend(page, { display_detail: { ...DETAIL_FULL, photos } });
  await page.route('**/storage/v1/object/public/photos/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6"/>' }));
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Open photo 1 of 2 full screen' }).click();
  await page.getByRole('dialog', { name: 'Photos of Maple Street Lights' }).waitFor();
  await expectNoViolations(page, ['snowfan']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open photo 1 of 2 full screen' })).toBeFocused();
});

test('drive mode', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: PIN.lat, longitude: PIN.lng });
  const trip = { stops: STOPS, travel: 'drive', start: { lng: -93.21, lat: 44.96 }, finish: { lng: -93.21, lat: 44.96 }, at: 0, passenger: null };
  await page.addInitScript((t) => window.localStorage.setItem('drive-trip', t), JSON.stringify(trip));
  await mockBackend(page);
  await page.goto('/drive');
  await page.getByRole('button', { name: /^Navigate to/ }).waitFor();
  await expectNoViolations(page);
});

for (const step of ['setup', 'play', 'end']) {
  test(`light hunt ${step}`, async ({ page }) => {
    const trip = { stops: STOPS, travel: 'drive', start: null, finish: null, at: 0, passenger: null };
    await page.addInitScript((t) => window.localStorage.setItem('drive-trip', t), JSON.stringify(trip));
    await mockBackend(page);
    await page.goto('/hunt');
    await page.getByLabel('Player 1 first name').fill('Ava');
    if (step !== 'setup') {
      await page.getByRole('button', { name: 'Start the hunt' }).click();
      await page.getByTestId('hunt-card').getByRole('checkbox').first().click();
    }
    const squares = step === 'play' ? await page.getByTestId('hunt-card').getByRole('checkbox').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label') ?? '')) : [];
    if (step === 'end') await page.getByRole('button', { name: 'Finish the hunt' }).click();
    await expectNoViolations(page, [...squares, ...STOPS.map((stop) => stop.title)]);
  });
}

test("light hunt that's my house", async ({ page }) => {
  await mockBackend(page);
  await page.goto('/hunt');
  await page.getByLabel('Player 1 first name').fill('Ava');
  await page.getByRole('radio', { name: /^That's my house:/ }).click();
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await page.getByRole('button', { name: /^Ava claims it/ }).click();
  await expectNoViolations(page);
});

test('display page as owner', async ({ page }) => {
  await signIn(page);
  await mockBackend(page, { display_detail: { ...DETAIL_FULL, owner: true, owner_listed: true } });
  await page.goto('/d/maple-street-lights');
  await page.getByTestId('owner-panel').waitFor();
  await expectNoViolations(page, ['snowfan']);
});

test('tour page', async ({ page }) => {
  await mockBackend(page, {
    tour_detail: { id: '20000000-0000-4000-8000-000000000001', name: 'Lake loop', travel: 'drive', season: 'christmas', created_at: '2026-12-08T02:00:00Z', handle: 'snowfamily', mine: false, is_demo: false, star_count: 7, starred: false, stops: STOPS },
  });
  await mockRouting(page, { fail: true });
  await page.goto('/tour/20000000-0000-4000-8000-000000000001');
  await page.getByTestId('tour-page').waitFor();
  await expectNoViolations(page);
});

test('profile page', async ({ page }) => {
  await signIn(page);
  await mockBackend(page, {
    profile_detail: { id: '00000000-0000-4000-8000-000000000002', handle: 'maple_family', joined: '2025-11-20T00:00:00Z', mine: false, blocked: false, following: false, displays: [{ slug: PIN.slug, title: PIN.title, city: 'Minneapolis', like_count: 12, status: 'live', thumb: null }], tours: [] },
  });
  await page.goto('/u/maple_family');
  await page.getByTestId('profile-page').waitFor();
  await expectNoViolations(page);
});

test('my page', async ({ page }) => {
  await signIn(page);
  await mockBackend(page, { my_social: { saved: [], following: [], people: [], blocked: [] } });
  await page.goto('/me');
  await page.waitForTimeout(1_500);
  await expectNoViolations(page);
});

for (const kind of ['question', 'My house']) {
  test(`add display, ${kind}`, async ({ page }) => {
    await signIn(page);
    await mockBackend(page, { nearest_address: [{ full_address: '123 Maple St', city: 'Minneapolis', zip: '55401', lng: -93.2, lat: 44.97, meters: 6 }] });
    await page.goto('/add');
    const mine = page.getByRole('button', { name: 'My house' });
    await mine.waitFor();
    if (kind !== 'question') {
      await mine.click();
      await page.getByRole('button', { name: 'Post display' }).waitFor();
    }
    await expectNoViolations(page);
  });
}

test('city page', async ({ page }) => {
  await mockBackend(page, {
    city_page: { name: 'Minneapolis', state: 'MN', slug: 'minneapolis', display_count: 2, lit_tonight: 1, contest_count: 0, bounds: [PIN.lng - 0.03, PIN.lat - 0.02, PIN.lng + 0.03, PIN.lat + 0.02], top: PINS },
    city_streets: [{ id: 41, name: 'Candy Ln', city: 'Minneapolis', display_count: 9, lit_tonight: 5, glow_score: 19, lng: PIN.lng, lat: PIN.lat }],
    best_block: [],
  });
  await page.goto('/mn/minneapolis');
  await page.getByTestId('city-page').waitFor();
  await expectNoViolations(page);
});

test('admin queue', async ({ page }) => {
  await signIn(page);
  await mockBackend(page, {
    admin_queue: [{ kind: 'display', id: PIN.id, display_id: PIN.id, created_at: '2026-12-08T02:00:00Z', title: PIN.title, detail: '123 Maple St', slug: PIN.slug, thumb: null, reporter: null }],
  });
  await page.goto('/admin');
  await page.waitForTimeout(1_500);
  await expectNoViolations(page);
});

for (const url of ['/login?next=/add', '/about']) {
  test(`page ${url}`, async ({ page }) => {
    await mockBackend(page);
    await page.goto(url);
    await page.waitForTimeout(1_000);
    await expectNoViolations(page);
  });
}

test('page /about on a short screen, where its text scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mockBackend(page);
  await page.goto('/about');
  await page.waitForTimeout(1_000);
  await expectNoViolations(page);
});

// 2.4.7: every stop on the Tab path shows where focus is.
async function tabWithoutRing(page: Page, stops: number) {
  const bare: string[] = [];
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab');
    const seen = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const st = getComputedStyle(el);
      const ring = (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0) || st.boxShadow !== 'none';
      return ring ? '' : `${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.innerText.slice(0, 30)}`;
    });
    if (seen) bare.push(seen);
  }
  return [...new Set(bare)];
}

for (const [name, url] of Object.entries({ map: '/?at=44.97000,-93.20000,13.00', display: '/d/maple-street-lights', about: '/about', drive: '/drive', hunt: '/hunt' })) {
  test(`focus ring on every Tab stop: ${name}`, async ({ page }) => {
    const trip = { stops: STOPS, travel: 'drive', start: null, finish: null, at: 0, passenger: null };
    await page.addInitScript((t) => window.localStorage.setItem('drive-trip', t), JSON.stringify(trip));
    await mockBackend(page, BASE);
    await page.goto(url);
    await page.waitForTimeout(1_500);
    expect(await tabWithoutRing(page, 40)).toEqual([]);
  });
}

// 1.4.10: at 320 CSS px wide nothing needs a sideways scroll.
for (const url of ['/?at=44.97000,-93.20000,13.00', '/?at=44.97000,-93.20000,13.00&d=maple-street-lights', '/about', '/login', '/hunt']) {
  test(`fits 320 px wide: ${url}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await mockBackend(page, BASE);
    await page.goto(url);
    await page.waitForTimeout(1_500);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
}

test('fits 320 px wide: a page opened from a link, with a long name in its top bar', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mockBackend(page, { ...BASE, display_detail: { ...DETAIL_FULL, title: 'Marshall the Dancing Christmas Tree at Lights on Marshall' } });
  await page.goto('/d/maple-street-lights');
  await expect(page.getByRole('link', { name: 'Back to the map' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Marshall the Dancing/ }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

// 2.4.3: when the panel swaps what it shows, focus moves to the top of the new content instead of falling to the page.
test('focus follows the panel: open a display, go back, plan a route', async ({ page }) => {
  await mockBackend(page, BASE);
  await mockRouting(page);
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await page.getByTestId('near-row-candy-cane-lane').focus();
  await page.keyboard.press('Enter');
  const back = page.getByRole('button', { name: '‹ Back to the map' });
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');
  const plan = page.getByRole('button', { name: 'Plan a lights route' });
  await expect(plan).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('route-planner').getByRole('button', { name: '‹ Back to the map' })).toBeFocused();
});

// 4.1.3: a ready route is read out from a status region that was already on the page.
test('a planned route is announced', async ({ page }) => {
  await mockBackend(page, BASE);
  await mockRouting(page);
  await page.goto('/?at=44.97000,-93.20000,14.00');
  await page.getByRole('button', { name: 'Best route here' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Your lights route: / })).toHaveCount(1);
});

// 2.4.3: a button showing its spinner keeps focus, so a keyboard or screen-reader user is not sent to the top.
test('a busy button keeps focus', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: DETAIL.lat, longitude: DETAIL.lng });
  await signIn(page);
  await mockBackend(page, { display_detail: DETAIL });
  await page.route('**/rest/v1/rpc/check_in', async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.fulfill({ json: 'lit' });
  });
  await page.goto('/d/maple-street-lights');
  const lit = page.getByRole('button', { name: 'Lit tonight' });
  await lit.focus();
  await page.keyboard.press('Enter');
  await expect(lit).toHaveAttribute('aria-busy', 'true');
  await expect(lit).toBeFocused();
  await expect(lit).not.toHaveAttribute('aria-busy', 'true');
  await expect(lit).toBeFocused();
});

// 1.3.2 and 2.4.3: on a phone the search box at the top of the screen is the first Tab stop, not the last.
test('the search box comes first in Tab order', async ({ page }) => {
  await mockBackend(page, BASE);
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await page.waitForTimeout(1_000);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'Search the map' })).toBeFocused();
});

// 4.1.3: the tour page's notes go into a status region that waits on the page.
test('the tour page has a waiting status region for its notes', async ({ page }) => {
  await mockBackend(page, {
    tour_detail: { id: '20000000-0000-4000-8000-000000000001', name: 'Lake loop', travel: 'drive', season: 'christmas', created_at: '2026-12-08T02:00:00Z', handle: 'snowfamily', mine: false, is_demo: false, star_count: 7, starred: false, stops: STOPS },
  });
  await mockRouting(page, { fail: true });
  await page.goto('/tour/20000000-0000-4000-8000-000000000001');
  await page.getByTestId('tour-page').waitFor();
  await expect(page.getByTestId('tour-page').getByRole('status')).toHaveCount(1);
});

// Controls that only show after a tap are checked by name alone; the scans above cover each screen's contrast and roles.
test.describe('controls behind a tap are in the feature list', () => {
  const TOUR = { id: '20000000-0000-4000-8000-000000000001', name: 'Lake loop', travel: 'drive', season: 'christmas', created_at: '2026-12-08T02:00:00Z', handle: 'snowfamily', mine: false, is_demo: false, star_count: 7, starred: false, stops: STOPS };

  test('seasons and the clear chip', async ({ page }) => {
    await mockBackend(page, BASE);
    await page.goto('/?at=44.97000,-93.20000,13.00');
    await page.getByRole('button', { name: 'Season: Christmas' }).click();
    await page.getByRole('button', { name: 'Halloween' }).waitFor();
    await expectNamesListed(page);
    await page.getByRole('button', { name: 'Halloween' }).click();
    await page.getByRole('button', { name: 'Clear 1 filter' }).waitFor();
    await page.getByRole('button', { name: 'Lit tonight' }).first().click();
    await page.getByRole('button', { name: 'Clear 2 filters' }).waitFor();
    await expectNamesListed(page);
  });

  test('report menus on a display and its comment', async ({ page }) => {
    await signIn(page);
    await mockBackend(page, BASE);
    await page.goto('/d/maple-street-lights');
    await page.getByRole('button', { name: 'Report this listing' }).click();
    await page.getByRole('button', { name: 'This is my home, remove it' }).waitFor();
    await page.getByRole('button', { name: 'Report the comment from snowfan' }).click();
    await page.getByRole('button', { name: 'Safety concern' }).first().waitFor();
    await expectNamesListed(page, ['snowfan']);
  });

  test('report menu on a photo', async ({ page }) => {
    const photos = [1, 2].map((n) => ({ id: `p${n}`, full: `demo/${n}.svg`, thumb: `demo/${n}_t.svg`, pending: false }));
    await signIn(page);
    await mockBackend(page, { display_detail: { ...DETAIL_FULL, photos } });
    await page.route('**/storage/v1/object/public/photos/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6"/>' }));
    await page.goto('/d/maple-street-lights');
    await page.getByRole('button', { name: 'Open photo 1 of 2 full screen' }).click();
    await page.getByRole('button', { name: 'Report photo 1' }).click();
    await page.getByRole('button', { name: "Shows people, a car plate or a home's inside" }).waitFor();
    await expectNamesListed(page, ['snowfan']);
  });

  test('the owner removing a listing and replying', async ({ page }) => {
    await signIn(page);
    await mockBackend(page, { display_detail: { ...DETAIL_FULL, owner: true, owner_listed: true } });
    await page.goto('/d/maple-street-lights');
    await page.getByTestId('owner-panel').waitFor();
    await page.getByRole('button', { name: 'Remove my listing' }).click();
    await page.getByRole('button', { name: 'Keep it' }).waitFor();
    await page.getByRole('button', { name: 'Reply to snowfan' }).click();
    await page.getByRole('textbox', { name: 'Your reply' }).waitFor();
    await expectNamesListed(page, ['snowfan']);
  });

  test('the route planner before a route and its other starts', async ({ page }) => {
    await mockBackend(page, BASE);
    await mockRouting(page);
    await page.goto('/?at=44.97000,-93.20000,14.00');
    await openSheet(page);
    await page.getByRole('button', { name: 'Plan a lights route' }).click();
    await page.getByRole('button', { name: 'Plan route' }).waitFor();
    await expectNamesListed(page);
    await page.getByRole('button', { name: 'Start to finish' }).click();
    await page.getByRole('combobox', { name: 'Finish' }).waitFor();
    await expectNamesListed(page);
    await page.getByRole('button', { name: 'Around a place' }).click();
    await page.getByRole('combobox', { name: 'Place to plan around' }).waitFor();
    await expectNamesListed(page);
  });

  test("drive mode's list of maps apps", async ({ page }) => {
    const trip = { stops: STOPS, travel: 'drive', start: { lng: -93.21, lat: 44.96 }, finish: { lng: -93.21, lat: 44.96 }, at: 1, passenger: null };
    await page.addInitScript((t) => window.localStorage.setItem('drive-trip', t), JSON.stringify(trip));
    await mockBackend(page);
    await page.goto('/drive');
    await page.getByRole('button', { name: /^Navigate to/ }).click();
    await page.getByRole('button', { name: 'Open directions in Google Maps' }).waitFor();
    await expectNamesListed(page);
  });

  test('a second hunt player and the other car', async ({ page }) => {
    await mockBackend(page);
    await page.goto('/hunt');
    await page.getByRole('button', { name: '+ Add a player' }).click();
    await page.getByRole('button', { name: 'Remove player 2' }).waitFor();
    await page.getByRole('radio', { name: /^Race another car:/ }).click();
    await page.getByRole('textbox', { name: "The other car's code" }).waitFor();
    await expectNamesListed(page);
  });

  test('report menus on a profile and a tour', async ({ page }) => {
    await signIn(page);
    await mockBackend(page, {
      profile_detail: { id: '00000000-0000-4000-8000-000000000002', handle: 'maple_family', joined: '2025-11-20T00:00:00Z', mine: false, blocked: false, following: true, displays: [], tours: [] },
      tour_detail: TOUR,
    });
    await page.goto('/u/maple_family');
    await page.getByRole('button', { name: 'Report maple_family' }).click();
    await page.getByRole('button', { name: 'Offensive name or posts' }).waitFor();
    await expectNamesListed(page);
    await page.goto(`/tour/${TOUR.id}`);
    await page.getByRole('button', { name: 'Report the tour Lake loop' }).click();
    await page.getByRole('button', { name: 'Offensive name' }).waitFor();
    await expectNamesListed(page, ['snowfamily']);
  });

  test("the owner's tour page", async ({ page }) => {
    await signIn(page);
    await mockBackend(page, { tour_detail: { ...TOUR, mine: true } });
    await mockRouting(page, { fail: true });
    await page.goto(`/tour/${TOUR.id}`);
    await page.getByRole('button', { name: 'Delete this tour' }).click();
    await page.getByRole('button', { name: 'Tap again to delete the tour' }).waitFor();
    await expectNamesListed(page, ['snowfamily']);
  });

  test('a report in the moderation queue', async ({ page }) => {
    await signIn(page);
    await mockBackend(page, {
      admin_queue: [{ kind: 'report', id: '7', display_id: PIN.id, target_type: 'display', target_id: PIN.id, created_at: '2026-12-08T02:00:00Z', title: 'spam', detail: `display: ${PIN.title}`, slug: PIN.slug, thumb: null, reporter: 'snowfan', ban_name: 'maple_family' }],
    });
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Remove for good' }).waitFor();
    await expectNamesListed(page);
  });

  test('a city with contest entries', async ({ page }) => {
    await mockBackend(page, {
      city_page: { name: 'Minneapolis', state: 'MN', slug: 'minneapolis', display_count: 2, lit_tonight: 1, contest_count: 2, bounds: [PIN.lng - 0.03, PIN.lat - 0.02, PIN.lng + 0.03, PIN.lat + 0.02], top: PINS },
      city_streets: [],
      best_block: [],
    });
    await page.goto('/mn/minneapolis');
    await page.getByRole('button', { name: 'See city contest entries on the map' }).waitFor();
    await expectNamesListed(page);
  });
});

test('a control the feature list does not name fails the scan', async ({ page }) => {
  await mockBackend(page);
  await page.goto('/about');
  await page.getByText('Lit & Found beta').waitFor();
  await expectNamesListed(page);
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.setAttribute('aria-label', 'Not a listed control');
    document.body.append(button);
  });
  await expect(expectNamesListed(page)).rejects.toThrow(/Not a listed control/);
});
