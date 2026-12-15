import { expect, test } from '@playwright/test';

import { DETAIL, mockBackend, PIN, signIn, USER_ID } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const NEIGHBOR = '00000000-0000-4000-8000-0000000000b1';
const COMMENT = { id: 'c1', body: 'Best block in town', created_at: '2026-12-08T02:00:00Z', handle: 'jingle_jo', user_id: NEIGHBOR, reply_to: null, mine: false, by_owner: false };
// The owner's comments come without a name or id (`display_detail`).
const REPLY = { id: 'c2', body: 'Thank you, come back Friday!', created_at: '2026-12-08T03:00:00Z', handle: null, user_id: null, reply_to: 'c1', mine: false, by_owner: true };
const PROFILE = {
  id: NEIGHBOR, handle: 'jingle_jo', joined: '2025-11-20T00:00:00Z', mine: false, blocked: false, following: false,
  displays: [{ slug: PIN.slug, title: PIN.title, city: 'Minneapolis', like_count: 12, status: 'live', thumb: null }],
  tours: [{ id: '20000000-0000-4000-8000-000000000001', name: 'Lake loop', stops: 6, star_count: 3 }],
};
const MY_HANDLE = 'user_0123456789ab';
const ME = { ...PROFILE, id: USER_ID, handle: MY_HANDLE, mine: true, displays: [{ ...PROFILE.displays[0], status: 'pending' }], tours: [] };
const SOCIAL = {
  saved: [{ slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Edina', thumb: null, lit_state: 'lit' }],
  following: [{ slug: PIN.slug, title: PIN.title, city: 'Minneapolis', thumb: null, lit_state: 'unknown' }],
  people: [{ id: NEIGHBOR, handle: 'jingle_jo' }],
  blocked: [{ id: '00000000-0000-4000-8000-0000000000b2', handle: 'grinch_99' }],
};

test('a signed-in person follows a display and can stop', async ({ page }) => {
  await signIn(page);
  let following = false;
  const writes: unknown[] = [];
  unmocked = await mockBackend(page, { display_detail: () => ({ ...DETAIL, following }) }, () => [], {
    '/rest/v1/display_follows': (method, body) => {
      writes.push(method === 'POST' ? body : method);
      following = method === 'POST';
      return { status: method === 'POST' ? 201 : 204 };
    },
  });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Follow this display' }).click();
  const on = page.getByRole('button', { name: 'Following this display. Tap to stop.' });
  await expect(on).toHaveAttribute('aria-pressed', 'true');
  await on.click();
  await expect(page.getByRole('button', { name: 'Follow this display' })).toHaveAttribute('aria-pressed', 'false');
  expect(writes).toEqual([{ display_id: DETAIL.id, user_id: USER_ID }, 'DELETE']);
});

test('following asks a signed-out visitor to sign in', async ({ page }) => {
  unmocked = await mockBackend(page, { display_detail: DETAIL });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Follow this display' }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fd%2Fmaple-street-lights$/);
});

test('"Posted by" opens the poster\'s profile with their lights and tours', async ({ page }) => {
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, poster: 'jingle_jo' }, profile_detail: PROFILE });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('link', { name: 'Posted by jingle_jo' }).click();
  await expect(page).toHaveURL(/\/u\/jingle_jo$/);
  await expect(page.getByTestId('profile-page').getByRole('heading', { name: 'jingle_jo' })).toBeVisible();
  await expect(page.getByText('On Lit & Found since November 2025')).toBeVisible();
  await expect(page.getByRole('link', { name: /Maple Street Lights.*Minneapolis · ★ 12/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Lake loop · 6 stops · ★ 3/ })).toBeVisible();
});

