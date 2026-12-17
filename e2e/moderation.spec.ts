import { expect, test } from '@playwright/test';

import { DETAIL, mockBackend, type PathMock, PIN, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const NEIGHBOR = '00000000-0000-4000-8000-0000000000b1';
const COMMENT = { id: 'c1', body: 'Buy cheap lights here', created_at: '2026-12-08T02:00:00Z', handle: 'jingle_jo', user_id: NEIGHBOR, reply_to: null, mine: false, by_owner: false };
const PHOTO = { id: 'p1', full: 'demo/a.webp', thumb: 'demo/a_t.webp', pending: false };
const photoFiles: Record<string, PathMock> = Object.fromEntries(
  [PHOTO.full, PHOTO.thumb].map((f): [string, PathMock] => [`/storage/v1/object/public/photos/${f}`, () => ({ status: 200 })]),
);
const QUEUED = { created_at: '2026-12-08T02:00:00Z', reporter: 'neighbor', target_type: null, target_id: null, ban_name: 'jingle_jo' };

test('a comment and a photo are reported from the display page', async ({ page }) => {
  await signIn(page);
  const reports: unknown[] = [];
  unmocked = await mockBackend(page, {
    display_detail: { ...DETAIL, photos: [PHOTO], comments: [COMMENT] },
    report: (args) => {
      reports.push(args);
      return false;
    },
  }, () => [], photoFiles);
  await page.goto('/d/maple-street-lights');
  const reportComment = page.getByRole('button', { name: 'Report the comment from jingle_jo' });
  await reportComment.click();
  await expect(reportComment).toHaveAttribute('aria-expanded', 'true');
  expect(reports).toEqual([]);
  await page.getByRole('button', { name: 'Spam', exact: true }).click();
  await expect(page.getByText('Thanks: we review reports within 24 hours.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Spam', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Open photo 1 of 1 full screen' }).click();
  const viewer = page.getByRole('dialog', { name: 'Photos of Maple Street Lights' });
  await viewer.getByRole('button', { name: 'Report photo 1' }).click();
  expect(reports).toHaveLength(1);
  await viewer.getByRole('button', { name: "Shows people, a car plate or a home's inside" }).click();
  await expect(viewer).toBeHidden();
  await expect(page.getByText('Thanks: we review reports within 24 hours.')).toBeVisible();
  expect(reports).toEqual([
    { p_target_type: 'comment', p_target_id: 'c1', p_reason: 'spam' },
    { p_target_type: 'photo', p_target_id: 'p1', p_reason: 'safety' },
  ]);
});

test('your own comment has no Report link', async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, comments: [{ ...COMMENT, mine: true }] } });
  await page.goto('/d/maple-street-lights');
  await expect(page.getByText('Buy cheap lights here')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Report the comment/ })).toHaveCount(0);
});

test('your held comment says it is waiting for review', async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, {
    display_detail: { ...DETAIL, comments: [{ ...COMMENT, mine: true, pending: true }, { ...COMMENT, id: 'c2', body: 'Shown to all', pending: false }] },
  });
  await page.goto('/d/maple-street-lights');
  await expect(page.getByText('Buy cheap lights here')).toBeVisible();
  await expect(page.getByText('Waiting for review')).toHaveCount(1);
});

