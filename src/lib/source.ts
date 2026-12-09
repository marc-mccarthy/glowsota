import type { DisplayDetail } from './types';

const GUIDES: Record<string, { name: string; url: string }> = {
  'givemethemike-2026': { name: "GiveMeTheMike's 2026 Minnesota Holiday Lights Guide", url: 'https://givemethemike.com/' },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Origin = Pick<DisplayDetail, 'source' | 'is_demo' | 'owner_listed'>;

/** Where a listing came from, for the display page; demo listings carry their own sample note. */
export function originLine(d: Origin): { text: string; url?: string } | null {
  if (d.is_demo) return null;
  if (d.source) {
    const guide = GUIDES[d.source];
    return guide ? { text: `From ${guide.name}`, url: guide.url } : { text: 'From a public holiday lights guide' };
  }
  return { text: d.owner_listed ? 'Added by the owner' : 'Added by a Lit & Found visitor' };
}

function shortDate(iso: string) {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

/** "Nov 27 to Jan 2" from ISO dates; one-sided when only one is known. */
export function seasonDates(starts: string | null, ends: string | null) {
  if (starts && ends) return `${shortDate(starts)} to ${shortDate(ends)}`;
  if (starts) return `From ${shortDate(starts)}`;
  if (ends) return `Until ${shortDate(ends)}`;
  return null;
}

export function lightsText(n: number | null) {
  if (!n) return null;
  return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} lights`;
}
