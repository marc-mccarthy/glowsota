import { expect, test } from '@playwright/test';

import { clickMapCenter, DETAIL, mockBackend, PIN, rpcError, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

test.describe('map', () => {
  test('loads the night map with the display count', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN, { ...PIN, id: 'x', slug: 'dark-house', lng: -93.4, lit_state: 'dark' }] });
    await page.goto('/');
    await expect(page.getByText('2 displays, 1 lit tonight')).toBeVisible();
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  });

  test('says so when displays cannot load, as an alert with Try again', async ({ page }) => {
    // The map asks again as it settles, so the database stays down until Try again.
    let up = false;
    unmocked = await mockBackend(page, { displays_in_bbox: () => (up ? [PIN] : rpcError(500, 'database down')) });
    await page.goto('/');
    await expect(page.getByRole('alert').filter({ hasText: 'Could not load displays' })).toBeVisible();
    up = true;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    await expect(page.getByText('Could not load displays')).toHaveCount(0);
  });

  test('a pin opens its display in the panel and the URL', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [PIN], display_detail: DETAIL });
    await page.goto('/');
    await expect(page.getByText('1 display, 1 lit tonight')).toBeVisible();
    // The pin sits at the map's opening center; retry until MapLibre has drawn the pin layer.
    await expect(async () => {
      await clickMapCenter(page);
      await expect(page).toHaveURL(/[?&]d=maple-street-lights(&|$)/, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Maple Street Lights' })).toBeVisible();
    await expect(page.getByText('123 Maple St, Minneapolis')).toBeVisible();
    await expect(page.getByText('Lit tonight', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Star, 4 stars' })).toHaveText('★ 4');
    await expect(page.getByText('Sample listing for testing the map')).toHaveCount(0);
  });

  test('a demo display says it is a sample, not a place to visit', async ({ page }) => {
    unmocked = await mockBackend(page, { display_detail: { ...DETAIL, is_demo: true } });
    await page.goto('/d/maple-street-lights');
    await expect(page.getByText('Sample listing for testing the map. It is not a real display, so please do not visit.')).toBeVisible();
  });
});

test.describe('sign-in gate', () => {
  test('reporting while signed out goes to sign-in and the link returns to the display', async ({ page }) => {
    unmocked = await mockBackend(page, { display_detail: DETAIL });
    await page.goto('/d/maple-street-lights');
    await page.getByRole('button', { name: 'Report this listing' }).click();
    await expect(page).toHaveURL(/\/login\?next=%2Fd%2Fmaple-street-lights$/);
    await expect(page.getByText('Sign in to post')).toBeVisible();

    const send = page.getByRole('button', { name: 'Email me a link' });
    await expect(page.getByText('Your email', { exact: true }), 'the box keeps its name once someone types').toBeVisible();
    await page.getByRole('textbox', { name: 'Your email' }).fill('not-an-email');
    await expect(send).toBeDisabled();
    await page.getByPlaceholder('you@example.com').fill('family@example.com');
    const otp = page.waitForRequest((r) => r.url().includes('/auth/v1/otp'));
    await send.click();
    const url = new URL((await otp).url());
    expect(url.searchParams.get('redirect_to')).toMatch(/\/d\/maple-street-lights$/);
    await expect(page.getByText('Check family@example.com for your sign-in link')).toBeVisible();
  });

  test('a signed-in visit to the sign-in link goes back to the page it came from', async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page, { display_detail: DETAIL });
    await page.goto('/login?next=%2Fd%2Fmaple-street-lights');
    await expect(page).toHaveURL(/\/d\/maple-street-lights$/);
    await expect(page.getByText('123 Maple St, Minneapolis')).toBeVisible();
  });

  test('add lights asks a signed-out visitor to sign in', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: [] });
    await page.goto('/');
    await page.getByText('+ Add lights').click();
    await expect(page).toHaveURL(/\/login\?next=%2Fadd$/);
  });
});

