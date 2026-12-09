// psql helpers shared by the data scripts (seed-demo, load-places).
import { execFileSync } from 'node:child_process';

/** The season year, as season_year() in 0015: a season runs July 1 to June 30. */
export function seasonYear(date) {
  const d = new Date(date);
  return d.getUTCFullYear() - (d.getUTCMonth() < 6 ? 1 : 0);
}

export function psql(db, args, input) {
  return execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', db, ...args], {
    encoding: 'utf8', input, maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'inherit'],
  });
}

export function rows(db, sql) {
  const text = psql(db, ['-At', '-F', '\t', '-c', 'set search_path = public, extensions', '-c', sql]);
  return text ? text.trimEnd().split('\n').map((l) => l.split('\t')) : [];
}

function cell(v) {
  if (v === null || v === undefined) return '\\N';
  if (Array.isArray(v)) return `{${v.join(',')}}`;
  if (typeof v === 'boolean') return v ? 't' : 'f';
  return String(v).replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
}

export function copy(table, cols, rows) {
  const body = rows.map((r) => cols.map((c) => cell(r[c])).join('\t')).join('\n');
  return `copy ${table} (${cols.join(', ')}) from stdin;\n${body ? `${body}\n` : ''}\\.\n`;
}

/**
 * Fills Supabase Auth's columns for accounts made in SQL (`idsSql` selects their ids): Auth fails to list
 * users whose token columns are null. Only columns that exist are set; the local test stub has none.
 */
export function authDefaults(idsSql) {
  return `do $$ declare c record; begin
  for c in select x.col, x.val from (values
      ('instance_id', '''00000000-0000-0000-0000-000000000000'''), ('aud', '''authenticated'''),
      ('role', '''authenticated'''), ('created_at', 'now()'), ('updated_at', 'now()'),
      ('raw_app_meta_data', '''{"provider":"email","providers":["email"]}'''), ('raw_user_meta_data', '''{}'''),
      ('confirmation_token', ''''''), ('recovery_token', ''''''), ('email_change', ''''''),
      ('email_change_token_new', ''''''), ('email_change_token_current', ''''''), ('phone_change', ''''''),
      ('phone_change_token', ''''''), ('reauthentication_token', '''''')) x(col, val)
    where exists (select 1 from information_schema.columns i
                  where i.table_schema = 'auth' and i.table_name = 'users' and i.column_name = x.col)
  loop
    execute format('update auth.users set %I = %s where %I is null and id in (${idsSql.replace(/'/g, "''")})', c.col, c.val, c.col);
  end loop;
end $$;`;
}
