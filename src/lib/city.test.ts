import { awardLine, cityHref, cityName, cityLine, citySlug, cityTitle, cityView, isCityPath } from './city';

describe('citySlug', () => {
  it('matches the database: no state suffix, lower case, dashes between words', () => {
    expect(citySlug('Blaine')).toBe('blaine');
    expect(citySlug('Hudson, WI')).toBe('hudson');
    expect(citySlug('St. Paul')).toBe('st-paul');
    expect(citySlug('  White Bear Lake ')).toBe('white-bear-lake');
  });
  it('drops accents and reads Saint as St, so one town has one page', () => {
    expect(citySlug('Lindström')).toBe('lindstrom');
    expect(citySlug('Saint Paul')).toBe('st-paul');
    expect(citySlug('Saint Louis Park')).toBe('st-louis-park');
    expect(citySlug('Saintville')).toBe('saintville');
    expect(citySlug('Lake Saint')).toBe('lake-st');
  });
  it('gives null when nothing is left', () => {
    expect(citySlug(' , ')).toBeNull();
  });
});

describe('cityName', () => {
  it('drops the state the guide adds to places outside Minnesota', () => {
    expect(cityName('Hudson, WI')).toBe('Hudson');
    expect(cityName('Blaine')).toBe('Blaine');
    expect(cityName('Hudson,WI')).toBe('Hudson');
    expect(cityName(' Hudson, WI ')).toBe('Hudson');
  });
  it('keeps a comma that is not before a state at the end', () => {
    expect(cityName('Minneapolis, Lake Street')).toBe('Minneapolis, Lake Street');
  });
});

describe('cityHref', () => {
  it('links the state in lower case and the city slug', () => {
    expect(cityHref('MN', 'white-bear-lake')).toBe('/mn/white-bear-lake');
  });
  it('gives null without a state or city', () => {
    expect(cityHref(null, 'blaine')).toBeNull();
    expect(cityHref('MN', null)).toBeNull();
  });
});

describe('isCityPath', () => {
  it('takes a two-letter state and a slug', () => {
    expect(isCityPath('mn', 'blaine')).toBe(true);
    expect(isCityPath('MN', 'Blaine')).toBe(true);
  });
  it('refuses anything else, so a stray path is a not-found page', () => {
    expect(isCityPath('minnesota', 'blaine')).toBe(false);
    expect(isCityPath('mn', '')).toBe(false);
    expect(isCityPath('mn', '--')).toBe(false);
    expect(isCityPath(undefined, 'blaine')).toBe(false);
    expect(isCityPath('xx', 'anything')).toBe(false);
    expect(isCityPath('mn', 42)).toBe(false);
  });
});

describe('cityTitle and cityLine', () => {
  it('names the page the way people search for it', () => {
    expect(cityTitle('Blaine', 'MN')).toBe('Christmas lights in Blaine, MN');
  });
  it('counts displays and lit ones, in the singular for one', () => {
    expect(cityLine({ display_count: 42, lit_tonight: 12, contest_count: 0 })).toBe('42 displays · 12 lit tonight');
    expect(cityLine({ display_count: 1, lit_tonight: 0, contest_count: 0 })).toBe('1 display');
  });
  it('counts city contest entries', () => {
    expect(cityLine({ display_count: 42, lit_tonight: 0, contest_count: 1 })).toBe('42 displays · 1 city contest entry');
    expect(cityLine({ display_count: 42, lit_tonight: 2, contest_count: 3 })).toBe('42 displays · 2 lit tonight · 3 city contest entries');
  });
});

describe('awardLine', () => {
  it('names the street and its displays', () => {
    expect(awardLine({ name: 'Star Ave', display_count: 7, lit_tonight: 3 }, 'Blaine')).toBe('Star Ave · 7 displays · 3 lit tonight');
  });
  it('says "A street in" when the street has no name', () => {
    expect(awardLine({ name: null, display_count: 3, lit_tonight: 0 }, 'Blaine')).toBe('A street in Blaine · 3 displays');
  });
});

describe('cityView', () => {
  it('centers on the displays and zooms so they fit a phone screen', () => {
    expect(cityView([-93.3, 45.1, -93.1, 45.2])).toEqual({ lng: -93.2, lat: 45.15, zoom: 11 });
  });
  it('keeps a one-display city at street level and a huge one at city level', () => {
    expect(cityView([-93.2, 45.1, -93.2, 45.1]).zoom).toBe(15);
    expect(cityView([-95, 44, -92, 46]).zoom).toBe(10);
  });
  it('fits whichever span is wider, east to west or north to south', () => {
    expect(cityView([-93.06, 45, -93, 45])).toEqual({ lng: -93.03, lat: 45, zoom: 12 });
    expect(cityView([-93, 45, -93, 45.04])).toEqual({ lng: -93, lat: 45.02, zoom: 12 });
  });
});