test('moderators approve a held comment, remove a reported photo, ban with a second tap, and edit the words', async ({ page }, info) => {
  await signIn(page);
  const calls: string[] = [];
  let words = ['casino'];
  let queue: object[] = [
    { ...QUEUED, kind: 'comment', id: 'c1', display_id: PIN.id, title: PIN.title, detail: 'Buy cheap lights here', slug: PIN.slug, thumb: null },
    { ...QUEUED, kind: 'report', id: '41', display_id: PIN.id, title: 'offensive', detail: 'photo', slug: PIN.slug, thumb: PHOTO.thumb, target_type: 'photo', target_id: 'p1' },
    { ...QUEUED, kind: 'report', id: '42', display_id: null, title: 'spam', detail: 'user: jingle_jo', slug: null, thumb: null, target_type: 'user', target_id: NEIGHBOR },
  ];
  const drop = (id: string) => (queue = queue.filter((it) => (it as { id: string }).id !== id));
  unmocked = await mockBackend(page, {
    admin_queue: () => queue,
    admin_words: () => words,
    admin_set_word: (args) => {
      calls.push(`word ${args.p_term} ${args.p_blocked}`);
      words = args.p_blocked ? [...words, String(args.p_term)] : words.filter((w) => w !== args.p_term);
      return null;
    },
    admin_set_comment: (args) => {
      calls.push(`comment ${args.p_comment} ${args.p_state}`);
      drop('c1');
      return null;
    },
    admin_set_photo: (args) => {
      calls.push(`photo ${args.p_photo} ${args.p_state}`);
      drop('41');
      return [];
    },
    admin_resolve_report: (args) => {
      calls.push(`resolve ${args.p_report}`);
      drop(String(args.p_report));
      return null;
    },
    admin_ban: (args) => {
      calls.push(`ban ${args.p_kind} ${args.p_id}`);
      drop(String(args.p_id));
      return [];
    },
  }, () => [], photoFiles);
  await page.goto('/admin');
  await expect(page.getByText('Queue (3)')).toBeVisible();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-admin.png`, fullPage: true });

  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Queue (2)')).toBeVisible();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Queue (1)')).toBeVisible();

  // A report names who sent it; the ban button names who it would hit.
  await expect(page.getByText(/^REPORT · from neighbor/)).toBeVisible();
  await page.getByRole('button', { name: 'Ban jingle_jo' }).click();
  expect(calls).not.toContain('ban report 42');
  await page.getByRole('button', { name: 'Tap again to ban jingle_jo' }).click();
  await expect(page.getByText('Nothing waiting.')).toBeVisible();

  await page.getByRole('textbox', { name: 'New blocked word' }).fill('grinch deals');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('grinch deals', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove casino' }).click();
  await expect(page.getByText('casino', { exact: true })).toHaveCount(0);
  expect(calls).toEqual(['comment c1 approved', 'photo p1 rejected', 'ban report 42', 'word grinch deals true', 'word casino false']);
});

test('moderators open and remove a reported tour', async ({ page }) => {
  await signIn(page);
  const calls: string[] = [];
  let queue: object[] = [
    { ...QUEUED, kind: 'report', id: '43', display_id: null, title: 'offensive', detail: 'tour: Bad loop', slug: null, thumb: null, target_type: 'tour', target_id: 'tour-1' },
  ];
  unmocked = await mockBackend(page, {
    admin_queue: () => queue,
    admin_words: () => [],
    admin_remove_tour: (args) => {
      calls.push(`remove ${args.p_tour}`);
      queue = [];
      return null;
    },
  });
  await page.goto('/admin');
  await expect(page.getByText('tour: Bad loop')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open tour' })).toHaveAttribute('href', '/tour/tour-1');
  await expect(page.getByRole('button', { name: 'Ban jingle_jo' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove tour' }).click();
  await expect(page.getByText('Nothing waiting.')).toBeVisible();
  expect(calls).toEqual(['remove tour-1']);
});

test('removing a listing for good blocks its address only when the homeowner asked', async ({ page }) => {
  await signIn(page);
  const removed: unknown[] = [];
  const report = (id: string, reason: string) =>
    ({ ...QUEUED, kind: 'report', id, display_id: `d-${id}`, title: reason, detail: 'display', slug: PIN.slug, thumb: null, target_type: 'display', target_id: `d-${id}` });
  let queue: object[] = [report('51', 'my_home_remove'), report('52', 'spam')];
  unmocked = await mockBackend(page, {
    admin_queue: () => queue,
    admin_words: () => [],
    admin_set_display: (args) => {
      removed.push(args);
      queue = queue.slice(1);
      return [];
    },
  });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Remove for good' }).first().click();
  await expect(page.getByRole('button', { name: 'Remove for good' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Remove for good' }).click();
  await expect(page.getByText('Nothing waiting.')).toBeVisible();
  expect(removed).toEqual([
    { p_display: 'd-51', p_status: 'removed', p_optout: true },
    { p_display: 'd-52', p_status: 'removed', p_optout: false },
  ]);
});

test("a homeowner's removal request offers no ban on the person who posted the home", async ({ page }) => {
  await signIn(page);
  const report = (id: string, reason: string) =>
    ({ ...QUEUED, kind: 'report', id, display_id: `d-${id}`, title: reason, detail: 'display', slug: PIN.slug, thumb: null, target_type: 'display', target_id: `d-${id}` });
  unmocked = await mockBackend(page, { admin_queue: () => [report('61', 'my_home_remove'), report('62', 'spam')], admin_words: () => [] });
  await page.goto('/admin');
  await expect(page.getByRole('button', { name: 'Remove for good' })).toHaveCount(2);
  await expect(page.getByRole('button', { name: /^Ban / })).toHaveCount(1);
});

test('report cards say the reason and what was reported in words, link the person and name the photo', async ({ page }) => {
  await signIn(page);
  const report = (id: string, reason: string, target_type: string, detail: string, more: object = {}) =>
    ({ ...QUEUED, kind: 'report', id, display_id: null, title: reason, detail, slug: null, thumb: null, target_type, target_id: `t-${id}`, ...more });
  unmocked = await mockBackend(page, {
    admin_queue: () => [
      report('71', 'wrong_address', 'display', 'display: Maple Street Lights', { display_id: PIN.id, slug: PIN.slug }),
      report('72', 'safety', 'photo', 'photo: Maple Street Lights', { display_id: PIN.id, slug: PIN.slug, thumb: PHOTO.thumb }),
      report('73', 'my_home_remove', 'display', 'display: Maple Street Lights\nWe moved', { display_id: PIN.id, slug: PIN.slug }),
      report('74', 'spam', 'user', 'user: jingle_jo'),
    ],
    admin_words: () => [],
  });
  // A real picture, as the browser names an image only once it has loaded.
  await page.route(`**/storage/v1/object/public/photos/${PHOTO.thumb}`, (route) => route.fulfill({ path: 'e2e/fixtures/lights.jpg', contentType: 'image/jpeg' }));
  await page.goto('/admin');
  await expect(page.getByText('Wrong address', { exact: true })).toBeVisible();
  await expect(page.getByText('Listing: Maple Street Lights').first()).toBeVisible();
  await expect(page.getByText('Photo on Maple Street Lights')).toBeVisible();
  await expect(page.getByText('Homeowner asks to remove their home')).toBeVisible();
  await expect(page.getByText('We moved')).toBeVisible();
  await expect(page.getByText(/wrong_address|my_home_remove/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open the profile of jingle_jo' })).toHaveAttribute('href', '/u/jingle_jo');
  await expect(page.getByRole('img', { name: 'The reported photo of Maple Street Lights' })).toBeVisible();
});