test('a neighbor is followed and blocked from their profile, and unblocked', async ({ page }) => {
  await signIn(page);
  let profile = { ...PROFILE };
  const writes: string[] = [];
  unmocked = await mockBackend(page, { profile_detail: () => profile }, () => [], {
    '/rest/v1/user_follows': (method) => {
      writes.push(`follow ${method}`);
      profile = { ...profile, following: method === 'POST' };
      return { status: 201 };
    },
    '/rest/v1/user_blocks': (method) => {
      writes.push(`block ${method}`);
      profile = { ...profile, blocked: method === 'POST', displays: method === 'POST' ? [] : PROFILE.displays };
      return { status: method === 'POST' ? 201 : 204 };
    },
  });
  await page.goto('/u/jingle_jo');
  await page.getByRole('button', { name: 'Follow jingle_jo' }).click();
  await expect(page.getByRole('button', { name: 'Following jingle_jo. Tap to stop.' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Block jingle_jo' }).click();
  await expect(page.getByText('Blocked jingle_jo. You will no longer see their displays, photos, comments or tours.')).toBeVisible();
  await expect(page.getByText('You blocked jingle_jo. Their displays, photos, comments and tours are hidden from you.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Maple Street Lights/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Unblock' }).click();
  await expect(page.getByRole('link', { name: /Maple Street Lights/ })).toBeVisible();
  expect(writes).toEqual(['follow POST', 'block POST', 'block DELETE']);
});

test('an unknown name says so', async ({ page }) => {
  unmocked = await mockBackend(page, { profile_detail: null });
  await page.goto('/u/nobody_here');
  await expect(page.getByText('No one has this name. They may have changed it.')).toBeVisible();
});

test('the owner replies under a comment, and deletes one with a second tap', async ({ page }) => {
  await signIn(page);
  let comments: object[] = [COMMENT];
  const posted: unknown[] = [];
  unmocked = await mockBackend(page, { display_detail: () => ({ ...DETAIL, owner: true, mine: true, comments }) }, () => [], {
    '/rest/v1/comments': (method, body) => {
      if (method === 'POST') {
        posted.push(body);
        comments = [REPLY, COMMENT];
        return { status: 201 };
      }
      posted.push(method);
      comments = [];
      return { status: 204 };
    },
  });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Reply to jingle_jo' }).click();
  await page.getByRole('textbox', { name: 'Your reply' }).fill('  Thank you, come back Friday! ');
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(page.getByText('Thank you, come back Friday!')).toBeVisible();
  // The owner is never named, so their name cannot lead to their home.
  await expect(page.getByText('The owner', { exact: true })).toBeVisible();
  // The owner's own reply gets no Reply link; the neighbor's comment keeps one.
  await expect(page.getByRole('button', { name: /^Reply to/ })).toHaveCount(1);
  expect(posted).toEqual([{ display_id: DETAIL.id, user_id: USER_ID, body: 'Thank you, come back Friday!', reply_to: 'c1' }]);

  await page.getByRole('button', { name: 'Delete the comment from jingle_jo' }).click();
  expect(posted).toHaveLength(1);
  await page.getByRole('button', { name: 'Tap again to delete' }).click();
  await expect(page.getByText('Best block in town')).toHaveCount(0);
  // The card's status region already read it out; under Post it must not be read a second time.
  await expect(page.getByText('Comment deleted.')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Comment deleted.' })).toHaveCount(0);
  expect(posted).toEqual([expect.anything(), 'DELETE']);
});

test('a neighbor sees no Reply or Delete on other people\'s comments', async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, comments: [REPLY, COMMENT] } });
  await page.goto('/d/maple-street-lights');
  await expect(page.getByText('Best block in town')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Reply to/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Block jingle_jo' })).toBeVisible();
});

test('a "My house" poster who has not claimed it can delete their own unnamed comment', async ({ page }) => {
  await signIn(page);
  const own = { ...REPLY, id: 'c3', body: 'Welcome, all!', reply_to: null, mine: true };
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, owner: false, mine: true, comments: [own, COMMENT] } });
  await page.goto('/d/maple-street-lights');
  await expect(page.getByText('Welcome, all!')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Delete the comment from the owner' })).toBeVisible();
});

