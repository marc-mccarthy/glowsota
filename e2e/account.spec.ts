import { expect, type Page, test } from '@playwright/test';

import { mockBackend, type PathMock, rpcError, signIn, USER_ID } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const HANDLE = 'snow_family';
const ME = { id: USER_ID, handle: HANDLE, joined: '2025-11-20T00:00:00Z', mine: true, blocked: false, following: false, displays: [], tours: [] };
const SOCIAL = { saved: [], following: [], people: [], blocked: [] };
const FILES = [
  { bucket: 'photos', path: 'd1/k/a.jpg' }, { bucket: 'photos', path: 'd1/k/a_t.jpg' },
  { bucket: 'claims', path: `${USER_ID}/d2/c.jpg` },
];
/** What the Storage API lists in the person's own folders: the claim photo above and one stray file. */
const FOLDERS: Record<string, object[]> = {
  [`claims ${USER_ID}`]: [{ name: 'd2', id: null }],
  [`claims ${USER_ID}/d2`]: [{ name: 'c.jpg', id: 'f1' }, { name: 'stray.jpg', id: 'f2' }],
  [`photos ${USER_ID}`]: [],
};

/** The Storage API's list and remove calls for one bucket, written down in `steps`. */
function storage(steps: string[], bucket: string): Record<string, PathMock> {
  return {
    [`/storage/v1/object/list/${bucket}`]: (_method, body) => ({ status: 200, json: FOLDERS[`${bucket} ${(body as { prefix: string }).prefix}`] ?? [] }),
    [`/storage/v1/object/${bucket}`]: (method, body) => {
      const { prefixes } = body as { prefixes: string[] };
      steps.push(`${method} ${bucket} ${prefixes.join(',')}`);
      return { status: 200, json: prefixes.map((name) => ({ name })) };
    },
  };
}

async function openProfile(page: Page, steps: string[], { deleteFails = false, checkFails = false } = {}) {
  await signIn(page);
  unmocked = await mockBackend(page, {
    displays_in_bbox: [],
    profile_detail: ME,
    my_social: SOCIAL,
    my_account_files: () => {
      steps.push('list');
      return FILES;
    },
    delete_my_account: (args) => {
      if (args.p_check) {
        steps.push('check');
        return checkFails ? rpcError(500, 'canceling statement due to statement timeout') : rpcError(400, 'account check passed');
      }
      steps.push('delete');
      return deleteFails ? rpcError(500, 'connection lost') : null;
    },
  }, () => [], {
    ...storage(steps, 'photos'),
    ...storage(steps, 'claims'),
    '/auth/v1/logout': () => {
      steps.push('logout');
      return { status: 204 };
    },
  });
  await page.goto(`/u/${HANDLE}`);
}

test('deleting your account checks it, removes your files, then the account, and signs you out', async ({ page }) => {
  const steps: string[] = [];
  await openProfile(page, steps);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/storage/v1/object/photos', async (route) => {
    await held;
    await route.fallback();
  });
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByRole('heading', { name: 'Delete your account?' })).toBeVisible();
  await expect(page.getByText('Other people’s comments on your displays go too.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete everything' })).toHaveCSS('background-color', 'rgb(255, 107, 107)');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Delete your account?' })).toHaveCount(0);
  expect(steps).toEqual([]);

  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  // Busy, not disabled, so focus stays on it; a second press sends nothing (the steps below hold one of each).
  const deleting = page.getByRole('button', { name: 'Deleting…' });
  await expect(deleting).toHaveAttribute('aria-busy', 'true');
  await deleting.click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  release();
  await expect(page).toHaveURL(/\/(\?.*)?$/);
  expect(steps).toEqual([
    'check', 'list', 'DELETE photos d1/k/a.jpg,d1/k/a_t.jpg', `DELETE claims ${USER_ID}/d2/c.jpg,${USER_ID}/d2/stray.jpg`, 'delete', 'logout',
  ]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('auth-token')))).toEqual([]);
});

test('a failed deletion says so and keeps you signed in', async ({ page }) => {
  const steps: string[] = [];
  await openProfile(page, steps, { deleteFails: true });
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByRole('alert')).toHaveText('Could not delete your account. Check your connection and try again.');
  await expect(page).toHaveURL(new RegExp(`/u/${HANDLE}$`));
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('a deletion that would fail removes no file', async ({ page }) => {
  const steps: string[] = [];
  await openProfile(page, steps, { checkFails: true });
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByRole('alert')).toHaveText('Could not delete your account. Check your connection and try again.');
  expect(steps).toEqual(['check']);
});

test('moderators delete the files a deleted account left on its displays', async ({ page }) => {
  await signIn(page);
  const steps: string[] = [];
  let left = 2;
  unmocked = await mockBackend(page, {
    admin_queue: () => (left ? [{
      kind: 'trash', id: 'photos', display_id: null, created_at: '2026-12-08T02:00:00Z', title: 'Files left by deleted accounts',
      detail: `${left} files in photos. Delete them (100 at a time).`, slug: null, thumb: null, reporter: 'a deleted account',
    }] : []),
    admin_take_trash: (args) => {
      steps.push(`take ${args.p_bucket}`);
      left = 0;
      return ['d9/j/b.jpg', 'd9/j/b_t.jpg'];
    },
  }, () => [], storage(steps, 'photos'));
  await page.goto('/admin');
  await expect(page.getByText('2 files in photos. Delete them (100 at a time).')).toBeVisible();
  await page.getByRole('button', { name: 'Delete files' }).click();
  await expect(page.getByText('Nothing waiting.')).toBeVisible();
  expect(steps).toEqual(['take photos', 'DELETE photos d9/j/b.jpg,d9/j/b_t.jpg']);
});

test('the website shows no phone alerts, and Sign out still signs you out', async ({ page }) => {
  const steps: string[] = [];
  await openProfile(page, steps);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByText('Alerts on this phone')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/(\?.*)?$/);
  expect(steps).toEqual(['logout']);
});
