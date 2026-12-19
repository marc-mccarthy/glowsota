import type { SupabaseClient } from '@supabase/supabase-js';

import type { DisplayComment } from './types';
import {
  COMMENT_REPORTS, PERSON_REPORTS, PHOTO_REPORTS, TOUR_REPORTS, addComment, commentAuthor, deleteComment, handleError, handleProblem,
  isMadeUpHandle, normalizeHandle, profileHref, reportItem, setBlocked, shownName, threadComments, toggleFollowDisplay, toggleFollowPerson,
} from './social';

const comment = (id: string, created_at: string, reply_to: string | null = null): DisplayComment => ({
  id, body: id, created_at, handle: 'h', user_id: 'u', reply_to, mine: false, by_owner: reply_to !== null,
});

describe('handles', () => {
  it('knows a made-up handle', () => {
    expect(isMadeUpHandle('user_0123456789ab')).toBe(true);
    expect(isMadeUpHandle('user_fan')).toBe(false);
    expect(isMadeUpHandle('snowfamily')).toBe(false);
    expect(isMadeUpHandle('my_user_0123456789ab')).toBe(false);
    expect(isMadeUpHandle('user_0123456789abc')).toBe(false);
  });

  it('names a person by handle, or "A neighbor" while it is made up', () => {
    expect(shownName('snowfamily')).toBe('snowfamily');
    expect(shownName('user_0123456789ab')).toBe('A neighbor');
  });

  it('never names the listing\'s owner on a comment', () => {
    expect(commentAuthor({ handle: 'maple_family', by_owner: true })).toBe('the owner');
    expect(commentAuthor({ handle: 'snowfan', by_owner: false })).toBe('snowfan');
    expect(commentAuthor({ handle: 'user_0123456789ab', by_owner: false })).toBe('A neighbor');
  });

  it('links to the profile page', () => {
    expect(profileHref('snow_fam')).toBe('/u/snow_fam');
  });

  it('accepts what the database accepts, after trimming and lower case', () => {
    expect(normalizeHandle('  Snow_Fam ')).toBe('snow_fam');
    expect(handleProblem(' Snow_Fam ')).toBeNull();
    expect(handleProblem('ab')).toMatch(/3 to 24/);
    expect(handleProblem('a'.repeat(25))).toMatch(/3 to 24/);
    expect(handleProblem('snow fam')).toMatch(/no spaces/);
    expect(handleProblem('snow-fam')).toMatch(/letters, numbers or _/);
    expect(handleProblem('user_fan')).toBe('Choose a name that does not start with user_.');
    expect(handleProblem('my_user_fan')).toBeNull();
  });

  it('explains database errors in plain words', () => {
    expect(handleError({ code: '23505', message: 'duplicate key' })).toBe('That name is taken. Try another.');
    expect(handleError({ code: '23514', message: 'check' })).toMatch(/3 to 24/);
    expect(handleError({ code: '23514', message: 'That name is reserved' })).toBe('That name is reserved. Choose another.');
    expect(handleError({ code: '23514', message: 'That name is not allowed' })).toBe('That name is not allowed. Choose another.');
    expect(handleError({ message: 'fetch failed' })).toMatch(/connection/);
  });
});

describe('threadComments', () => {
  it('puts the owner\'s replies under their comment, oldest first, keeping comments newest first', () => {
    const list = [
      comment('r2', '2026-12-09T05:00:00Z', 'a'),
      comment('b', '2026-12-09T04:00:00Z'),
      comment('r1', '2026-12-09T03:00:00Z', 'a'),
      comment('a', '2026-12-09T02:00:00Z'),
    ];
    const t = threadComments(list);
    expect(t.map((c) => c.id)).toEqual(['b', 'a']);
    expect(t[1].replies.map((c) => c.id)).toEqual(['r1', 'r2']);
    expect(t[0].replies).toEqual([]);
    expect(t[1].replies).toEqual([list[2], list[0]]);
  });

  it('keeps a reply to a reply on its own, without nesting anything under it', () => {
    const list = [comment('r2', '2026-12-09T05:00:00Z', 'r1'), comment('r1', '2026-12-09T03:00:00Z', 'a'), comment('a', '2026-12-09T02:00:00Z')];
    const t = threadComments(list);
    expect(t.map((c) => [c.id, c.replies.map((r) => r.id)])).toEqual([['r2', []], ['a', ['r1']]]);
  });

  it('nests nothing under a reply whose comment is hidden', () => {
    const list = [comment('r2', '2026-12-09T05:00:00Z', 'r1'), comment('r1', '2026-12-09T03:00:00Z', 'gone')];
    const t = threadComments(list);
    expect(t.map((c) => [c.id, c.replies.map((r) => r.id)])).toEqual([['r2', []], ['r1', []]]);
  });

  it('keeps a reply whose comment is hidden', () => {
    const t = threadComments([comment('r', '2026-12-09T05:00:00Z', 'gone'), comment('a', '2026-12-09T02:00:00Z')]);
    expect(t.map((c) => c.id)).toEqual(['r', 'a']);
  });
});