test('Profile on the map opens your own profile: choose a name, see your lists, unblock', async ({ page }) => {
  await signIn(page);
  let handle = MY_HANDLE;
  let blocked = SOCIAL.blocked;
  const writes: unknown[] = [];
  unmocked = await mockBackend(page, {
    displays_in_bbox: [],
    profile_detail: (args) => (args.p_handle === handle ? { ...ME, handle } : null),
    my_social: () => ({ ...SOCIAL, blocked }),
  }, () => [], {
    '/rest/v1/profiles': (method, body) => {
      if (method === 'GET') return { status: 200, json: { handle } };
      if ((body as { handle: string }).handle === 'taken_name') return { status: 409, json: { code: '23505', message: 'duplicate key' } };
      writes.push(body);
      handle = (body as { handle: string }).handle;
      return { status: 204 };
    },
    '/rest/v1/user_blocks': (method) => {
      writes.push(method);
      blocked = [];
      return { status: 204 };
    },
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'Profile' }).click();
  await expect(page).toHaveURL(new RegExp(`/u/${MY_HANDLE}$`));
  await expect(page.getByTestId('profile-page').getByRole('heading', { name: 'A neighbor' })).toBeVisible();
  await expect(page.getByText('Choose the name neighbors see on your comments and tours.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Maple Street Lights.*Waiting for review/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Oak Avenue Glow.*Edina · Lit tonight/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'jingle_jo' })).toBeVisible();
  await expect(page.getByText('No home saved. On the map, choose From: Home to save it.')).toBeVisible();

  const name = page.getByRole('textbox', { name: 'Your name' });
  await name.fill('snow family');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Use 3 to 24 letters, numbers or _ (no spaces).')).toBeVisible();
  await name.fill('taken_name');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('That name is taken. Try another.')).toBeVisible();
  await name.fill(' Snow_Family ');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page).toHaveURL(/\/u\/snow_family$/);
  await expect(page.getByTestId('profile-page').getByRole('heading', { name: 'snow_family' })).toBeVisible();

  await page.getByRole('button', { name: 'Unblock grinch_99' }).click();
  await expect(page.getByText('You have not blocked anyone.')).toBeVisible();
  expect(writes).toEqual([{ handle: 'snow_family' }, 'DELETE']);
});

test('Profile asks a signed-out visitor to sign in first', async ({ page }) => {
  unmocked = await mockBackend(page, { displays_in_bbox: [] });
  await page.goto('/me');
  await expect(page).toHaveURL(/\/login\?next=%2Fme$/);
});

test('a person someone blocked is told plainly that they cannot comment there', async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, { display_detail: DETAIL }, () => [], {
    '/rest/v1/comments': () => ({ status: 403, json: { code: '42501', message: 'new row violates row-level security policy for table "comments"' } }),
  });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('textbox', { name: 'Your comment' }).fill('Hello');
  await page.getByRole('button', { name: 'Post' }).click();
  await expect(page.getByText('You cannot comment on this listing.')).toBeVisible();
});

test('a profile can be reported to the moderators', async ({ page }) => {
  await signIn(page);
  const reports: unknown[] = [];
  unmocked = await mockBackend(page, {
    profile_detail: PROFILE,
    report: (args) => {
      reports.push(args);
      return false;
    },
  });
  await page.goto('/u/jingle_jo');
  await page.getByRole('button', { name: 'Report jingle_jo' }).click();
  await page.getByRole('button', { name: 'Spam' }).click();
  await expect(page.getByText('Thanks: we review reports within 24 hours.')).toBeVisible();
  expect(reports).toEqual([{ p_target_type: 'user', p_target_id: NEIGHBOR, p_reason: 'spam' }]);
});

test("a comment action's message shows in that comment's card, and Post's under the Post row", async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, comments: [COMMENT] } }, () => [], {
    '/rest/v1/user_blocks': () => ({ status: 201 }),
    '/rest/v1/comments': () => ({ status: 500, json: { message: 'Could not post right now' } }),
  });
  await page.goto('/d/maple-street-lights');
  const card = page.locator('div').filter({ has: page.getByText('Best block in town', { exact: true }) }).filter({ has: page.getByRole('button', { name: 'Block jingle_jo' }) }).last();
  const block = card.getByRole('button', { name: 'Block jingle_jo' });
  await block.click();
  const blocked = card.getByRole('status').filter({ hasText: 'Blocked jingle_jo.' });
  await expect(blocked).toBeVisible();
  const under = async (button: typeof block, message: typeof block) => {
    const b = (await button.boundingBox())!;
    const m = (await message.boundingBox())!;
    expect(m.y).toBeGreaterThan(b.y + b.height - 1);
    expect(m.y - (b.y + b.height)).toBeLessThan(24);
  };
  await under(block, blocked);

  await page.getByRole('textbox', { name: 'Your comment' }).fill('So bright!');
  const post = page.getByRole('button', { name: 'Post', exact: true });
  await post.click();
  const failed = page.getByRole('alert').filter({ hasText: 'Could not post right now' });
  await expect(failed).toBeVisible();
  await under(post, failed);
  await expect(page.getByRole('status').filter({ hasText: 'Blocked jingle_jo.' })).toHaveCount(0);
});

