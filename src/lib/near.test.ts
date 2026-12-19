import { blockedNote, formatMiles, FROM_LABEL, milesText, nearWhat, origin, roundPoint, rowLabel, widerThan, withoutShown, type NearRow } from './near';

const row = (id: string, over: Partial<NearRow> = {}): NearRow => ({
  id, slug: id, title: id, lng: 0, lat: 0, lit_state: 'unknown', confirmed: true, like_count: 0, thumb: null, meters: 1000, ...over,
});

describe('milesText', () => {
  it('says mile for one and miles for more', () => {
    expect(milesText(1)).toBe('1 mile');
    expect(milesText(25)).toBe('25 miles');
  });
});

describe('formatMiles', () => {
  it('shows tenths under 10 miles and whole miles above', () => {
    expect(formatMiles(644)).toBe('0.4 mi');
    expect(formatMiles(5150)).toBe('3.2 mi');
    expect(formatMiles(19312)).toBe('12 mi');
  });
  it('says "Under 0.1 mi" for anything closer', () => {
    expect(formatMiles(100)).toBe('Under 0.1 mi');
    expect(formatMiles(0)).toBe('Under 0.1 mi');
  });
  it('shows exactly a tenth and exactly 10 miles as they are', () => {
    expect(formatMiles(160.9344)).toBe('0.1 mi');
    expect(formatMiles(16093.44)).toBe('10 mi');
  });
});

describe('nearWhat', () => {
  it('names the point the lists measure from', () => {
    expect(nearWhat('me')).toBe('near you');
    expect(nearWhat('home')).toBe('near your home');
    expect(nearWhat('center')).toBe('near the map center');
    expect(nearWhat('place', 'Edina')).toBe('near Edina');
  });
  it('says near you for a searched place with no name, and ignores a name for any other point', () => {
    expect(nearWhat('place')).toBe('near you');
    expect(nearWhat('me', 'Edina')).toBe('near you');
  });
});

describe('FROM_LABEL', () => {
  it('names each point the lists can measure from', () => {
    expect(FROM_LABEL).toEqual({ me: 'My location', home: 'Home', center: 'Map center', place: 'Searched place' });
  });
});

describe('rowLabel', () => {
  it('joins distance, lit state and stars', () => {
    expect(rowLabel(row('a', { meters: 644, lit_state: 'lit', like_count: 12 }))).toBe('0.4 mi · Lit tonight · ★ 12');
    expect(rowLabel(row('a', { meters: 644, lit_state: 'dark', like_count: 0 }))).toBe('0.4 mi · Dark tonight · ★ 0');
  });
  it('leaves out the distance when there is none, as on a city page', () => {
    const { meters: _, ...pin } = row('a', { lit_state: 'lit', like_count: 4 });
    expect(rowLabel(pin)).toBe('Lit tonight · ★ 4');
  });
  it('says how many people starred, checked in or commented tonight on a trending row', () => {
    expect(rowLabel({ ...row('a', { meters: 644, lit_state: 'lit', like_count: 9 }), people: 5 })).toBe('0.4 mi · Lit tonight · ★ 9 · 5 people tonight');
    expect(rowLabel({ ...row('a', { meters: 644, like_count: 9 }), people: 1 })).toBe('0.4 mi · ★ 9 · 1 person tonight');
  });
  it('leaves out an unknown lit state', () => {
    expect(rowLabel(row('a', { meters: 644, like_count: 3 }))).toBe('0.4 mi · ★ 3');
  });
  it('says when it was not seen lit yet this season', () => {
    expect(rowLabel(row('a', { meters: 644, like_count: 3, confirmed: false }))).toBe('0.4 mi · Not seen this season · ★ 3');
  });
});

describe('origin', () => {
  const me = { lng: 1, lat: 1 };
  const home = { lng: 2, lat: 2 };
  const center = { lng: 3, lat: 3 };
  const place = { lng: 4, lat: 4 };

  it('picks the browser location first, then the map center, when nothing is chosen', () => {
    expect(origin(null, { me, center })).toEqual({ from: 'me', point: me });
    expect(origin(null, { me: null, center })).toEqual({ from: 'center', point: center });
  });
  it('uses the chosen point when it is known', () => {
    expect(origin('home', { me, home, center })).toEqual({ from: 'home', point: home });
    expect(origin('place', { me, center, place })).toEqual({ from: 'place', point: place });
    expect(origin('center', { me, center })).toEqual({ from: 'center', point: center });
  });
  it('falls back when the chosen point is gone', () => {
    expect(origin('home', { me, home: null, center })).toEqual({ from: 'me', point: me });
    expect(origin('place', { center })).toEqual({ from: 'center', point: center });
  });
  it('is null before the map reports a center', () => {
    expect(origin(null, {})).toBeNull();
  });
});

describe('roundPoint', () => {
  it('rounds to 3 decimals so small pans reuse the lists', () => {
    expect(roundPoint({ lng: -93.20049, lat: 44.97051 })).toEqual({ lng: -93.2, lat: 44.971 });
  });
});

describe('withoutShown', () => {
  it('drops rows the lit list already shows and keeps the order', () => {
    expect(withoutShown([row('a'), row('b'), row('c')], [row('b')]).map((r) => r.id)).toEqual(['a', 'c']);
  });
});

describe('widerThan', () => {
  it('steps to the next distance, and stops at 25 miles', () => {
    expect(widerThan(1)).toBe(3);
    expect(widerThan(10)).toBe(25);
    expect(widerThan(25)).toBeNull();
  });
});

describe('blockedNote', () => {
  it("names the browser's settings on the web and the phone's Settings in the apps", () => {
    expect(blockedNote(true)).toBe('Location is blocked for this site. Turn it on in your browser settings, then tap My location again.');
    expect(blockedNote(false)).toBe("Location is off for Lit & Found. Turn it on in your phone's Settings, then tap My location again.");
  });
});
