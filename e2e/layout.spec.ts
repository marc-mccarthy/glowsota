import { expect, type Page, test } from '@playwright/test';

import type { Pin } from '../src/lib/types';
import { CENTER, clickMapCenter, DETAIL, MOCK_TILES, mockBackend, PIN, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const at = (page: Page) => new URL(page.url()).searchParams.get('at');
const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);

async function sheetHeight(page: Page) {
  const box = await page.getByTestId('sheet').boundingBox();
  return Math.round(box?.height ?? 0);
}

test('the app is called Lit & Found on the map, in the tab and on the rules page', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Lit & Found' })).toBeVisible();
  await expect(page).toHaveTitle(/Lit & Found/);
  await page.getByRole('link', { name: 'Rules' }).click();
  await expect(page.getByText('Lit & Found beta')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Glowsota');
});

test.describe('shareable map view', () => {
  test('a shared link opens the same view with its display', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/?at=45.00000,-93.30000,14.00&d=maple-street-lights');
    await expect(page.getByRole('heading', { name: 'Maple Street Lights' })).toBeVisible();
    await expect(page.getByText('123 Maple St, Minneapolis')).toBeVisible();
    await expect.poll(() => at(page)).toBe('45.00000,-93.30000,14.00');
    expect(param(page, 'd')).toBe('maple-street-lights');
  });

  test('closing the display takes it out of the URL and keeps the view', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/?at=45.00000,-93.30000,14.00&d=maple-street-lights');
    await page.getByRole('button', { name: 'Back to the map' }).click();
    await expect(page.getByText('Tap a glowing pin to see the lights.', { exact: false })).toBeVisible();
    await expect.poll(() => param(page, 'd')).toBeNull();
    expect(at(page)).toBe('45.00000,-93.30000,14.00');
  });

  test('the browser back button closes an opened display and stays in the app', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/');
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    await expect(async () => {
      await clickMapCenter(page);
      await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.locator('canvas.maplibregl-canvas')).toHaveCount(1);
    await page.goBack();
    await expect.poll(() => param(page, 'd')).toBeNull();
    await expect(page.getByText('Tap a glowing pin to see the lights.', { exact: false })).toBeVisible();
  });

  test('a link to a display alone flies the map to it', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: { ...DETAIL, lng: -93.25, lat: 44.95 } });
    await page.goto('/?d=maple-street-lights');
    await expect.poll(() => at(page), { timeout: 20_000 }).toBe('44.95000,-93.25000,15.00');
  });

  test('signing in from the panel returns to the same view and display', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/?at=45.00000,-93.30000,14.00&d=maple-street-lights');
    await page.getByRole('button', { name: 'Report this listing' }).click();
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(new URL(page.url()).searchParams.get('next')).toBe('/?at=45.00000,-93.30000,14.00&d=maple-street-lights');
  });

  test('a bad view in the URL falls back to the opening view', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [] });
    await page.goto('/?at=999,abc,40');
    await expect.poll(() => at(page)).toBe(`${CENTER.lat.toFixed(5)},${CENTER.lng.toFixed(5)},9.50`);
  });
});

test.describe('opening on the user', () => {
  test.use({ geolocation: { latitude: 45.05, longitude: -93.1 }, permissions: ['geolocation'] });

  test('the map opens on the browser location when it is allowed', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [] });
    await page.goto('/');
    await expect.poll(() => at(page)?.split(',').slice(0, 2).join(','), { timeout: 20_000 }).toBe('45.05000,-93.10000');
  });
});

