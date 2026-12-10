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

/** Deletes the signed-in account and everything it posted: its files first (the database cannot
 * remove files), then the account, whose rows go with it, then signs out. A failed step stops before
 * the account goes, so trying again finishes the job. */
export async function deleteAccount(db: SupabaseClient, userId: string) {
  const listed = await db.rpc('my_account_files');
  if (listed.error) throw new Error(DELETE_FAILED);
  const files = (listed.data ?? []) as AccountFile[];
  for (const bucket of OWN_FOLDERS) files.push(...(await folderFiles(db, bucket, userId)));
  for (const b of removeBatches(files)) {
    const { error } = await db.storage.from(b.bucket).remove(b.paths);
    if (error) throw new Error(DELETE_FAILED);
  }
  const deleted = await db.rpc('delete_my_account');
  if (deleted.error) throw new Error(DELETE_FAILED);
  await db.auth.signOut({ scope: 'local' });
}
