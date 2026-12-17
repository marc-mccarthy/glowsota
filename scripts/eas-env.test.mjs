import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan, publicRefs, setArgs } from './eas-env.mjs';
import { DEV_REF, PROD_REF } from './projects.mjs';

const FILE = (item) => `# comment
EXPO_PUBLIC_SUPABASE_URL="op://Lit and Found/${item}/SUPABASE_URL"
EXPO_PUBLIC_SUPABASE_KEY="op://Lit and Found/${item}/SUPABASE_KEY"
SUPABASE_PROJECT_REF="op://Lit and Found/${item}/SUPABASE_PROJECT_REF"
`;
const FILES = { 'app.dev.env': FILE('Lit and Found Dev'), 'app.prod.env': FILE('Lit and Found Prod') };
const VALUES = {
  'op://Lit and Found/Lit and Found Dev/SUPABASE_URL': `https://${DEV_REF}.supabase.co`,
  'op://Lit and Found/Lit and Found Dev/SUPABASE_KEY': 'dev-key',
  'op://Lit and Found/Lit and Found Prod/SUPABASE_URL': `https://${PROD_REF}.supabase.co`,
  'op://Lit and Found/Lit and Found Prod/SUPABASE_KEY': 'prod-key',
};

test('reads only the app public settings from an env file', () => {
  assert.deepEqual(publicRefs(FILES['app.dev.env']).map((r) => r.name), ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_KEY']);
});

test('development and preview get DEV values, production gets PROD values', () => {
  const sets = plan({ readFile: (f) => FILES[f], opRead: (ref) => VALUES[ref] });
  assert.deepEqual(
    sets.filter((s) => s.name === 'EXPO_PUBLIC_SUPABASE_KEY').map((s) => [s.environment, s.value]),
    [['development', 'dev-key'], ['preview', 'dev-key'], ['production', 'prod-key']],
  );
});

test('refuses before setting anything when a file points at the wrong project', () => {
  const swapped = { 'app.dev.env': FILES['app.prod.env'], 'app.prod.env': FILES['app.dev.env'] };
  assert.throws(() => plan({ readFile: (f) => swapped[f], opRead: (ref) => VALUES[ref] }), /PROD Supabase project/);
});

test('refuses a DEV file that points at a project that is neither DEV nor PROD', () => {
  const other = { ...VALUES, 'op://Lit and Found/Lit and Found Dev/SUPABASE_URL': 'https://abcdefghijklmnopqrst.supabase.co' };
  assert.throws(() => plan({ readFile: (f) => FILES[f], opRead: (ref) => other[ref] }), /development app must use the DEV Supabase project/);
});

test('refuses an environment with no Supabase URL', () => {
  assert.throws(() => plan({ readFile: () => '', opRead: () => '' }), /no EXPO_PUBLIC_SUPABASE_URL for development/);
});

test('sets each value as a plain-text EAS variable without prompting', () => {
  assert.deepEqual(setArgs('preview', 'EXPO_PUBLIC_SUPABASE_KEY', 'k'), [
    'dlx', 'eas-cli@latest', 'env:set', 'preview', '--name', 'EXPO_PUBLIC_SUPABASE_KEY', '--value', 'k',
    '--type', 'string', '--visibility', 'plaintext', '--non-interactive',
  ]);
});