test.describe('a map move after leaving the map', () => {
  test.use({ geolocation: { latitude: 45.05, longitude: -93.1 }, permissions: ['geolocation'] });

  test('the map view stays out of the next page\'s address', async ({ page }) => {
    // The location answers late, as on a slow phone, so the map moves after the sign-in page opens.
    await page.addInitScript(() => {
      const geo = navigator.geolocation;
      const late = <T extends (...a: never[]) => unknown>(fn: T) =>
        ((ok: PositionCallback, ...rest: unknown[]) => fn.call(geo, ((p: GeolocationPosition) => setTimeout(() => ok(p), 1500)) as never, ...(rest as never[]))) as unknown as T;
      geo.getCurrentPosition = late(geo.getCurrentPosition);
      geo.watchPosition = late(geo.watchPosition);
    });
    unmocked = await mockBackend(page, { displays_in_bbox: [] });
    await page.goto('/');
    await page.getByText('+ Add lights').click();
    await expect(page).toHaveURL(/\/login\?next=%2Fadd$/);
    await page.waitForTimeout(3_000);
    expect(new URL(page.url()).search).toBe('?next=%2Fadd');
    await page.goBack();
    await expect.poll(() => at(page)?.split(',').slice(0, 2).join(','), { timeout: 20_000 }).toBe('45.05000,-93.10000');
  });
});

test.describe('desktop side panel', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 768, 'desktop layout only');

  test('the panel sits left of the map', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
    await page.goto('/');
    const panel = await page.getByTestId('side-panel').boundingBox();
    const map = await page.locator('canvas.maplibregl-canvas').boundingBox();
    expect(panel).toMatchObject({ x: 0, width: 400, height: 900 });
    expect(map?.x).toBeGreaterThanOrEqual(400);
    expect(Math.round((map?.x ?? 0) + (map?.width ?? 0))).toBe(1440);
    await expect(page.getByTestId('sheet')).toHaveCount(0);
  });

  test('narrowing the window to a phone keeps the map and its view', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/?at=45.00000,-93.30000,14.00&d=maple-street-lights');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('sheet')).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByTestId('side-panel')).toBeVisible();
    await expect(page.locator('canvas.maplibregl-canvas')).toHaveCount(1);
    expect(at(page)).toBe('45.00000,-93.30000,14.00');
  });
});

