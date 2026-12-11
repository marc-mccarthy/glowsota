import type { SupabaseClient } from '@supabase/supabase-js';
import { Platform, Share } from 'react-native';

import { SITE } from '@/lib/outside';
import { supabase } from '@/lib/supabase';
import type { LitState } from '@/lib/types';

function ago(ms: number) {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  return `${Math.floor(min / 60)} h ago`;
}

/** The lit-tonight line on the display panel, with the latest lit check-in. */
export function litLine(state: LitState, lastLitAt: string | null, now = Date.now(), confirmed = true) {
  if (state === 'lit' && lastLitAt) return `Lit tonight · seen ${ago(now - new Date(lastLitAt).getTime())}`;
  if (state === 'lit') return 'Lit tonight';
  if (state === 'dark') return 'Reported dark tonight';
  const lead = confirmed ? 'No check-in tonight' : 'Not seen lit yet this season';
  if (!lastLitAt) return lead;
  const seen = new Date(lastLitAt);
  const otherYear = !confirmed || seen.getFullYear() !== new Date(now).getFullYear();
  const day = seen.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(otherYear && { year: 'numeric' }) });
  return `${lead} · last seen lit ${day}`;
}

export function fmText(station: string | null) {
  const n = station?.trim().replace(/\s*fm$/i, '');
  return n ? `Tune to ${n} FM` : null;
}

export const directionsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;

export const displayLink = (slug: string, origin: string) => `${origin}/d/${encodeURIComponent(slug)}`;

/** The next photo in the full-screen viewer, wrapping at both ends. */
export const stepPhoto = (index: number, delta: number, count: number) => (index + delta + count) % count;

/** The photo a finished drag moves to: +1 on a swipe left of at least 50 px, -1 on a swipe right, 0 otherwise. */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

type ShareNav = {
  share?: (data: { title: string; url: string }) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
};

/** Where shared links open: the page's own site on the web, the public site in the apps. */
export const siteOrigin = (os = Platform.OS) => (os === 'web' ? globalThis.location.origin : SITE);

/** The share sheet: the browser's on the web, the phone's in the apps. */
export function shareNav(os = Platform.OS): ShareNav {
  if (os === 'web') return navigator;
  return { share: async ({ title, url }) => void (await Share.share({ title, message: url, url })) };
}

/** Opens the share sheet, or copies the link where the browser has none. */
export async function shareLink(item: { title: string; url: string }, nav: ShareNav): Promise<'shared' | 'copied' | 'cancelled'> {
  if (nav.share) {
    try {
      await nav.share(item);
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  try {
    if (!nav.clipboard) throw new Error('no clipboard');
    await nav.clipboard.writeText(item.url);
    return 'copied';
  } catch {
    throw new Error(`Could not share. The link is ${item.url}`);
  }
}

/** Saves the display, or removes the save. A save already there counts as done. */
export async function toggleSave(displayId: string, userId: string, saved: boolean, client: SupabaseClient = supabase) {
  const { error } = saved
    ? await client.from('saves').delete().match({ display_id: displayId, user_id: userId })
    : await client.from('saves').insert({ display_id: displayId, user_id: userId });
  if (error && error.code !== '23505') throw error;
}

export type NoteSpot = 'actions' | 'owner' | 'tonight' | 'hours' | 'times' | 'photo' | 'checkin' | 'follow' | 'comment' | `comment-${string}` | `reply-${string}` | 'claim' | 'report';

/** Where the display panel shows an action's message: next to the button that was tapped. */
export function noteSpot(action: string): NoteSpot {
  if (action === 'lit' || action === 'dark') return 'checkin';
  if (action === 'on' || action === 'off') return 'tonight';
  if (action === 'remove') return 'owner';
  if (action.startsWith('reply-')) return action as NoteSpot;
  if (action === 'photo-report') return 'photo';
  const onComment = /^(?:delete|block|report)-(.+)$/.exec(action);
  if (onComment) return `comment-${onComment[1]}`;
  if (action === 'hours' || action === 'times' || action === 'comment' || action === 'photo' || action === 'follow' || action === 'claim' || action === 'report') return action;
  return 'actions';
}

/** A message about a comment that is gone (deleted, or its author blocked) shows under the Post row instead. */
export function commentNoteSpot(spot: NoteSpot, commentIds: string[]): NoteSpot {
  const id = /^(?:comment|reply)-(.+)$/.exec(spot)?.[1] ?? null;
  return id !== null && !commentIds.includes(id) ? 'comment' : spot;
}
