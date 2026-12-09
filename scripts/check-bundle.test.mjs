import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { bundleProblem, checkBundle } from './check-bundle.mjs';

test('bundleProblem accepts a bundle that names only the expected project', () => {
  assert.equal(bundleProblem(['a="https://aaaa.supabase.co"'], 'aaaa'), null);
});

test('bundleProblem refuses a bundle without the expected project', () => {
  assert.match(bundleProblem(['nothing here'], 'aaaa'), /aaaa/);
});

test('bundleProblem refuses a bundle that also names another project', () => {
  assert.match(bundleProblem(['https://aaaa.supabase.co', 'https://bbbb.supabase.co'], 'aaaa'), /bbbb/);
});

test('bundleProblem ignores supabase.com links', () => {
  assert.equal(bundleProblem(['https://aaaa.supabase.co', 'https://app.supabase.com/docs'], 'aaaa'), null);
});

test('bundleProblem refuses an empty expected ref', () => {
  assert.match(bundleProblem(['https://aaaa.supabase.co'], ''), /SUPABASE_PROJECT_REF/);
});

test('checkBundle reads every .js file under the folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bundle-'));
  mkdirSync(join(dir, 'js'));
  writeFileSync(join(dir, 'js', 'a.js'), 'x="https://aaaa.supabase.co"');
  writeFileSync(join(dir, 'js', 'b.js'), 'y="https://bbbb.supabase.co"');
  writeFileSync(join(dir, 'notes.txt'), 'https://cccc.supabase.co');
  assert.match(checkBundle(dir, 'aaaa'), /bbbb/);
  assert.doesNotMatch(checkBundle(dir, 'aaaa'), /cccc/);
});
