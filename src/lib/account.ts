import type { SupabaseClient } from '@supabase/supabase-js';

type AccountFile = { bucket: string; path: string };

/** How many files one Storage API remove call takes. */
export const REMOVE_BATCH = 100;

/** Folders named for the person: claim photos, and photos from before 0030. Files there that no row
 * points to (an upload whose save failed) are found only by listing. */
const OWN_FOLDERS = ['claims', 'photos'];

/** Groups file paths by bucket, without repeats, in batches the Storage API takes in one call. */
export function removeBatches(files: AccountFile[], size = REMOVE_BATCH) {
  const byBucket = new Map<string, Set<string>>();
  for (const f of files) byBucket.set(f.bucket, (byBucket.get(f.bucket) ?? new Set()).add(f.path));
  const batches: { bucket: string; paths: string[] }[] = [];
  for (const [bucket, set] of byBucket) {
    const paths = [...set];
    for (let i = 0; i < paths.length; i += size) batches.push({ bucket, paths: paths.slice(i, i + size) });
  }
  return batches;
}

export const DELETE_FAILED = 'Could not delete your account. Check your connection and try again.';

/** Every file under `<bucket>/<folder>/`, one folder level down (`<user id>/<display id>/<file>`). */
async function folderFiles(db: SupabaseClient, bucket: string, folder: string): Promise<AccountFile[]> {
  const top = await db.storage.from(bucket).list(folder, { limit: 1000 });
  if (top.error) throw new Error(DELETE_FAILED);
  const files: AccountFile[] = [];
  for (const entry of top.data ?? []) {
    const path = `${folder}/${entry.name}`;
    if (entry.id) {
      files.push({ bucket, path });
      continue;
    }
    const inner = await db.storage.from(bucket).list(path, { limit: 1000 });
    if (inner.error) throw new Error(DELETE_FAILED);
    for (const f of inner.data ?? []) if (f.id) files.push({ bucket, path: `${path}/${f.name}` });
  }
  return files;
}

/** What `delete_my_account(true)` raises when the whole deletion would succeed; it then rolls back. */
export const CHECK_PASSED = 'account check passed';

/** True when the Storage API still lists any of these files. One list per folder, all at once, so a
 * retry whose files are already gone stays quick. */
async function anyStillListed(db: SupabaseClient, bucket: string, paths: string[]) {
  const byFolder = new Map<string, Set<string>>();
  for (const path of paths) {
    const cut = path.lastIndexOf('/');
    const folder = cut < 0 ? '' : path.slice(0, cut);
    byFolder.set(folder, (byFolder.get(folder) ?? new Set()).add(path.slice(cut + 1)));
  }
  const found = await Promise.all([...byFolder].map(async ([folder, names]) => {
    const { data, error } = await db.storage.from(bucket).list(folder, { limit: 1000 });
    if (error) throw new Error(DELETE_FAILED);
    return (data ?? []).some((f) => names.has(f.name));
  }));
  return found.includes(true);
}

/** Removes one batch, and fails when a file the call skipped is still there. */
async function removeBatch(db: SupabaseClient, bucket: string, paths: string[]) {
  const { data, error } = await db.storage.from(bucket).remove(paths);
  if (error) throw new Error(DELETE_FAILED);
  const removed = new Set((data ?? []).map((f) => f.name));
  const skipped = paths.filter((path) => !removed.has(path));
  if (skipped.length && (await anyStillListed(db, bucket, skipped))) throw new Error(DELETE_FAILED);
}

/** Deletes the signed-in account and everything it posted. A dry run of the database deletion comes
 * first, so a lasting failure there (a timeout, a permission) stops before any file goes; then its
 * files (the database cannot remove files), then the account, whose rows go with it, then sign-out.
 * A failed step stops before the account goes, so trying again finishes the job. */
export async function deleteAccount(db: SupabaseClient, userId: string) {
  try {
    await deleteEverything(db, userId);
  } catch (e) {
    // An answer in a shape this code does not expect throws a programmer's message; the person sees the plain one.
    if (!(e instanceof Error && e.message === DELETE_FAILED)) console.error('Account deletion failed', e);
    throw new Error(DELETE_FAILED);
  }
  await db.auth.signOut({ scope: 'local' });
}

async function deleteEverything(db: SupabaseClient, userId: string) {
  const check = await db.rpc('delete_my_account', { p_check: true });
  if (check.error?.message !== CHECK_PASSED) throw new Error(DELETE_FAILED);
  const listed = await db.rpc('my_account_files');
  if (listed.error) throw new Error(DELETE_FAILED);
  const files = (listed.data ?? []) as AccountFile[];
  for (const bucket of OWN_FOLDERS) files.push(...(await folderFiles(db, bucket, userId)));
  for (const b of removeBatches(files)) await removeBatch(db, b.bucket, b.paths);
  const deleted = await db.rpc('delete_my_account', { p_check: false });
  if (deleted.error) throw new Error(DELETE_FAILED);
}
