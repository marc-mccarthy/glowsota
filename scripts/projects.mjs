// The two Supabase projects, so data scripts can check which database a URL points at.
export const DEV_REF = 'jmsosrmkkvepxkytlzbk';
export const PROD_REF = 'iyxxyjqfchbumpilwdyl';

/** The site's host on the root domain: the live site, or DEV's, which sits behind Cloudflare Access. */
export const siteHost = (target, root) => `${target === 'prod' ? '' : 'dev.'}lit-and-found.${root}`;

/** The Supabase project ref in a database URL (pooler user `postgres.<ref>` or host `db.<ref>.supabase.co`), else null. */
export function projectRef(db) {
  return db.match(/postgres\.([a-z0-9]{20})[:@]/)?.[1] ?? db.match(/db\.([a-z0-9]{20})\.supabase\.co/)?.[1] ?? null;
}

/** 'prod', 'dev' or 'local' (any database that is neither project). */
export function targetOf(db) {
  const ref = projectRef(db);
  if (ref === PROD_REF) return 'prod';
  if (ref === DEV_REF) return 'dev';
  if (ref || /supabase\.(co|com)/.test(db)) throw new Error(`unknown Supabase project in the database URL (${ref ?? 'no ref'})`);
  return 'local';
}

/** The database URL from the command line or $SUPABASE_DB_URL (keeps the password out of the process list). */
export function databaseUrl(arg) {
  const db = arg ?? process.env.SUPABASE_DB_URL;
  if (!db) throw new Error('no database: pass a URL or set SUPABASE_DB_URL (op run --env-file=db.dev.env -- ...)');
  return db;
}