test("a reply's message shows under the reply box", async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, owner: true, mine: true, comments: [COMMENT] } }, () => [], {
    '/rest/v1/comments': () => ({ status: 500, json: { message: 'Could not reply right now' } }),
  });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Reply to jingle_jo' }).click();
  await page.getByRole('textbox', { name: 'Your reply' }).fill('Thanks!');
  const send = page.getByRole('button', { name: 'Reply', exact: true });
  await send.click();
  const failed = page.getByRole('alert').filter({ hasText: 'Could not reply right now' });
  await expect(failed).toBeVisible();
  const b = (await send.boundingBox())!;
  const m = (await failed.boundingBox())!;
  expect(m.y).toBeGreaterThan(b.y + b.height - 1);
  expect(m.y - (b.y + b.height)).toBeLessThan(24);
});

test('removing your home on your profile says so and keeps focus on the Home section', async ({ page }) => {
  await signIn(page);
  let home: { lng: number; lat: number } | null = { lng: -93.25, lat: 44.95 };
  unmocked = await mockBackend(page, {
    profile_detail: ME,
    my_social: SOCIAL,
    my_home: () => (home ? [home] : []),
    clear_home: () => {
      home = null;
      return null;
    },
  });
  await page.goto(`/u/${MY_HANDLE}`);
  await expect(page.getByText('Your home is saved. Only you can see it.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove my home' }).press('Enter');
  await expect(page.getByText('No home saved. On the map, choose From: Home to save it.')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Removed your home.' })).toBeAttached();
  await expect(page.getByTestId('my-home')).toBeFocused();
});

test('a comment typed while signed out is still in the box after signing in', async ({ page }) => {
  const posted: unknown[] = [];
  unmocked = await mockBackend(page, { display_detail: DETAIL }, () => [], {
    '/rest/v1/comments': (method, body) => {
      posted.push(body);
      return { status: 201 };
    },
  });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('textbox', { name: 'Your comment' }).fill('Our kids loved the music!');
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await signIn(page);
  await page.goto('/d/maple-street-lights');
  await expect(page.getByRole('textbox', { name: 'Your comment' })).toHaveValue('Our kids loved the music!');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Your comment' }), 'the kept text is used once').toHaveValue('');
});

test('your profile lists catch up after a follow changes on a display opened from them', async ({ page }) => {
  await signIn(page);
  let following = true;
  unmocked = await mockBackend(page, {
    profile_detail: ME,
    my_social: () => ({ ...SOCIAL, following: following ? SOCIAL.following : [] }),
    display_detail: () => ({ ...DETAIL, following }),
  }, () => [], {
    '/rest/v1/display_follows': (method) => {
      following = method === 'POST';
      return { status: method === 'POST' ? 201 : 204 };
    },
  });
  await page.goto(`/u/${MY_HANDLE}`);
  // The last of two: your own displays list it first, then Displays you follow.
  const listed = page.getByRole('link', { name: /^Maple Street Lights.*Minneapolis/ }).last();
  await expect(listed).toBeVisible();
  await listed.click();
  await page.getByRole('button', { name: 'Following this display. Tap to stop.' }).click();
  await expect(page.getByRole('button', { name: 'Follow this display' })).toHaveAttribute('aria-pressed', 'false');
  await page.goBack();
  await expect(page.getByText('Follow a display to keep up with it here.')).toBeVisible();
});