test.describe('add a display', () => {
  test('posting stays off until the pin, name, address and city are filled', async ({ page }) => {
    await signIn(page);
    const created: Record<string, unknown>[] = [];
    unmocked = await mockBackend(page, {
      nearest_address: [{ full_address: '123 Maple St', city: 'Minneapolis', zip: '55401', meters: 6 }],
      post_display: (args) => {
        created.push(args);
        return rpcError(400, 'duplicate:maple-street-lights');
      },
    });
    await page.goto('/add');
    await expect(page.getByRole('button', { name: 'Post display' }), 'the form waits for "My house" or "A place I saw"').toHaveCount(0);
    await page.getByRole('button', { name: 'A place I saw' }).click();
    const post = page.getByRole('button', { name: 'Post display' });
    const name = page.getByPlaceholder(/^Name, for example/);
    const address = page.getByLabel('Street address', { exact: true });
    const city = page.getByLabel('City', { exact: true });
    const placePin = () =>
      expect(async () => {
        await clickMapCenter(page);
        await expect(address).toHaveValue('123 Maple St', { timeout: 1_000 });
      }).toPass({ timeout: 20_000 });
    await expect(post).toBeDisabled();

    await name.fill('Maple Street Lights');
    await city.fill('Minneapolis');
    await expect(post, 'the pin is required').toBeDisabled();
    await expect(page.getByText('Place the pin on the house.'), 'the form says what it still needs').toBeVisible();

    await placePin();
    await expect(page.getByLabel('ZIP', { exact: true }), 'the nearest address fills the form').toHaveValue('55401');
    await expect(post).toBeEnabled();

    await name.fill('Ma');
    await expect(post, 'a two-letter name is too short').toBeDisabled();
    await name.fill('Maple Street Lights');
    await city.fill('');
    await expect(post, 'the city is required').toBeDisabled();
    await city.fill('Minneapolis');
    await address.fill('');
    await expect(post, 'the address is required').toBeDisabled();
    await placePin();
    await expect(post).toBeEnabled();
    await page.getByPlaceholder(/^Hours, for example/).fill(' 5 to 10 pm ');
    await page.getByRole('button', { name: 'Lights on: 5:30 pm' }).click();
    await page.getByRole('button', { name: 'Lights off: All night' }).click();
    await expect(page.getByRole('button', { name: 'Lights on: 5:30 pm' })).toHaveAttribute('aria-pressed', 'true');

    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    await page.route('**/rest/v1/rpc/post_display', async (route) => {
      await held;
      await route.fallback();
    });
    await post.click();
    await expect(page.getByRole('status').filter({ hasText: 'Saving the display' }), 'a screen reader hears the post saving').toBeAttached();
    release();
    await expect(page.getByRole('alert').filter({ hasText: 'This display is already on the map.' }), 'a screen reader hears the refusal').toBeVisible();
    await expect(page.getByRole('link', { name: 'Open it to add your photos' })).toHaveAttribute('href', '/d/maple-street-lights');
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ p_title: 'Maple Street Lights', p_address: '123 Maple St', p_city: 'Minneapolis', p_address_source: 'metrogis', p_hours: '5 to 10 pm', p_self: false, p_lights_on: '17:30', p_lights_off: '07:00' });
    expect(created[0], 'a post never claims to be the owner').not.toHaveProperty('p_is_owner');
  });

  test('a tap never replaces an address the person typed', async ({ page }) => {
    await signIn(page);
    let lookups = 0;
    unmocked = await mockBackend(page, {
      nearest_address: () => {
        lookups += 1;
        return [{ full_address: '123 Maple St', city: 'Minneapolis', zip: '55401', meters: 6 }];
      },
    });
    await page.goto('/add');
    await page.getByRole('button', { name: 'A place I saw' }).click();
    const address = page.getByLabel('Street address', { exact: true });
    await address.fill('9 Our Own Rd');
    await expect(async () => {
      await clickMapCenter(page);
      expect(lookups).toBeGreaterThan(0);
    }).toPass({ timeout: 20_000 });
    await expect(page.getByText('Place the pin on the house.'), 'the pin is placed').toHaveCount(0);
    // Give the lookup's answer time to reach the form, since a typed address must survive it.
    await page.waitForTimeout(1_000);
    await expect(address).toHaveValue('9 Our Own Rd');
    await expect(page.getByLabel('ZIP', { exact: true })).toHaveValue('');
  });

  test('the first search looks up Twin Cities addresses, and a street only moves the map', async ({ page }) => {
    await signIn(page);
    const metro: Record<string, unknown>[] = [];
    let lookups = 0;
    const street = { geometry: { coordinates: [-93.27, 44.98] }, properties: { type: 'street', name: 'Maple Street', city: 'Minneapolis', state: 'Minnesota', country: 'United States' } };
    unmocked = await mockBackend(page, {
      search_displays: [],
      search_addresses: (args) => {
        metro.push(args);
        return [{ full_address: '123 Maple St', city: 'Minneapolis', zip: '55401', lng: -93.26, lat: 44.98 }];
      },
      nearest_address: () => {
        lookups += 1;
        return [{ full_address: '123 Maple St', city: 'Minneapolis', zip: '55401', lng: -93.26, lat: 44.98, meters: 0 }];
      },
    }, () => [street]);
    await page.goto('/add');
    await page.getByRole('button', { name: 'A place I saw' }).click();
    const search = page.getByRole('combobox', { name: 'Search the address' });
    await page.getByPlaceholder(/^Name, for example/).fill('Maple Street Lights');

    await search.fill('maple street');
    await page.getByRole('option', { name: 'Maple Street, Minneapolis, Minnesota' }).click();
    await expect(page.getByText('Place the pin on the house.'), 'a street places no pin').toBeVisible();
    await expect(page.getByLabel('Street address', { exact: true }), 'and fills no house').toHaveValue('');
    expect(lookups).toBe(0);

    await search.fill('123 maple');
    await page.getByRole('option', { name: '123 Maple St, Minneapolis 55401' }).click();

    await expect(page.getByLabel('Street address', { exact: true })).toHaveValue('123 Maple St');
    await expect(page.getByLabel('City', { exact: true }), 'the city has no ZIP in it').toHaveValue('Minneapolis');
    await expect(page.getByLabel('ZIP', { exact: true })).toHaveValue('55401');
    expect(metro[0], 'the search was ranked near the Twin Cities before any pin').toMatchObject({ p_query: '123 maple' });
    expect(metro[0].p_lng).toEqual(expect.any(Number));
  });

  test('photos can be taken with the camera or chosen from the library', async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page);
    await page.goto('/add');
    await page.getByRole('button', { name: 'A place I saw' }).click();
    await expect(page.getByRole('button', { name: 'Choose up to 6 photos' })).toBeVisible();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Take a photo' }).click();
    const camera = await chooser;
    expect(await camera.element().getAttribute('capture'), 'the phone opens its camera').toBeTruthy();
    await camera.setFiles('e2e/fixtures/lights.jpg');
    await expect(page.getByRole('button', { name: 'Remove photo 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add more photos' })).toBeVisible();
  });

  test('a failed address lookup says so instead of staying silent', async ({ page }) => {
    await signIn(page);
    let lookups = 0;
    unmocked = await mockBackend(page, {
      nearest_address: () => (++lookups === 1 ? rpcError(500, 'lookup down') : [{ full_address: '123 Maple St', city: 'Minneapolis', zip: '55401', meters: 6 }]),
    });
    await page.goto('/add');
    await page.getByRole('button', { name: 'A place I saw' }).click();
    const message = page.getByText('The address could not be looked up. Type it in below.');
    await expect(async () => {
      await clickMapCenter(page);
      await expect(message).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await clickMapCenter(page);
    await expect(page.getByLabel('Street address', { exact: true }), 'the next lookup works').toHaveValue('123 Maple St');
    await expect(message, 'and clears the message').toHaveCount(0);
  });

  test('"My house" puts using your location first and explains the claim', async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page);
    await page.goto('/add');
    await page.getByRole('button', { name: 'My house' }).click();
    await expect(page.getByText(/claim it from its page with a code photo/)).toBeVisible();
    const buttons = page.getByRole('button', { name: /Use my location|Post display/ });
    await expect(buttons.first()).toHaveText('Use my location');
  });

  test('signed-out visitors see a sign-in prompt instead of the form', async ({ page }) => {
    unmocked = await mockBackend(page);
    await page.goto('/add');
    await expect(page.getByText('Sign in to add a display.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post display' })).toHaveCount(0);
  });

  test('drive-by or walk-through, and free or ticketed, are one or the other, as in the filters', async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page);
    await page.goto('/add');
    await page.getByRole('button', { name: 'A place I saw' }).click();
    const tag = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(tag('Drive-by')).toHaveAttribute('aria-pressed', 'true');
    await expect(tag('Free')).toHaveAttribute('aria-pressed', 'true');
    await tag('Ticketed').click();
    await expect(tag('Ticketed')).toHaveAttribute('aria-pressed', 'true');
    await expect(tag('Free'), 'turning on Ticketed turns off Free').toHaveAttribute('aria-pressed', 'false');
    await tag('Walk-through').click();
    await expect(tag('Drive-by'), 'turning on Walk-through turns off Drive-by').toHaveAttribute('aria-pressed', 'false');
    await tag('Walk-through').click();
    await expect(tag('Walk-through'), 'a tag still turns off on its own').toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('admin gate', () => {
  test('signed-out visitors are asked to sign in as a moderator', async ({ page }) => {
    unmocked = await mockBackend(page);
    await page.goto('/admin');
    await expect(page.getByText('Sign in as a moderator.')).toBeVisible();
  });

  test('signed-in people who are not moderators are refused', async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page, { admin_queue: rpcError(400, 'moderators only') });
    await page.goto('/admin');
    await expect(page.getByText('moderators only')).toBeVisible();
    await expect(page.getByText(/^Queue/)).toHaveCount(0);
  });

  test('moderators see the queue and can approve a display', async ({ page }) => {
    await signIn(page);
    const approved: Record<string, unknown>[] = [];
    unmocked = await mockBackend(page, {
      admin_queue: [{ kind: 'display', id: PIN.id, display_id: PIN.id, created_at: '2026-12-08T02:00:00Z', title: PIN.title, detail: '123 Maple St', slug: PIN.slug, thumb: null, reporter: 'neighbor' }],
      admin_set_display: (args) => {
        approved.push(args);
        return null;
      },
    });
    await page.goto('/admin');
    await expect(page.getByText('Queue (1)')).toBeVisible();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect.poll(() => approved).toEqual([{ p_display: PIN.id, p_status: 'live' }]);
  });
});
