export type Season = 'christmas' | 'halloween' | 'easter' | 'july4';
export type Flag = 'lit' | 'top' | 'photos' | 'new' | 'owner';

export type Filters = { season: Season; flags: Flag[]; tags: string[] };

export const NO_FILTERS: Filters = { season: 'christmas', flags: [], tags: [] };

export const SEASONS: { key: Season; label: string }[] = [
  { key: 'christmas', label: 'Christmas' },
  { key: 'halloween', label: 'Halloween' },
  { key: 'easter', label: 'Easter' },
  { key: 'july4', label: 'Fourth of July' },
];

/** The chips in the order they show: the most used first. */
export const CHIPS: { key: Flag | string; label: string; kind: 'flag' | 'tag' }[] = [
  { key: 'lit', label: 'Lit tonight', kind: 'flag' },
  { key: 'top', label: 'Top rated', kind: 'flag' },
  { key: 'drive_by', label: 'Drive-by', kind: 'tag' },
  { key: 'walk_through', label: 'Walk-through', kind: 'tag' },
  { key: 'music_sync', label: 'Synced to music', kind: 'tag' },
  { key: 'photo_spot', label: 'Photo spot', kind: 'tag' },
  { key: 'free', label: 'Free', kind: 'tag' },
  { key: 'ticketed', label: 'Ticketed', kind: 'tag' },
  { key: 'photos', label: 'Has photos', kind: 'flag' },
  { key: 'new', label: 'New this week', kind: 'flag' },
  { key: 'owner', label: 'Owner-listed', kind: 'flag' },
  { key: 'contest', label: 'City contest', kind: 'tag' },
  { key: 'accessible', label: 'Accessible', kind: 'tag' },
];

const FLAGS = CHIPS.filter((x) => x.kind === 'flag').map((x) => x.key as Flag);
const TAG_KEYS = CHIPS.filter((x) => x.kind === 'tag').map((x) => x.key);

// Tags must all match, so a display is never both of a pair; turning one on turns the other off.
const PAIRS: [string, string][] = [['drive_by', 'walk_through'], ['free', 'ticketed']];

function partner(tag: string): string | undefined {
  const pair = PAIRS.find((p) => p.includes(tag));
  return pair?.find((t) => t !== tag);
}

/** Reads the `f=halloween,lit,music_sync` URL value; unknown words are ignored. */
export function parseFilters(raw: unknown): Filters {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string' || !value) return NO_FILTERS;
  const words = new Set(value.split(',').map((w) => w.trim()));
  return {
    season: SEASONS.find((x) => words.has(x.key))?.key ?? 'christmas',
    flags: FLAGS.filter((f) => words.has(f)),
    tags: TAG_KEYS.filter((t, i) => words.has(t) && !TAG_KEYS.slice(0, i).some((u) => words.has(u) && partner(u) === t)),
  };
}

/** The URL value, in one fixed order so the same filters give the same link; '' when nothing is on. */
export function formatFilters(f: Filters): string {
  const words = [
    ...(f.season === 'christmas' ? [] : [f.season]),
    ...FLAGS.filter((x) => f.flags.includes(x)),
    ...TAG_KEYS.filter((x) => f.tags.includes(x)),
  ];
  return words.join(',');
}

export function isOn(f: Filters, key: string): boolean {
  return f.flags.includes(key as Flag) || f.tags.includes(key);
}

export function toggle(f: Filters, key: string): Filters {
  if (FLAGS.includes(key as Flag)) {
    const flag = key as Flag;
    return { ...f, flags: f.flags.includes(flag) ? f.flags.filter((x) => x !== flag) : [...f.flags, flag] };
  }
  if (!TAG_KEYS.includes(key)) return f;
  return { ...f, tags: toggleTag(f.tags, key) };
}

/** Turns a tag on or off; turning one of a pair on turns its partner off, in the filters and on a new display alike. */
export function toggleTag(tags: string[], key: string): string[] {
  if (tags.includes(key)) return tags.filter((x) => x !== key);
  return [...tags.filter((x) => x !== partner(key)), key];
}

/** How many chips are on; a season other than Christmas counts as one. */
export function activeCount(f: Filters): number {
  return f.flags.length + f.tags.length + (f.season === 'christmas' ? 0 : 1);
}

export function seasonLabel(season: Season): string {
  return SEASONS.find((x) => x.key === season)!.label;
}

/** The filter arguments `displays_in_bbox` and `nearby_displays` share. */
export function filterArgs(f: Filters) {
  return {
    p_season: f.season,
    p_tags: TAG_KEYS.filter((t) => f.tags.includes(t)),
    p_lit_only: f.flags.includes('lit'),
    p_photos: f.flags.includes('photos'),
    p_new: f.flags.includes('new'),
    p_owner: f.flags.includes('owner'),
    p_top: f.flags.includes('top'),
  };
}
