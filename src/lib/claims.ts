import type { SupabaseClient } from '@supabase/supabase-js';

import type { DisplayDetail } from './types';

/** The database's limit on an owner's hours (`0022_owner_claims.sql`). */
export const HOURS_MAX = 100;

const ERRORS: Record<string, string> = {
  'This listing cannot be claimed': 'This listing already has an owner, or is not on the map yet. If it is your home, choose Report this listing, then This is my home, remove it.',
  'claim limit reached: 3 per day': 'You can send 3 claims a day. Try again tomorrow.',
};

export const claimError = (message: string) => ERRORS[message] ?? message;

type ClaimFields = Pick<DisplayDetail, 'status' | 'owner_listed' | 'owner' | 'claim' | 'claimable'>;

/** Whether the caller may claim this listing, and what to tell them about their last claim. */
export function claimState(d: ClaimFields): { canClaim: boolean; text: string | null } {
  const open = d.status === 'live' && !d.owner_listed && !d.owner && d.claimable;
  if (open && d.claim === 'pending') return { canClaim: false, text: 'Your claim is waiting for review. We check claims within 24 hours.' };
  if (open && d.claim === 'rejected') return { canClaim: true, text: 'Your last claim was not approved. You can send a new one with a clearer photo.' };
  return { canClaim: open, text: null };
}

async function call<T>(db: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(claimError(error.message));
  return data as T;
}

/** The caller's code for this listing, which their claim photo must show. */
export const claimCode = (db: SupabaseClient, displayId: string) => call<string>(db, 'claim_code', { p_display: displayId });

/** Sends a claim with the photo the person just put in the private claims bucket. */
export const claimListing = (db: SupabaseClient, displayId: string, photoPath: string, note: string) =>
  call<number>(db, 'request_claim', { p_display: displayId, p_photo_path: photoPath, p_note: note.trim() || null });

/** The owner takes the listing off the map at once; a moderator then removes it for good. */
export async function removeMyListing(db: SupabaseClient, displayId: string) {
  await call<null>(db, 'remove_my_listing', { p_display: displayId });
  return 'Done: your listing is off the map. We remove it for good, with its photos, within 24 hours.';
}

export const tonightMessage = (on: boolean) =>
  on ? 'Marked on tonight. Visitors see it as lit.' : 'Marked off tonight. Visitors see it as dark.';

/** The owner's nightly switch. */
export async function switchTonight(db: SupabaseClient, displayId: string, on: boolean) {
  await call<string>(db, 'set_display_tonight', { p_display: displayId, p_on: on });
  return tonightMessage(on);
}

export const hoursProblem = (hours: string) =>
  hours.trim().length > HOURS_MAX ? `Keep the hours under ${HOURS_MAX} letters.` : null;

export async function setHours(db: SupabaseClient, displayId: string, hours: string) {
  const problem = hoursProblem(hours);
  if (problem) throw new Error(problem);
  const saved = await call<string | null>(db, 'set_display_hours', { p_display: displayId, p_hours: hours.trim() });
  return saved ? 'Hours saved.' : 'Hours cleared.';
}

export async function setLightsTimes(db: SupabaseClient, displayId: string, on: string | null, off: string | null) {
  await call<null>(db, 'set_lights_times', { p_display: displayId, p_on: on, p_off: off });
  return 'Times saved.';
}
