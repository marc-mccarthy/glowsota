import type { SupabaseClient } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type { DisplayComment } from '@/lib/types';

/** A new account's handle is made up (`user_` and 12 letters) until the person chooses one. */
export const isMadeUpHandle = (handle: string) => /^user_[0-9a-f]{12}$/.test(handle);

/** How a person is named on screen: their handle, or "A neighbor" while it is made up. */
export const shownName = (handle: string) => (isMadeUpHandle(handle) ? 'A neighbor' : handle);

/** Who wrote a comment: the listing's owner is never named, so a name never leads to a home. */
export const commentAuthor = (c: Pick<DisplayComment, 'handle' | 'by_owner'>) => (c.by_owner || !c.handle ? 'the owner' : shownName(c.handle));

export const profileHref = (handle: string) => `/u/${encodeURIComponent(handle)}`;

export const normalizeHandle = (input: string) => input.trim().toLowerCase();

/** Why a handle cannot be used, or null when it can. */
export function handleProblem(input: string): string | null {
  const h = normalizeHandle(input);
  if (!/^[a-z0-9_]{3,24}$/.test(h)) return 'Use 3 to 24 letters, numbers or _ (no spaces).';
  if (/^user_/.test(h)) return 'Choose a name that does not start with user_.';
  return null;
}

/** A database error on saving a handle, as the person should read it. */
export function handleError(error: { code?: string; message: string }) {
  if (/reserved/.test(error.message)) return 'That name is reserved. Choose another.';
  if (/not allowed/.test(error.message)) return 'That name is not allowed. Choose another.';
  if (error.code === '23505') return 'That name is taken. Try another.';
  if (error.code === '23514') return 'Use 3 to 24 letters, numbers or _ (no spaces).';
  return 'Could not save your name. Check your connection and try again.';
}

export type Thread = DisplayComment & { replies: DisplayComment[] };

/** Comments newest first, each with the owner's replies under it, oldest first. A reply whose
 * comment is hidden (deleted, or from someone the reader blocked) stands on its own. */
export function threadComments(comments: DisplayComment[]): Thread[] {
  const tops = new Set(comments.filter((c) => !c.reply_to).map((c) => c.id));
  const replies = new Map<string, DisplayComment[]>();
  for (const c of comments) {
    if (c.reply_to && tops.has(c.reply_to)) replies.set(c.reply_to, [...(replies.get(c.reply_to) ?? []), c]);
  }
  const byTime = (a: DisplayComment, b: DisplayComment) => a.created_at.localeCompare(b.created_at);
  return comments
    .filter((c) => !c.reply_to || !tops.has(c.reply_to))
    .map((c) => ({ ...c, replies: (replies.get(c.id) ?? []).sort(byTime) }));
}

/** Row level security refuses a comment or follow when the listing's poster or owner blocked you. */
export class Refused extends Error {}
/** The database's answer to a banned account, which says why on its own. */
const CLOSED = 'This account is closed for breaking the rules.';
const refused = (error: { code?: string; message?: string }, what: string) =>
  error.code === '42501' && error.message !== CLOSED ? new Refused(`You cannot ${what}.`) : error;

export const PERSON_REPORTS = [
  { key: 'offensive', label: 'Offensive name or posts' },
  { key: 'spam', label: 'Spam' },
  { key: 'safety', label: 'Safety concern' },
];

export const PHOTO_REPORTS = [
  { key: 'safety', label: "Shows people, a car plate or a home's inside" },
  { key: 'offensive', label: 'Offensive' },
  { key: 'spam', label: 'Spam' },
];

export const COMMENT_REPORTS = [
  { key: 'offensive', label: 'Offensive' },
  { key: 'spam', label: 'Spam' },
  { key: 'safety', label: 'Safety concern' },
];

export const TOUR_REPORTS = [
  { key: 'offensive', label: 'Offensive name' },
  { key: 'spam', label: 'Spam' },
];

/** Reports a photo, a comment, a person or a tour to the moderators. */
export async function reportItem(type: 'photo' | 'comment' | 'user' | 'tour', id: string, reason: string, client: SupabaseClient = supabase) {
  const { error } = await client.rpc('report', { p_target_type: type, p_target_id: id, p_reason: reason });
  if (error) throw new Error(reportProblem(error));
}

function reportProblem(error: { code?: string; message: string }) {
  if (/report limit/.test(error.message)) return 'You have sent 20 reports today. Try again tomorrow.';
  if (error.message === CLOSED) return CLOSED;
  if (error.code === '42501' || /login required/.test(error.message)) return 'Sign in with your email to report.';
  return 'Could not send the report. Check your connection and try again.';
}

/** Follows the display, or stops following it. A follow already there counts as done. */
export async function toggleFollowDisplay(displayId: string, userId: string, following: boolean, client: SupabaseClient = supabase) {
  const { error } = following
    ? await client.from('display_follows').delete().match({ display_id: displayId, user_id: userId })
    : await client.from('display_follows').insert({ display_id: displayId, user_id: userId });
  if (error && error.code !== '23505') throw refused(error, 'follow this display');
}

export async function toggleFollowPerson(personId: string, userId: string, following: boolean, client: SupabaseClient = supabase) {
  const { error } = following
    ? await client.from('user_follows').delete().match({ follower_id: userId, followed_id: personId })
    : await client.from('user_follows').insert({ follower_id: userId, followed_id: personId });
  if (error && error.code !== '23505') throw refused(error, 'follow this person');
}

/** Blocks a person (hiding their displays, photos, comments and tours), or unblocks them. */
export async function setBlocked(personId: string, userId: string, blocked: boolean, client: SupabaseClient = supabase) {
  const { error } = blocked
    ? await client.from('user_blocks').upsert({ blocker_id: userId, blocked_id: personId }, { ignoreDuplicates: true })
    : await client.from('user_blocks').delete().match({ blocker_id: userId, blocked_id: personId });
  if (error) throw error;
}

export async function deleteComment(commentId: string, client: SupabaseClient = supabase) {
  const { error } = await client.from('comments').delete().eq('id', commentId);
  if (error) throw error;
}

export async function addComment(displayId: string, userId: string, body: string, replyTo: string | null = null, client: SupabaseClient = supabase) {
  const { error } = await client.from('comments').insert({ display_id: displayId, user_id: userId, body: body.trim(), reply_to: replyTo });
  if (error && /comment limit reached/.test(error.message)) throw new Error('You can post 30 comments an hour. Try again later.');
  if (error) throw refused(error, 'comment on this listing');
}
