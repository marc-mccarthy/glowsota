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

  test('says so when displays cannot load', async ({ page }) => {
    unmocked = await mockBackend(page, { displays_in_bbox: rpcError(500, 'database down') });
    await page.goto('/');
    await expect(page.getByText('Could not load displays')).toBeVisible();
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
    await page.getByPlaceholder('you@example.com').fill('not-an-email');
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
      create_display: (args) => {
        created.push(args);
        return rpcError(400, 'duplicate:maple-street-lights');
      },
    });
    await page.goto('/add');
    await expect(page.getByRole('button', { name: 'Post display' }), 'the form waits for "My house" or "A place I saw"').toHaveCount(0);
    await page.getByRole('button', { name: 'A place I saw' }).click();
    const post = page.getByRole('button', { name: 'Post display' });
    const name = page.getByPlaceholder(/^Name, for example/);
    const address = page.getByPlaceholder('Street address');
    const city = page.getByPlaceholder('City');
    const placePin = () =>
      expect(async () => {
        await clickMapCenter(page);
        await expect(address).toHaveValue('123 Maple St', { timeout: 1_000 });
      }).toPass({ timeout: 20_000 });
    await expect(post).toBeDisabled();

    await name.fill('Maple Street Lights');
    await address.fill('123 maple');
    await city.fill('Minneapolis');
    await expect(post, 'the pin is required').toBeDisabled();
    await expect(page.getByText('Place the pin on the house.'), 'the form says what it still needs').toBeVisible();

    await placePin();
    await expect(page.getByPlaceholder('ZIP'), 'the nearest address fills the form').toHaveValue('55401');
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

    await post.click();
    await expect(page.getByText('This display is already on the map.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open it to add your photos' })).toHaveAttribute('href', '/d/maple-street-lights');
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ p_title: 'Maple Street Lights', p_address: '123 Maple St', p_city: 'Minneapolis', p_address_source: 'metrogis', p_hours: '5 to 10 pm' });
    expect(created[0], 'a post never claims to be the owner').not.toHaveProperty('p_is_owner');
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
    await expect(page.getByPlaceholder('Street address'), 'the next lookup works').toHaveValue('123 Maple St');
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
