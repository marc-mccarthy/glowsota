import type { SupabaseClient } from '@supabase/supabase-js';

import { CHECK_PASSED, DELETE_FAILED, deleteAccount, removeBatches } from './account';

type Result = { data?: unknown; error?: { message: string } | null };
type Entry = { name: string; id: string | null };

const UID = 'u1';
const PASSED = { error: { message: CHECK_PASSED } };

/** A fake client. `skipped` paths are left out of what remove reports; `stillListed` ones a later list still shows.
 * `failing` and `empty` name `<bucket>/<folder>` lists that fail, or answer with no data and no error. */
function client({
  files = [] as unknown[], folders = {} as Record<string, Entry[]>, list = {} as Result, remove = {} as Result,
  check = PASSED as Result, del = {} as Result, listFails = false, skipped = [] as string[], stillListed = [] as string[],
  failing = [] as string[], empty = [] as string[], removeAnswersNothing = false,
} = {}) {
  const calls: string[] = [];
  const rpc = jest.fn(async (fn: string, args?: { p_check?: boolean }) => {
    calls.push(args?.p_check ? `${fn} check` : fn);
    if (fn === 'my_account_files') return { data: list.data ?? files, error: list.error ?? null };
    if (args?.p_check) return { data: null, error: check.error ?? null };
    return { data: null, error: del.error ?? null };
  });
  const removed: Record<string, string[]> = {};
  const listOptions: unknown[] = [];
  const from = jest.fn((bucket: string) => ({
    list: async (folder: string, options: unknown) => {
      calls.push(`list ${bucket}/${folder}`);
      listOptions.push(options);
      if (listFails || failing.includes(`${bucket}/${folder}`)) return { data: null, error: { message: 'network' } };
      if (empty.includes(`${bucket}/${folder}`)) return { data: null, error: null };
      const left = stillListed.filter((p) => p.startsWith(`${folder}/`)).map((p) => ({ name: p.slice(folder.length + 1), id: 'x' }));
      return { data: [...(folders[`${bucket}/${folder}`] ?? []), ...left], error: null };
    },
    remove: async (paths: string[]) => {
      calls.push(`remove ${bucket} ${paths.length}`);
      removed[bucket] = [...(removed[bucket] ?? []), ...paths];
      if (removeAnswersNothing) return { data: null, error: null };
      return { data: paths.filter((p) => !skipped.includes(p)).map((name) => ({ name })), error: remove.error ?? null };
    },
  }));
  const signOut = jest.fn(async () => {
    calls.push('signOut');
    return { error: null };
  });
  const db = { rpc, storage: { from }, auth: { signOut } } as unknown as SupabaseClient;
  return { db, calls, removed, signOut, rpc, listOptions };
}

describe('remove batches', () => {
  it('groups paths by bucket, drops repeats and splits long lists', () => {
    const files = [
      { bucket: 'photos', path: 'a' }, { bucket: 'claims', path: 'c' }, { bucket: 'photos', path: 'a' },
      { bucket: 'photos', path: 'b' }, { bucket: 'photos', path: 'd' },
    ];
    expect(removeBatches(files, 2)).toEqual([
      { bucket: 'photos', paths: ['a', 'b'] },
      { bucket: 'photos', paths: ['d'] },
      { bucket: 'claims', paths: ['c'] },
    ]);
  });

  it('has nothing to remove for an account without files', () => {
    expect(removeBatches([])).toEqual([]);
  });

  it('makes no empty batch when the paths fill the last one exactly', () => {
    expect(removeBatches([{ bucket: 'photos', path: 'a' }, { bucket: 'photos', path: 'b' }], 2)).toEqual([{ bucket: 'photos', paths: ['a', 'b'] }]);
  });
});

describe('account messages', () => {
  it('tells the person what failed, and knows the check\'s pass message', () => {
    expect(DELETE_FAILED).toBe('Could not delete your account. Check your connection and try again.');
    expect(CHECK_PASSED).toBe('account check passed');
  });
});

