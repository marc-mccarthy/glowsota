import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loginHref, safeNext } from './next.ts';

test('safeNext keeps same-site paths', () => {
  assert.equal(safeNext('/d/maple-lights'), '/d/maple-lights');
  assert.equal(safeNext('/add'), '/add');
  assert.equal(safeNext('/admin?tab=photos'), '/admin?tab=photos');
  assert.equal(safeNext(['/add', '/admin']), '/add');
});

test('safeNext refuses other hosts and odd input', () => {
  for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', 'javascript:alert(1)', 'add', '', '/ x', undefined, null, 5, []]) {
    assert.equal(safeNext(bad), '/', String(bad));
  }
});

test('safeNext never loops back to the sign-in page', () => {
  assert.equal(safeNext('/login'), '/');
  assert.equal(safeNext('/login?next=/add'), '/');
});

test('loginHref encodes the return path', () => {
  assert.equal(loginHref('/d/a b'), '/login?next=%2F');
  assert.equal(loginHref('/d/maple-lights'), '/login?next=%2Fd%2Fmaple-lights');
  assert.equal(loginHref('//evil.example'), '/login?next=%2F');
});
