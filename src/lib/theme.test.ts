import { c, night, s, shadow } from './theme';

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('contrast helper matches the WCAG reference values', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
  expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
});

test.each([
  ['text on screen', c.text, c.bg],
  ['text on card', c.text, c.card],
  ['dim on screen', c.dim, c.bg],
  ['dim on card', c.dim, c.card],
  ['error on screen', c.danger, c.bg],
  ['error on card', c.danger, c.card],
  ['button label on glow', s.btnText.color, c.glow],
  ['button label on danger', s.btnText.color, c.danger],
  ['route stop number on route', c.bg, c.route],
  ['success text on card', c.ok, c.card],
  ['gold text on card', c.glow, c.card],
])('%s meets 4.5:1', (_name, fg, bg) => {
  expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
});

test.each([
  ['lit pin', c.lit],
  ['unlit pin', c.dark],
])('%s on the night background meets 3:1 for icons', (_name, fg) => {
  expect(contrast(fg, c.bg)).toBeGreaterThanOrEqual(3);
});

test.each([
  ['route line', c.route],
  ['pin with no check-in yet', c.unsure],
])('%s on the night background meets 3:1 for icons', (_name, fg) => {
  expect(contrast(fg, c.bg)).toBeGreaterThanOrEqual(3);
});

// Pins sit on the map's own fills, and an unconfirmed pin's fill is dimmed, so the full-opacity white ring is what must stand out.
test.each([
  ['land', c.mapLand],
  ['park', c.mapPark],
  ['water', c.mapWater],
])('the white pin ring on map %s meets 3:1', (_name, fill) => {
  expect(contrast('#ffffff', fill)).toBeGreaterThanOrEqual(3);
});

test('every error text is announced to screen readers', () => {
  const { readdirSync, readFileSync } = jest.requireActual('node:fs');
  const { dirname, join } = jest.requireActual('node:path');
  const src = join(dirname(expect.getState().testPath), '..');
  const files: string[] = readdirSync(src, { recursive: true }).filter((f: string) => f.endsWith('.tsx'));
  const silent = files.flatMap((f) => {
    const lines: string[] = readFileSync(join(src, f), 'utf8').split('\n');
    return lines.flatMap((line, i) => (/<Text\b[^>]*s\.error/.test(line) && !/role=/.test(line) ? [`${f}:${i + 1}`] : []));
  });
  expect(silent).toEqual([]);
});

test.each([
  ['text on screen', night.text, night.bg],
  ['text on card', night.text, night.card],
  ['dim on card', night.dim, night.card],
  ['gold on card', night.glow, night.card],
  ['button label on gold', night.onGlow, night.glow],
  ['error on card', night.danger, night.card],
])('drive mode %s meets 4.5:1', (_name, fg, bg) => {
  expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
});

test('drive mode glares less than the map: dimmer text, gold and error red', () => {
  expect(luminance(night.text)).toBeLessThan(luminance(c.text));
  expect(luminance(night.glow)).toBeLessThan(luminance(c.glow));
  expect(luminance(night.danger)).toBeLessThan(luminance(c.danger));
  expect(luminance(night.bg)).toBeLessThanOrEqual(luminance(c.bg));
});

test('labels on the glow color meet 4.5:1', () => {
  expect(contrast(c.onGlow, c.glow)).toBeGreaterThanOrEqual(4.5);
});

test('docs/design.md lists every color and shadow token with its value', () => {
  const { readFileSync } = jest.requireActual('node:fs');
  const { dirname, join } = jest.requireActual('node:path');
  const doc: string = readFileSync(join(dirname(expect.getState().testPath), '../../docs/design.md'), 'utf8');
  const listed = Object.fromEntries([...doc.matchAll(/^\| `(\w+)` \| `([^`]+)` \|/gm)].map((m) => [m[1], m[2]]));
  expect(listed).toEqual({ ...c, ...shadow });
});
