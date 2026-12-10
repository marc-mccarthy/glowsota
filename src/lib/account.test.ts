import type { SupabaseClient } from '@supabase/supabase-js';

import { DELETE_FAILED, deleteAccount, removeBatches } from './account';

type Result = { data?: unknown; error?: { message: string } | null };
type Entry = { name: string; id: string | null };

const UID = 'u1';

function client({
  files = [] as unknown[], folders = {} as Record<string, Entry[]>, list = {} as Result, remove = {} as Result, del = {} as Result, listFails = false,
} = {}) {
  const calls: string[] = [];
  const rpc = jest.fn(async (fn: string) => {
    calls.push(fn);
    if (fn === 'my_account_files') return { data: list.data ?? files, error: list.error ?? null };
    return { data: null, error: del.error ?? null };
  });
  const removed: Record<string, string[]> = {};
  const from = jest.fn((bucket: string) => ({
    list: async (folder: string) => {
      calls.push(`list ${bucket}/${folder}`);
      return listFails ? { data: null, error: { message: 'network' } } : { data: folders[`${bucket}/${folder}`] ?? [], error: null };
    },
    remove: async (paths: string[]) => {
      calls.push(`remove ${bucket} ${paths.length}`);
      removed[bucket] = [...(removed[bucket] ?? []), ...paths];
      return { data: [], error: remove.error ?? null };
    },
  }));
  const signOut = jest.fn(async () => {
    calls.push('signOut');
    return { error: null };
  });
  const db = { rpc, storage: { from }, auth: { signOut } } as unknown as SupabaseClient;
  return { db, calls, removed, signOut };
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
});

describe('deleting an account', () => {
  it("removes the listed files and the files in the person's own folders, then deletes the account, then signs out", async () => {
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
    expect(calls.slice(-2)).toEqual(['delete_my_account', 'signOut']);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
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
    expect(calls).toEqual(['my_account_files']);
  });

  it('stays signed in when the account cannot be deleted', async () => {
    const { db, calls } = client({ del: { error: { message: 'network' } } });
    await expect(deleteAccount(db, UID)).rejects.toThrow(DELETE_FAILED);
    expect(calls.slice(-1)).toEqual(['delete_my_account']);
  });
});
