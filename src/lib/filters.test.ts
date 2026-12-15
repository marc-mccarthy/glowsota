import { activeCount, filterArgs, formatFilters, isOn, NO_FILTERS, parseFilters, seasonLabel, toggle, toggleTag } from './filters';

describe('filters in the URL', () => {
  it('reads seasons, flags and tags, and ignores unknown words', () => {
    expect(parseFilters('halloween,lit,music_sync,nope,top')).toEqual({ season: 'halloween', flags: ['lit', 'top'], tags: ['music_sync'] });
  });

  it('knows the photo spot tag, which date night favors', () => {
    expect(parseFilters('photo_spot,walk_through')).toEqual({ ...NO_FILTERS, tags: ['walk_through', 'photo_spot'] });
  });

  it('gives no filters for a missing, empty or odd value', () => {
    expect(parseFilters(undefined)).toEqual(NO_FILTERS);
    expect(parseFilters('')).toEqual(NO_FILTERS);
    expect(parseFilters(42)).toEqual(NO_FILTERS);
    expect(parseFilters(['free'])).toEqual({ ...NO_FILTERS, tags: ['free'] });
  });

  it('writes one fixed order, leaves Christmas out, and reads back the same', () => {
    const f = { season: 'easter' as const, flags: ['owner' as const, 'lit' as const], tags: ['free', 'contest'] };
    expect(formatFilters(f)).toBe('easter,lit,owner,free,contest');
    expect(parseFilters(formatFilters(f))).toEqual({ season: 'easter', flags: ['lit', 'owner'], tags: ['free', 'contest'] });
    expect(formatFilters(NO_FILTERS)).toBe('');
  });
});

describe('chips', () => {
  it('toggles flags and tags on and off', () => {
    const on = toggle(toggle(NO_FILTERS, 'lit'), 'drive_by');
    expect(isOn(on, 'lit') && isOn(on, 'drive_by')).toBe(true);
    const off = toggle(toggle(on, 'lit'), 'drive_by');
    expect(off).toEqual(NO_FILTERS);
  });

  it('keeps one of drive-by and walk-through, and one of free and ticketed', () => {
    const f = toggle(toggle(NO_FILTERS, 'free'), 'drive_by');
    expect(toggle(toggle(f, 'ticketed'), 'walk_through').tags).toEqual(['ticketed', 'walk_through']);
    expect(parseFilters('free,ticketed,walk_through,drive_by').tags).toEqual(['drive_by', 'free']);
  });

  it('toggles a tag in a plain list, as the add form keeps it, with the same pairs', () => {
    expect(toggleTag(['drive_by', 'free'], 'ticketed')).toEqual(['drive_by', 'ticketed']);
    expect(toggleTag(['drive_by', 'ticketed'], 'walk_through')).toEqual(['ticketed', 'walk_through']);
    expect(toggleTag(['walk_through', 'music_sync'], 'walk_through')).toEqual(['music_sync']);
    expect(toggleTag(['free'], 'accessible')).toEqual(['free', 'accessible']);
  });

  it('ignores a key that is not a chip', () => {
    expect(toggle(NO_FILTERS, 'christmas')).toBe(NO_FILTERS);
  });

  it('counts chips that are on, and a season other than Christmas', () => {
    expect(activeCount(NO_FILTERS)).toBe(0);
    expect(activeCount({ season: 'july4', flags: ['top'], tags: ['free'] })).toBe(3);
    expect(seasonLabel('july4')).toBe('Fourth of July');
  });
});

describe('query arguments', () => {
  it('maps every filter to the database call', () => {
    expect(filterArgs({ season: 'halloween', flags: ['lit', 'photos', 'new', 'owner', 'top'], tags: ['contest', 'free'] })).toEqual({
      p_season: 'halloween', p_tags: ['free', 'contest'], p_lit_only: true, p_photos: true, p_new: true, p_owner: true, p_top: true,
    });
    expect(filterArgs(NO_FILTERS)).toEqual({
      p_season: 'christmas', p_tags: [], p_lit_only: false, p_photos: false, p_new: false, p_owner: false, p_top: false,
    });
  });
});
