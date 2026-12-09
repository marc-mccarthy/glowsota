import { METRO, TAGS } from './types';

test('tag keys are unique and every tag has a label', () => {
  expect(new Set(TAGS.map((t) => t.key)).size).toBe(TAGS.length);
  for (const t of TAGS) expect(t.label.trim()).not.toBe('');
});

test('the metro center sits inside the metro box', () => {
  const [lng, lat] = METRO.center;
  expect(lng).toBeGreaterThan(METRO.minLng);
  expect(lng).toBeLessThan(METRO.maxLng);
  expect(lat).toBeGreaterThan(METRO.minLat);
  expect(lat).toBeLessThan(METRO.maxLat);
});
