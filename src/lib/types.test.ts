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

test('the tags match the keys the database stores, with their labels', () => {
  expect(TAGS).toEqual([
    { key: 'drive_by', label: 'Drive-by' },
    { key: 'walk_through', label: 'Walk-through' },
    { key: 'music_sync', label: 'Synced to music' },
    { key: 'photo_spot', label: 'Photo spot' },
    { key: 'free', label: 'Free' },
    { key: 'ticketed', label: 'Ticketed' },
    { key: 'accessible', label: 'Accessible' },
    { key: 'contest', label: 'City contest' },
  ]);
});

test('the metro box covers the Twin Cities', () => {
  expect(METRO).toEqual({ minLng: -94.1, minLat: 44.4, maxLng: -92.5, maxLat: 45.5, center: [-93.2, 44.97] });
});