describe('report reasons', () => {
  it('offers the reasons for each kind of report', () => {
    expect(PERSON_REPORTS).toEqual([
      { key: 'offensive', label: 'Offensive name or posts' },
      { key: 'spam', label: 'Spam' },
      { key: 'safety', label: 'Safety concern' },
    ]);
    expect(PHOTO_REPORTS).toEqual([
      { key: 'safety', label: "Shows people, a car plate or a home's inside" },
      { key: 'offensive', label: 'Offensive' },
      { key: 'spam', label: 'Spam' },
    ]);
    expect(COMMENT_REPORTS).toEqual([
      { key: 'offensive', label: 'Offensive' },
      { key: 'spam', label: 'Spam' },
      { key: 'safety', label: 'Safety concern' },
    ]);
    expect(TOUR_REPORTS).toEqual([
      { key: 'offensive', label: 'Offensive name' },
      { key: 'spam', label: 'Spam' },
    ]);
  });
});

function fakeTable() {
  const match = jest.fn().mockResolvedValue({ error: null });
  const eq = jest.fn().mockResolvedValue({ error: null });
  const table = {
    insert: jest.fn().mockResolvedValue({ error: null }),
    upsert: jest.fn().mockResolvedValue({ error: null }),
    delete: jest.fn(() => ({ match, eq })),
  };
  const from = jest.fn(() => table);
  return { client: { from } as unknown as SupabaseClient, from, table, match, eq };
}