test.describe('phone bottom sheet', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) >= 768, 'phone layout only');

  test('the sheet peeks over a full-screen map', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
    await page.goto('/');
    await expect.poll(() => sheetHeight(page)).toBe(148);
    const map = await page.locator('canvas.maplibregl-canvas').boundingBox();
    expect(map).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
    await expect(page.getByTestId('side-panel')).toHaveCount(0);
  });

  test('the handle steps through peek, half and full', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
    await page.goto('/');
    const handle = page.getByRole('button', { name: 'Expand the panel' });
    await handle.click();
    await expect.poll(() => sheetHeight(page)).toBe(422);
    await page.getByRole('button', { name: 'Expand the panel' }).click();
    await expect.poll(() => sheetHeight(page)).toBe(724);
    await page.getByRole('button', { name: 'Collapse the panel' }).click();
    await expect.poll(() => sheetHeight(page)).toBe(148);
  });

  test('dragging the sheet settles on the nearest stop', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
    await page.goto('/');
    await expect.poll(() => sheetHeight(page)).toBe(148);
    const drag = async(fromY: number, toY: number) => {
      await page.mouse.move(195, fromY);
      await page.mouse.down();
      for (let i = 1; i <= 20; i++) await page.mouse.move(195, fromY + ((toY - fromY) * i) / 20);
      // Hold still so the release is a slow drag, not a flick.
      await page.waitForTimeout(150);
      await page.mouse.move(195, toY);
      await page.mouse.up();
    };
    await drag(844 - 148 + 60, 844 - 700 + 60);
    await expect.poll(() => sheetHeight(page)).toBe(724);
    await drag(844 - 724 + 60, 844 - 400 + 60);
    await expect.poll(() => sheetHeight(page)).toBe(422);
    // Both drags start and end on the header's Rules link; a drag must not open it.
    expect(new URL(page.url()).pathname).toBe('/');
    // A keyboard press on the link afterwards still opens it.
    await page.waitForTimeout(600);
    await page.getByRole('link', { name: 'Rules' }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/about');
  });

  test('with a display open, dragging its content raises the sheet to full', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/');
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    await expect(async () => {
      await clickMapCenter(page);
      await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await expect.poll(() => sheetHeight(page)).toBe(422);
    const heading = await page.getByRole('heading', { name: 'Maple Street Lights' }).boundingBox();
    const fromY = heading!.y + heading!.height / 2;
    await page.mouse.move(120, fromY);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) await page.mouse.move(120, fromY - (300 * i) / 20);
    await page.waitForTimeout(150);
    await page.mouse.up();
    await expect.poll(() => sheetHeight(page)).toBe(724);
    await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/);
  });

  test('with a display open at half, a mouse wheel scrolling down raises the sheet to full', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/');
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    await expect(async () => {
      await clickMapCenter(page);
      await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await expect.poll(() => sheetHeight(page)).toBe(422);
    const heading = await page.getByRole('heading', { name: 'Maple Street Lights' }).boundingBox();
    await page.mouse.move(120, heading!.y + heading!.height / 2);
    await page.mouse.wheel(0, 200);
    await expect.poll(() => sheetHeight(page)).toBe(724);
  });

  test('with a display open at half, a tap on a content button still works', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: async (d: object) => void ((window as unknown as { shared: object }).shared = d) });
    });
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/');
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    await expect(async () => {
      await clickMapCenter(page);
      await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await expect.poll(() => sheetHeight(page)).toBe(422);
    await page.getByRole('button', { name: 'Share' }).tap();
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: { title: string } }).shared?.title)).toBe('Maple Street Lights');
    expect(await sheetHeight(page)).toBe(422);
  });

  test('content scrolled at full is back at the top after a drag down to half', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/');
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    await expect(async () => {
      await clickMapCenter(page);
      await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Expand the panel' }).click();
    await expect.poll(() => sheetHeight(page)).toBe(724);
    const scrolled = () => page.getByTestId('sheet').evaluate((sheet) =>
      Math.max(...[...sheet.querySelectorAll('*')].map((el) => el.scrollTop)));
    await page.mouse.move(195, 500);
    await page.mouse.wheel(0, 400);
    await expect.poll(scrolled).toBeGreaterThan(0);
    const handle = await page.getByTestId('sheet-handle').boundingBox();
    const fromY = handle!.y + handle!.height / 2;
    await page.mouse.move(195, fromY);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) await page.mouse.move(195, fromY + (300 * i) / 20);
    await page.waitForTimeout(150);
    await page.mouse.up();
    await expect.poll(() => sheetHeight(page)).toBe(422);
    await expect.poll(scrolled).toBe(0);
  });

  test('opening a pin raises the sheet to half and keeps the pin in view above it', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/');
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    await expect(async () => {
      await clickMapCenter(page);
      await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await expect.poll(() => sheetHeight(page)).toBe(422);
    await expect(page.getByRole('heading', { name: 'Maple Street Lights' })).toBeVisible();
    // The map shows a pointer over a pin: the pin sits in the middle of the map left above the sheet.
    const canvas = page.locator('canvas.maplibregl-canvas');
    await expect(async () => {
      await page.mouse.move(195, (844 - 422) / 2);
      await expect(canvas).toHaveCSS('cursor', 'pointer', { timeout: 500 });
    }).toPass({ timeout: 5_000 });
  });
});

test('the about page says what is private and that posts are screened by OpenAI', async ({ page }) => {
  unmocked = await mockBackend(page, {});
  await page.goto('/about');
  await expect(page.getByText('Privacy', { exact: true })).toBeVisible();
  await expect(page.getByText(/Your email is used only to sign you in/)).toBeVisible();
  await expect(page.getByText(/checked automatically by the OpenAI moderation service/)).toBeVisible();
});