describe('deleting an account', () => {
  it('checks the deletion, removes the listed files and the files in the person\'s own folders, then deletes the account, then signs out', async () => {
    const { db, calls, removed, signOut } = client({
      files: [{ bucket: 'photos', path: 'd/k/a.jpg' }, { bucket: 'claims', path: `${UID}/d2/c.jpg` }],
      folders: {
        [`claims/${UID}`]: [{ name: 'd2', id: null }, { name: 'd3', id: null }],
        [`claims/${UID}/d2`]: [{ name: 'c.jpg', id: 'f1' }],
        [`claims/${UID}/d3`]: [{ name: 'stray.jpg', id: 'f2' }],
        [`photos/${UID}`]: [{ name: 'loose.jpg', id: 'f3' }],
      },
    });
    await deleteAccount(db, UID);
    expect(removed).toEqual({ photos: ['d/k/a.jpg', `${UID}/loose.jpg`], claims: [`${UID}/d2/c.jpg`, `${UID}/d3/stray.jpg`] });
    expect(calls.slice(0, 2)).toEqual(['delete_my_account check', 'my_account_files']);
    expect(calls.slice(-2)).toEqual(['delete_my_account', 'signOut']);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('lists up to 1000 files per folder and deletes for real after the check', async () => {
    const { db, rpc, listOptions } = client({
      files: [{ bucket: 'photos', path: 'd/k/a.jpg' }],
      skipped: ['d/k/a.jpg'],
      folders: { [`claims/${UID}`]: [{ name: 'd2', id: null }] },
    });
    await deleteAccount(db, UID);
    expect(listOptions).toHaveLength(4);
    for (const options of listOptions) expect(options).toEqual({ limit: 1000 });
    expect(rpc).toHaveBeenNthCalledWith(1, 'delete_my_account', { p_check: true });
    expect(rpc).toHaveBeenLastCalledWith('delete_my_account', { p_check: false });
  });

  it('removes only files from a person\'s folders, not deeper folders, and copes with a folder that lists nothing', async () => {
    const { db, calls, removed } = client({
      folders: {
        [`claims/${UID}`]: [{ name: 'd2', id: null }, { name: 'd3', id: null }],
        [`claims/${UID}/d2`]: [{ name: 'deeper', id: null }, { name: 'c.jpg', id: 'f1' }],
      },
      empty: [`photos/${UID}`, `claims/${UID}/d3`],
    });
    await deleteAccount(db, UID);
    expect(removed).toEqual({ claims: [`${UID}/d2/c.jpg`] });
    expect(calls.filter((c) => c.startsWith('list'))).toEqual([`list claims/${UID}`, `list claims/${UID}/d2`, `list claims/${UID}/d3`, `list photos/${UID}`]);
  });

  it('keeps the account when a folder inside the person\'s folder cannot be listed', async () => {
    const { db, calls } = client({ folders: { [`claims/${UID}`]: [{ name: 'd2', id: null }] }, failing: [`claims/${UID}/d2`] });
    await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
    expect(calls).not.toContain('delete_my_account');
  });

  it('keeps the account when the check for skipped files cannot list their folder', async () => {
    const { db, calls } = client({ files: [{ bucket: 'photos', path: 'd/k/a.jpg' }], skipped: ['d/k/a.jpg'], failing: ['photos/d/k'] });
    await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
    expect(calls).not.toContain('delete_my_account');
  });

  it('looks for a skipped file with no folder in the bucket\'s top level', async () => {
    const { db, calls } = client({ files: [{ bucket: 'photos', path: 'abc' }], skipped: ['abc'] });
    await deleteAccount(db, UID);
    expect(calls).toContain('list photos/');
    expect(calls.slice(-2)).toEqual(['delete_my_account', 'signOut']);
  });

  it('goes on when a remove reports nothing and a later list finds no data', async () => {
    const { db, calls } = client({ files: [{ bucket: 'photos', path: 'd/k/a.jpg' }], removeAnswersNothing: true, empty: ['photos/d/k'] });
    await deleteAccount(db, UID);
    expect(calls).toContain('list photos/d/k');
    expect(calls.slice(-2)).toEqual(['delete_my_account', 'signOut']);
  });

  it('removes no file when the check fails, such as on a timeout', async () => {
    const { db, calls } = client({ files: [{ bucket: 'photos', path: 'a' }], check: { error: { message: 'canceling statement due to statement timeout' } } });
    await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
    expect(calls).toEqual(['delete_my_account check']);
  });

  it('removes no file when the check returns without its known error, and logs nothing for a known failure', async () => {
    const { db, calls } = client({ check: {} });
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
      expect(calls).toEqual(['delete_my_account check']);
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('keeps the account when a remove skips a file that is still there', async () => {
    const { db, calls } = client({ files: [{ bucket: 'photos', path: 'd/k/a.jpg' }], skipped: ['d/k/a.jpg'], stillListed: ['d/k/a.jpg'] });
    await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
    expect(calls).toContain('list photos/d/k');
    expect(calls).not.toContain('delete_my_account');
  });

  it('goes on when a skipped file is already gone, as on a second try', async () => {
    const { db, calls } = client({ files: [{ bucket: 'photos', path: 'd/k/a.jpg' }], skipped: ['d/k/a.jpg'] });
    await deleteAccount(db, UID);
    expect(calls).toContain('list photos/d/k');
    expect(calls.slice(-2)).toEqual(['delete_my_account', 'signOut']);
  });

  it('lists each folder once when a retry finds every file already gone', async () => {
    const paths = ['d1/k/a.jpg', 'd1/k/a_t.jpg', 'd1/k/b.jpg', 'd2/k/a.jpg', 'd2/k/a_t.jpg'];
    const { db, calls } = client({ files: paths.map((path) => ({ bucket: 'photos', path })), skipped: paths });
    await deleteAccount(db, UID);
    expect(calls.filter((c) => c.startsWith('list photos/d'))).toEqual(['list photos/d1/k', 'list photos/d2/k']);
    expect(calls.slice(-2)).toEqual(['delete_my_account', 'signOut']);
  });

  it('keeps the account when a file cannot be removed', async () => {
    const { db, calls } = client({ files: [{ bucket: 'photos', path: 'a' }], remove: { error: { message: 'network' } } });
    await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
    expect(calls).not.toContain('delete_my_account');
    expect(calls).not.toContain('signOut');
  });

  it('keeps the account when a folder cannot be listed', async () => {
    const { db, calls } = client({ files: [{ bucket: 'photos', path: 'a' }], listFails: true });
    await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
    expect(calls.some((c) => c.startsWith('remove'))).toBe(false);
    expect(calls).not.toContain('delete_my_account');
  });

  it('removes nothing when the file list fails', async () => {
    const { db, calls } = client({ list: { error: { message: 'network' } } });
    await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
    expect(calls).toEqual(['delete_my_account check', 'my_account_files']);
  });

  it('stays signed in when the account cannot be deleted', async () => {
    const { db, calls } = client({ del: { error: { message: 'network' } } });
    await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
    expect(calls.slice(-1)).toEqual(['delete_my_account']);
  });

  it('says "Could not delete" when Storage answers in a shape it does not expect, and keeps the account', async () => {
    const { db, calls } = client({ files: [{ bucket: 'photos', path: 'a' }] });
    const from = db.storage.from.bind(db.storage);
    (db.storage as unknown as { from: unknown }).from = (bucket: string) => ({ ...from(bucket), remove: async () => ({ data: { removed: 1 }, error: null }) });
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
      expect(calls).not.toContain('delete_my_account');
      expect(logged).toHaveBeenCalledWith('Account deletion failed', expect.any(Error));
    } finally {
      logged.mockRestore();
    }
  });
});
