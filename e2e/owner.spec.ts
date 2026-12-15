import { expect, type Page, test } from '@playwright/test';

import { DETAIL, mockBackend, MOCK_SUPABASE, PIN, rpcError, signIn, USER_ID } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const OPEN = '/d/maple-street-lights';
const OWNED = { ...DETAIL, owner: true, owner_listed: true, hours: '5 to 10 pm', lit_state: 'unknown' as const };

/** A small real JPEG, so the photo resize in the page works. */
const PHOTO = 'e2e/fixtures/lights.jpg';

/** The claims bucket: uploads and deletes, by path; any upload to the public photos bucket is recorded too. */
async function mockClaimFiles(page: Page) {
  const files = { uploaded: [] as string[], deleted: [] as string[], public: [] as string[] };
  await page.route(`${MOCK_SUPABASE}/storage/v1/object/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace('/storage/v1/object/', '');
    if (route.request().method() === 'DELETE' && path === 'claims') {
      files.deleted.push(...(route.request().postDataJSON() as { prefixes: string[] }).prefixes);
      return route.fulfill({ json: [] });
    }
    if (path.startsWith('claims/')) files.uploaded.push(path.replace('claims/', ''));
    else files.public.push(path);
    return route.fulfill({ json: { Key: path } });
  });
  return files;
}

const CLAIM_PATH = new RegExp(`^${USER_ID}/${DETAIL.id}/\\d+-[a-z0-9]+\\.jpg$`);

async function sendClaim(page: Page, note?: string) {
  await page.goto(OPEN);
  await page.getByRole('button', { name: 'Is this your home or place? Claim it' }).click();
  await expect(page.getByRole('heading', { name: 'Claim this listing' })).toBeVisible();
  await expect(page.getByText('A1B2C3', { exact: true })).toBeVisible();
  if (note) await page.getByLabel('Anything that helps us check (optional)').fill(note);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add the photo and send' }).click();
  await (await chooser).setFiles(PHOTO);
}

test.describe('claiming a listing', () => {
  test('a signed-in person claims with a private photo showing their code, and sees it waiting', async ({ page }) => {
    await signIn(page);
    let claim: string | null = null;
    const claims: Record<string, unknown>[] = [];
    unmocked = await mockBackend(page, {
      display_detail: () => ({ ...DETAIL, claim }),
      claim_code: (args) => (args.p_display === DETAIL.id ? 'A1B2C3' : null),
      request_claim: (args) => {
        claims.push(args);
        claim = 'pending';
        return 7;
      },
    });
    const files = await mockClaimFiles(page);
    await sendClaim(page, '  We put these up every year  ');

    await expect(page.getByText('Claim sent. We check claims within 24 hours.')).toBeVisible();
    expect(files.uploaded).toHaveLength(1);
    expect(files.uploaded[0]).toMatch(CLAIM_PATH);
    expect(files.public).toEqual([]);
    expect(claims).toEqual([{ p_display: DETAIL.id, p_photo_path: files.uploaded[0], p_note: 'We put these up every year' }]);
    expect(files.deleted).toEqual([]);
    await expect(page.getByRole('button', { name: 'Is this your home or place? Claim it' })).toHaveCount(0);
    await expect(page.getByText('Your claim is waiting for review. We check claims within 24 hours.'), 'one note, not two saying the same').toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Your claim is waiting for review. We check claims within 24 hours.'), 'the waiting note on a later visit').toBeVisible();
  });

  test('a visitor without an email account is sent to sign in first', async ({ page }) => {
    unmocked = await mockBackend(page, { display_detail: DETAIL });
    await page.goto(OPEN);
    await page.getByRole('button', { name: 'Is this your home or place? Claim it' }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('a refused claim says why in plain words and deletes the photo', async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page, {
      display_detail: DETAIL,
      claim_code: () => 'A1B2C3',
      request_claim: rpcError(400, 'claim limit reached: 3 per day'),
    });
    const files = await mockClaimFiles(page);
    await sendClaim(page);
    await expect(page.getByText('You can send 3 claims a day. Try again tomorrow.')).toBeVisible();
    expect(files.deleted).toEqual(files.uploaded);
    expect(files.deleted).toHaveLength(1);
  });

  test('a turned-down claim can be sent again', async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page, { display_detail: { ...DETAIL, claim: 'rejected' } });
    await page.goto(OPEN);
    await expect(page.getByText('Your last claim was not approved.', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Is this your home or place? Claim it' })).toBeVisible();
  });

  test('a listing that already has an owner offers no claim', async ({ page }) => {
    unmocked = await mockBackend(page, { display_detail: { ...DETAIL, owner_listed: true } });
    await page.goto(OPEN);
    await expect(page.getByText('123 Maple St, Minneapolis')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Is this your home or place? Claim it' })).toHaveCount(0);
    await expect(page.getByTestId('owner-panel')).toHaveCount(0);
  });

  test("someone else's own \"My house\" post offers no claim, as the database would refuse it", async ({ page }) => {
    await signIn(page);
    unmocked = await mockBackend(page, { display_detail: { ...DETAIL, claimable: false } });
    await page.goto(OPEN);
    await expect(page.getByText('123 Maple St, Minneapolis')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Is this your home or place? Claim it' })).toHaveCount(0);
  });
});

test.describe('the owner\'s controls', () => {
  test('the owner switches the lights off and on for tonight', async ({ page }) => {
    await signIn(page);
    let lit_state: 'unknown' | 'lit' | 'dark' = 'unknown';
    const calls: Record<string, unknown>[] = [];
    unmocked = await mockBackend(page, {
      display_detail: () => ({ ...OWNED, lit_state }),
      set_display_tonight: (args) => {
        calls.push(args);
        lit_state = args.p_on ? 'lit' : 'dark';
        return lit_state;
      },
    });
    await page.goto(OPEN);
    const panel = page.getByTestId('owner-panel');
    await expect(panel.getByRole('heading', { name: 'Your listing' })).toBeVisible();
    await expect(page.getByText('Are you there now?')).toHaveCount(0);

    await panel.getByRole('button', { name: 'Lights off tonight' }).click();
    await expect(page.getByText('Marked off tonight. Visitors see it as dark.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Lights off tonight' })).toHaveAttribute('aria-pressed', 'true');
    await panel.getByRole('button', { name: 'Lights on tonight' }).click();
    await expect(page.getByText('Marked on tonight. Visitors see it as lit.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Lights on tonight' })).toHaveAttribute('aria-pressed', 'true');
    expect(calls).toEqual([{ p_display: DETAIL.id, p_on: false }, { p_display: DETAIL.id, p_on: true }]);
  });

  test('the owner sets the hours', async ({ page }) => {
    await signIn(page);
    let hours = '5 to 10 pm';
    const calls: Record<string, unknown>[] = [];
    unmocked = await mockBackend(page, {
      display_detail: () => ({ ...OWNED, hours }),
      set_display_hours: (args) => {
        calls.push(args);
        hours = String(args.p_hours);
        return hours;
      },
    });
    await page.goto(OPEN);
    const input = page.getByTestId('owner-panel').getByRole('textbox', { name: 'Hours' });
    await expect(input).toHaveValue('5 to 10 pm');
    await input.fill('  4:30 to 11 pm, every night  ');
    await page.getByRole('button', { name: 'Save hours' }).click();
    await expect(page.getByText('Hours saved.')).toBeVisible();
    expect(calls).toEqual([{ p_display: DETAIL.id, p_hours: '4:30 to 11 pm, every night' }]);
    await expect(page.getByText('Hours  4:30 to 11 pm, every night')).toBeVisible();
  });

  test('the owner sets when the lights come on and go off, starting from the saved times', async ({ page }) => {
    await signIn(page);
    const calls: Record<string, unknown>[] = [];
    let times = { lights_on: '16:30', lights_off: null as string | null };
    unmocked = await mockBackend(page, {
      display_detail: () => ({ ...OWNED, ...times }),
      set_lights_times: (args) => {
        calls.push(args);
        times = { lights_on: String(args.p_on), lights_off: String(args.p_off) };
        return null;
      },
    }, undefined, { '/rest/v1/displays': () => ({ status: 200, json: { lights_on: '16:30:00', lights_off: null } }) });
    await page.goto(OPEN);
    const panel = page.getByTestId('owner-panel');
    await expect(panel.getByRole('button', { name: 'Lights on: 4:30 pm' })).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('button', { name: 'Lights off: Not sure' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Lights on  From 4:30 pm'), 'the display page shows the saved times').toBeVisible();
    await panel.getByRole('button', { name: 'Lights off: 11 pm' }).click();
    await panel.getByRole('button', { name: 'Save times' }).click();
    await expect(page.getByText('Times saved.')).toBeVisible();
    expect(calls).toEqual([{ p_display: DETAIL.id, p_on: '16:30', p_off: '23:00' }]);
    await expect(page.getByText('Lights on  4:30 pm to 11 pm')).toBeVisible();
  });

  test('the owner removes the listing after one confirmation', async ({ page }) => {
    await signIn(page);
    const removed: Record<string, unknown>[] = [];
    unmocked = await mockBackend(page, {
      // A hidden listing is no longer readable by its owner.
      display_detail: () => (removed.length ? null : OWNED),
      remove_my_listing: (args) => {
        removed.push(args);
        return null;
      },
    });
    await page.goto(OPEN);
    await page.getByRole('button', { name: 'Remove my listing' }).click();
    await page.getByRole('button', { name: 'Keep it' }).click();
    expect(removed).toEqual([]);
    await page.getByRole('button', { name: 'Remove my listing' }).click();
    await expect(page.getByText('This takes it off the map now.', { exact: false })).toBeVisible();
    // The panel's first status region stays on the page when the listing goes, so screen readers announce the message.
    const region = await page.getByRole('status').first().elementHandle();
    await page.getByRole('button', { name: 'Remove it' }).click();
    await expect(page.getByText('Done: your listing is off the map.', { exact: false })).toBeVisible();
    await expect(page.getByText('This display is not available.')).toBeVisible();
    expect(await region!.evaluate((e) => (e.isConnected ? e.textContent : 'gone'))).toContain('Done: your listing is off the map.');
    expect(removed).toEqual([{ p_display: DETAIL.id }]);
  });
});

test('moderators see the private claim photo with its code, decide, and the photo is deleted', async ({ page }) => {
  await signIn(page);
  const photo = `${USER_ID}/${PIN.id}/1702-ab12.jpg`;
  const decided: Record<string, unknown>[] = [];
  unmocked = await mockBackend(page, {
    admin_queue: [{ kind: 'claim', id: '7', display_id: PIN.id, created_at: '2026-12-08T02:00:00Z', title: PIN.title, detail: '123 Maple St, Minneapolis\nCode: A1B2C3\nWe put these up every year', slug: PIN.slug, thumb: photo, reporter: 'maple_fam' }],
    admin_set_claim: (args) => {
      decided.push(args);
      return [photo];
    },
  });
  const files = await mockClaimFiles(page);
  const signed: string[] = [];
  await page.route(`${MOCK_SUPABASE}/storage/v1/object/sign/**`, async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/storage/v1/object/sign/', '');
    if (route.request().method() === 'POST') {
      signed.push(path);
      return route.fulfill({ json: { signedURL: `/object/sign/${path}?token=t` } });
    }
    return route.fulfill({ path: PHOTO, contentType: 'image/jpeg' });
  });
  await page.goto('/admin');
  await expect(page.getByText(/^CLAIM · maple_fam/)).toBeVisible();
  await expect(page.getByText('Code: A1B2C3', { exact: false })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Claim photo: check it shows the code' })).toBeVisible();
  expect(signed).toEqual([`claims/${photo}`]);
  await page.getByRole('button', { name: 'Make them the owner' }).click();
  await expect.poll(() => decided).toEqual([{ p_claim: 7, p_approve: true }]);
  await expect.poll(() => files.deleted).toEqual([photo]);
});

test('moderators delete the photo of a claim turned down when its listing left the map', async ({ page }) => {
  await signIn(page);
  const photo = `${USER_ID}/${PIN.id}/1702-ab12.jpg`;
  const cleared: Record<string, unknown>[] = [];
  unmocked = await mockBackend(page, {
    admin_queue: () => (cleared.length ? [] : [{ kind: 'claim_photo', id: '8', display_id: PIN.id, created_at: '2026-12-08T02:00:00Z', title: PIN.title, detail: 'Claim turned down when the listing left the map. Delete its photo.', slug: PIN.slug, thumb: null, reporter: 'maple_fam' }]),
    admin_clear_claim_photo: (args) => {
      cleared.push(args);
      return [photo];
    },
  });
  const files = await mockClaimFiles(page);
  await page.goto('/admin');
  await expect(page.getByText(/^CLAIM PHOTO · maple_fam/)).toBeVisible();
  await page.getByRole('button', { name: 'Delete photo' }).click();
  await expect.poll(() => files.deleted).toEqual([photo]);
  expect(cleared).toEqual([{ p_claim: 8 }]);
  await expect(page.getByText('Nothing waiting.')).toBeVisible();
});

test("the owner's On and Off tonight message shows right under those buttons", async ({ page }) => {
  await signIn(page);
  let calls = 0;
  unmocked = await mockBackend(page, {
    display_detail: OWNED,
    set_display_tonight: () => (++calls === 1 ? rpcError(500, 'Could not switch right now') : 'dark'),
  });
  await page.goto(OPEN);
  const panel = page.getByTestId('owner-panel');
  const off = panel.getByRole('button', { name: 'Lights off tonight' });
  const under = async (message: typeof off) => {
    const b = (await off.boundingBox())!;
    const m = (await message.boundingBox())!;
    expect(m.y).toBeGreaterThan(b.y + b.height - 1);
    expect(m.y - (b.y + b.height)).toBeLessThan(24);
  };
  await off.click();
  const failed = panel.getByRole('alert').filter({ hasText: 'Could not switch right now' });
  await expect(failed).toBeVisible();
  await under(failed);
  await off.click();
  const done = panel.getByRole('status').filter({ hasText: 'Marked off tonight.' });
  await expect(done).toBeVisible();
  await under(done);
});

test("the owner's Save hours message shows right under Save hours", async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, { display_detail: OWNED, set_display_hours: rpcError(500, 'Could not save hours right now') });
  await page.goto(OPEN);
  const panel = page.getByTestId('owner-panel');
  const save = panel.getByRole('button', { name: 'Save hours' });
  await panel.getByRole('textbox', { name: 'Hours' }).fill('6 to 11 pm');
  await save.click();
  const failed = panel.getByRole('alert').filter({ hasText: 'Could not save hours right now' });
  await expect(failed).toBeVisible();
  const b = (await save.boundingBox())!;
  const m = (await failed.boundingBox())!;
  expect(m.y).toBeGreaterThan(b.y + b.height - 1);
  expect(m.y - (b.y + b.height)).toBeLessThan(24);
});
