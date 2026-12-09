import { expect, type Page, test } from '@playwright/test';

import { ANON_ID, DETAIL, fakeSession, mockBackend, signIn, type PathMock } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

/** A display whose star count follows the likes the page writes. */
function starBackend(signup: PathMock) {
  const stars = new Set<string>();
  const writes: string[] = [];
  const rpcs = { display_detail: () => ({ ...DETAIL, like_count: DETAIL.like_count + stars.size, liked: stars.size > 0 }) };
  const paths: Record<string, PathMock> = {
    '/auth/v1/signup': signup,
    '/rest/v1/likes': (method, body) => {
      writes.push(method);
      if (method === 'POST') stars.add(String(body?.user_id));
      if (method === 'DELETE') stars.clear();
      return { status: method === 'POST' ? 201 : 204 };
    },
  };
  return { writes, stars, mock: (page: Page) => mockBackend(page, rpcs, () => [], paths) };
}

test('a signed-out visitor stars with one tap and no email, and can take it back', async ({ page }) => {
  const signups: unknown[] = [];
  const b = starBackend((method, body) => {
    signups.push(body);
    return { status: 200, json: fakeSession(true) };
  });
  unmocked = await b.mock(page);
  await page.goto('/d/maple-street-lights');

  await page.getByRole('button', { name: 'Star, 4 stars' }).click();
  const starred = page.getByRole('button', { name: 'Star, 5 stars' });
  await expect(starred).toHaveText('★ 5');
  await expect(starred).toHaveAttribute('aria-pressed', 'true');
  expect(signups).toHaveLength(1);
  expect([...b.stars]).toEqual([ANON_ID]);
  await expect(page).toHaveURL(/\/d\/maple-street-lights$/);

  await starred.click();
  await expect(page.getByRole('button', { name: 'Star, 4 stars' })).toHaveAttribute('aria-pressed', 'false');
  expect(b.writes).toEqual(['POST', 'DELETE']);
  expect(signups).toHaveLength(1);
});

test('when anonymous sign-in is off, a star asks for email and returns to the display', async ({ page }) => {
  const b = starBackend(() => ({ status: 422, json: { code: 422, error_code: 'anonymous_provider_disabled', msg: 'Anonymous sign-ins are disabled' } }));
  unmocked = await b.mock(page);
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Star, 4 stars' }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fd%2Fmaple-street-lights$/);
  expect(b.writes).toEqual([]);
});

test('a failed anonymous sign-in says so and stays on the display', async ({ page }) => {
  const b = starBackend(() => ({ status: 400, json: { code: 400, error_code: 'captcha_failed', msg: 'captcha protection: request disallowed' } }));
  unmocked = await b.mock(page);
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Star, 4 stars' }).click();
  await expect(page.getByText('The robot check did not go through. Please try again.')).toBeVisible();
  await expect(page).toHaveURL(/\/d\/maple-street-lights$/);
  expect(b.writes).toEqual([]);
});

test('an anonymous visitor must use email to comment, report or add lights', async ({ page }) => {
  await signIn(page, true);
  unmocked = await mockBackend(page, { display_detail: DETAIL, displays_in_bbox: [] });
  await page.goto('/d/maple-street-lights');
  await page.getByPlaceholder('Say something nice').fill('So bright!');
  await page.getByRole('button', { name: 'Post' }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fd%2Fmaple-street-lights$/);
  await expect(page.getByText('Sign in to post')).toBeVisible();
  await expect(page.getByPlaceholder('you@example.com')).toBeVisible();

  await page.goto('/');
  await page.getByText('+ Add lights').click();
  await expect(page).toHaveURL(/\/login\?next=%2Fadd$/);
});

test('a guest who stars and then signs in keeps the same account, so the star stays theirs', async ({ page }) => {
  await signIn(page, true);
  const linked: unknown[] = [];
  unmocked = await mockBackend(page, { display_detail: DETAIL }, () => [], {
    '/auth/v1/user': (method, body) => {
      linked.push({ method, body });
      return { status: 200, json: fakeSession(true).user };
    },
  });
  await page.goto('/login?next=%2Fd%2Fmaple-street-lights');
  await page.getByPlaceholder('you@example.com').fill('family@example.com');
  await page.getByRole('button', { name: 'Email me a link' }).click();
  await expect(page.getByText('Check family@example.com for your sign-in link')).toBeVisible();
  expect(linked).toHaveLength(1);
  expect(linked[0]).toMatchObject({ method: 'PUT', body: { email: 'family@example.com' } });
});
