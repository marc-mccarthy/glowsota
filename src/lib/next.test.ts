import { loginHref, safeNext } from './next';

test('safeNext keeps same-site paths', () => {
  expect(safeNext('/d/maple-lights')).toBe('/d/maple-lights');
  expect(safeNext('/add')).toBe('/add');
  expect(safeNext('/admin?tab=photos')).toBe('/admin?tab=photos');
  expect(safeNext(['/add', '/admin'])).toBe('/add');
});

test.each(['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', 'javascript:alert(1)', 'add', '', '/ x', undefined, null, 5, [], [['/add']], { toString: () => '/add' }])(
  'safeNext refuses other hosts and odd input: %p',
  (bad) => {
    expect(safeNext(bad)).toBe('/');
  },
);

test('safeNext never loops back to the sign-in page', () => {
  expect(safeNext('/login')).toBe('/');
  expect(safeNext('/login?next=/add')).toBe('/');
  expect(safeNext('/login/x')).toBe('/');
  expect(safeNext('/loginhelp')).toBe('/loginhelp');
});

test('loginHref encodes the return path', () => {
  expect(loginHref('/d/a b')).toBe('/login?next=%2F');
  expect(loginHref('/d/maple-lights')).toBe('/login?next=%2Fd%2Fmaple-lights');
  expect(loginHref('//evil.example')).toBe('/login?next=%2F');
});