describe('writes', () => {
  it('reports a photo, a comment or a person to the moderators, and raises a refusal', async () => {
    const rpc = jest.fn().mockResolvedValue({ error: null });
    const client = { rpc } as unknown as SupabaseClient;
    await reportItem('photo', 'p1', 'offensive', client);
    await reportItem('comment', 'c1', 'spam', client);
    await reportItem('user', 'u1', 'safety', client);
    expect(rpc.mock.calls).toEqual([
      ['report', { p_target_type: 'photo', p_target_id: 'p1', p_reason: 'offensive' }],
      ['report', { p_target_type: 'comment', p_target_id: 'c1', p_reason: 'spam' }],
      ['report', { p_target_type: 'user', p_target_id: 'u1', p_reason: 'safety' }],
    ]);
  });

  it('turns a refused report into a plain message', async () => {
    const rpc = jest.fn();
    const client = { rpc } as unknown as SupabaseClient;
    const said = async (error: { code?: string; message: string }) => {
      rpc.mockResolvedValueOnce({ error });
      return reportItem('tour', 't1', 'spam', client).then(() => null, (e: Error) => e.message);
    };
    expect(await said({ message: 'report limit reached' })).toBe('You have sent 20 reports today. Try again tomorrow.');
    expect(await said({ code: '42501', message: 'Sign in with your email to do this' })).toBe('Sign in with your email to report.');
    expect(await said({ message: 'login required' })).toBe('Sign in with your email to report.');
    expect(await said({ message: 'TypeError: Failed to fetch' })).toBe('Could not send the report. Check your connection and try again.');
  });

  it('follows and unfollows a display', async () => {
    const f = fakeTable();
    await toggleFollowDisplay('d1', 'u1', false, f.client);
    expect(f.from).toHaveBeenCalledWith('display_follows');
    expect(f.table.insert).toHaveBeenCalledWith({ display_id: 'd1', user_id: 'u1' });
    await toggleFollowDisplay('d1', 'u1', true, f.client);
    expect(f.from.mock.calls).toEqual([['display_follows'], ['display_follows']]);
    expect(f.match).toHaveBeenCalledWith({ display_id: 'd1', user_id: 'u1' });
  });

  it('follows and unfollows a person', async () => {
    const f = fakeTable();
    await toggleFollowPerson('p1', 'u1', false, f.client);
    expect(f.from).toHaveBeenCalledWith('user_follows');
    expect(f.table.insert).toHaveBeenCalledWith({ follower_id: 'u1', followed_id: 'p1' });
    await toggleFollowPerson('p1', 'u1', true, f.client);
    expect(f.from.mock.calls).toEqual([['user_follows'], ['user_follows']]);
    expect(f.match).toHaveBeenCalledWith({ follower_id: 'u1', followed_id: 'p1' });
  });

  it('a follow already there counts as done, other errors are raised', async () => {
    const f = fakeTable();
    f.table.insert.mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate' } });
    await expect(toggleFollowDisplay('d1', 'u1', false, f.client)).resolves.toBeUndefined();
    f.table.insert.mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate' } });
    await expect(toggleFollowPerson('p1', 'u1', false, f.client)).resolves.toBeUndefined();
    f.table.insert.mockResolvedValueOnce({ error: { code: '42501', message: 'new row violates row-level security policy' } });
    await expect(toggleFollowDisplay('d1', 'u1', false, f.client)).rejects.toThrow('You cannot follow this display.');
    f.table.insert.mockResolvedValueOnce({ error: { code: '42501', message: 'new row violates row-level security policy' } });
    await expect(toggleFollowPerson('p1', 'u1', false, f.client)).rejects.toThrow('You cannot follow this person.');
    f.table.insert.mockResolvedValueOnce({ error: { code: '08006', message: 'connection failure' } });
    await expect(toggleFollowDisplay('d1', 'u1', false, f.client)).rejects.toEqual({ code: '08006', message: 'connection failure' });
  });

  it('blocks and unblocks', async () => {
    const f = fakeTable();
    await setBlocked('p1', 'u1', true, f.client);
    expect(f.table.upsert).toHaveBeenCalledWith({ blocker_id: 'u1', blocked_id: 'p1' }, { ignoreDuplicates: true });
    await setBlocked('p1', 'u1', false, f.client);
    expect(f.match).toHaveBeenCalledWith({ blocker_id: 'u1', blocked_id: 'p1' });
    expect(f.from.mock.calls).toEqual([['user_blocks'], ['user_blocks']]);
  });

  it('raises a failed block, unblock or delete', async () => {
    const f = fakeTable();
    const failure = { code: '08006', message: 'connection failure' };
    f.table.upsert.mockResolvedValueOnce({ error: failure });
    await expect(setBlocked('p1', 'u1', true, f.client)).rejects.toBe(failure);
    f.match.mockResolvedValueOnce({ error: failure });
    await expect(setBlocked('p1', 'u1', false, f.client)).rejects.toBe(failure);
    f.eq.mockResolvedValueOnce({ error: failure });
    await expect(deleteComment('c1', f.client)).rejects.toBe(failure);
  });

  it('posts a trimmed comment or reply, and deletes one', async () => {
    const f = fakeTable();
    await addComment('d1', 'u1', '  Thanks! ', 'c1', f.client);
    expect(f.table.insert).toHaveBeenCalledWith({ display_id: 'd1', user_id: 'u1', body: 'Thanks!', reply_to: 'c1' });
    f.table.insert.mockResolvedValueOnce({ error: { code: '42501', message: 'new row violates row-level security policy' } });
    await expect(addComment('d1', 'u1', 'Hi', null, f.client)).rejects.toThrow('You cannot comment on this listing.');
    await deleteComment('c1', f.client);
    expect(f.eq).toHaveBeenCalledWith('id', 'c1');
    expect(f.from.mock.calls).toEqual([['comments'], ['comments'], ['comments']]);
  });

  it('says the hourly comment limit in plain words', async () => {
    const f = fakeTable();
    f.table.insert.mockResolvedValueOnce({ error: { code: 'P0001', message: 'comment limit reached, try again later' } });
    await expect(addComment('d1', 'u1', 'Hi', null, f.client)).rejects.toMatchObject({ message: 'You can post 30 comments an hour. Try again later.' });
  });

  it("says a banned account is closed, rather than blaming a block or asking for an email", async () => {
    const closed = { code: '42501', message: 'This account is closed for breaking the rules.' };
    const f = fakeTable();
    f.table.insert.mockResolvedValueOnce({ error: closed });
    await expect(addComment('d1', 'u1', 'Hi', null, f.client)).rejects.toMatchObject({ message: 'This account is closed for breaking the rules.' });
    const rpc = jest.fn().mockResolvedValueOnce({ error: closed });
    await expect(reportItem('tour', 't1', 'spam', { rpc } as unknown as SupabaseClient)).rejects.toThrow('This account is closed for breaking the rules.');
  });
});