test('a group is gold only when a display in it is lit tonight, and the map key says what each mark means', async ({ page }) => {
  const near = (i: number, lng: number, lit_state: Pin['lit_state']): Pin => ({
    ...PIN, id: `10000000-0000-4000-8000-00000000010${i}`, slug: `pin-${i}`, lng: lng + i * 0.002, lit_state,
  });
  const pins = [near(1, CENTER.lng - 0.05, 'lit'), near(2, CENTER.lng - 0.05, 'unknown'), near(3, CENTER.lng + 0.05, 'dark'), near(4, CENTER.lng + 0.05, 'unknown')];
  unmocked = await mockBackend(page, { displays_in_bbox: pins });
  await page.goto('/?at=44.97000,-93.20000,11.00');
  await expect(page.locator('[data-cluster-lit="1/2"]')).toHaveCount(1);

  const button = page.getByRole('button', { name: 'Map key' });
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  const key = page.getByRole('group', { name: 'Map key' });
  await expect(key).toBeHidden();
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  for (const label of ['Lit tonight', 'Not checked tonight', 'Dark tonight', 'Faded: not seen this season', 'Group with lights on tonight', 'Group with none lit yet', 'Glowing street']) {
    await expect(key.getByText(label, { exact: true })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(key).toBeHidden();
  await expect(button).toBeFocused();

  await button.click();
  await page.mouse.click(10, 500);
  await expect(key).toBeHidden();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
});

test('an address the app does not have says so and leads back to the map', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  await page.goto('/no/such/page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page.getByText('This page is not on Lit & Found. The link may be old or mistyped.')).toBeVisible();
  await expect(page.getByText('Unmatched Route'), 'never the developer page').toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sitemap' }), 'the route list stays hidden').toHaveCount(0);
  await page.getByRole('button', { name: 'Back to the map' }).click();
  await expect(page.getByRole('heading', { name: 'Lit & Found' })).toBeVisible();
});

test('on a phone the map credits wrap clear of the map buttons', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'the map buttons float over the map only on phones');
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  const credits = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap';
  await page.route(`${MOCK_TILES}/style.json`, (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: { credits: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: credits } },
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': '#0b1020' } },
          { id: 'credits', type: 'circle', source: 'credits' },
        ],
      },
    }),
  );
  await page.goto('/');
  const line = page.locator('.maplibregl-ctrl-attrib');
  await expect(line).toContainText('OpenStreetMap');
  const box = (await line.boundingBox())!;
  const buttons = (await page.locator('.maplibregl-ctrl-top-right').boundingBox())!;
  expect(box.x + box.width, 'the credits end before the buttons begin').toBeLessThanOrEqual(buttons.x);
});

test('the browser tab names the screen, and the map again after Back', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
  await page.goto('/');
  await expect(page).toHaveTitle('Lit & Found');
  await page.getByRole('link', { name: 'Rules' }).click();
  await expect(page).toHaveTitle('About and rules | Lit & Found');
  await page.goBack();
  await expect(page).toHaveTitle('Lit & Found');
  await page.goto('/d/maple-street-lights');
  await expect(page).toHaveTitle('Maple Street Lights | Lit & Found');
});

test('the map credits fold into their (i) button after five seconds, and it opens them again', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  await page.route(`${MOCK_TILES}/style.json`, (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: { credits: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Data from OpenStreetMap' } },
        layers: [{ id: 'credits', type: 'circle', source: 'credits' }],
      },
    }),
  );
  await page.goto('/');
  const credits = page.locator('.maplibregl-ctrl-attrib');
  await expect(credits).toHaveClass(/maplibregl-compact-show/);
  await expect(credits).not.toHaveClass(/maplibregl-compact-show/, { timeout: 8_000 });
  await credits.locator('.maplibregl-ctrl-attrib-button').click();
  await expect(credits).toHaveClass(/maplibregl-compact-show/);
});

test('on a phone the map buttons sit below the floating search only on the main map', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'the search floats over the map only on phones');
  await signIn(page);
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] });
  await page.goto('/');
  const top = async () => {
    const map = (await page.locator('.maplibregl-map').first().boundingBox())!;
    return (await page.locator('.maplibregl-ctrl-top-right').first().boundingBox())!.y - map.y;
  };
  await expect.poll(top).toBeGreaterThanOrEqual(100);
  await page.goto('/add');
  await page.getByRole('button', { name: 'A place I saw' }).click();
  await expect.poll(top).toBeLessThan(30);
});
