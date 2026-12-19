import { lightsText, originLine, seasonDates } from './source';

const base = { source: null, is_demo: false, owner_listed: false };

test('a guide place credits the guide and links to it', () => {
  expect(originLine({ ...base, source: 'givemethemike-2026' })).toEqual({
    text: "From GiveMeTheMike's 2026 Minnesota Holiday Lights Guide",
    url: 'https://givemethemike.com/',
  });
  expect(originLine({ ...base, source: 'some-other-guide' })).toEqual({ text: 'From a public holiday lights guide' });
});

test('user-posted listings say who added them, and demo listings say nothing here', () => {
  expect(originLine(base)).toEqual({ text: 'Added by a Lit & Found visitor' });
  expect(originLine({ ...base, owner_listed: true })).toEqual({ text: 'Added by the owner' });
  expect(originLine({ ...base, is_demo: true, source: 'givemethemike-2026' })).toBeNull();
});

test('season dates read as short month and day', () => {
  expect(seasonDates('2026-11-27', '2027-01-02')).toBe('Nov 27 to Jan 2');
  expect(seasonDates('2026-12-01', null)).toBe('From Dec 1');
  expect(seasonDates(null, '2026-12-31')).toBe('Until Dec 31');
  expect(seasonDates(null, null)).toBeNull();
});

test('every month has its short name', () => {
  const months = Array.from({ length: 12 }, (_, i) => seasonDates(`2026-${String(i + 1).padStart(2, '0')}-01`, null));
  expect(months).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m) => `From ${m} 1`));
});

test('light counts get thousands separators', () => {
  expect(lightsText(26000000)).toBe('26,000,000 lights');
  expect(lightsText(750)).toBe('750 lights');
  expect(lightsText(null)).toBeNull();
  expect(lightsText(0)).toBeNull();
});
