import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import { captchaToken } from '@/lib/turnstile';

export const starText = (count: number) => `★ ${count}`;

/** What a screen reader says for the star button; whether it is pressed is said separately. */
export function starLabel(count: number) {
  return `Star, ${count} ${count === 1 ? 'star' : 'stars'}`;
}

const PLAIN: Record<string, string> = {
  captcha_failed: 'The robot check did not go through. Please try again.',
  over_request_rate_limit: 'Too many tries from this network. Please wait a few minutes.',
};

let signingIn: Promise<Session | null> | null = null;

async function signInVisitor(client: SupabaseClient, token: () => Promise<string | undefined>) {
  const { data, error } = await client.auth.signInAnonymously({ options: { captchaToken: await token() } });
  if (error?.code === 'anonymous_provider_disabled') return null;
  if (error) throw error.code && PLAIN[error.code] ? new Error(PLAIN[error.code]) : error;
  return data.session;
}

/**
 * The session to star or check in with. A visitor without one is signed in anonymously, so a star
 * needs no email. Null means anonymous sign-in is switched off, and the visitor must use email.
 * Taps that arrive while a sign-in runs share it, so one visitor never becomes two accounts.
 */
export async function visitorSession(
  client: SupabaseClient = supabase,
  token: () => Promise<string | undefined> = captchaToken,
): Promise<Session | null> {
  const current = await client.auth.getSession();
  if (current.data.session) return current.data.session;
  signingIn ??= signInVisitor(client, token).finally(() => (signingIn = null));
  return signingIn;
}

/** Adds the person's star, or takes it back when they already starred. A star already there counts as done. */
export async function toggleStar(displayId: string, userId: string, starred: boolean, client: SupabaseClient = supabase) {
  const { error } = starred
    ? await client.from('likes').delete().match({ display_id: displayId, user_id: userId })
    : await client.from('likes').insert({ display_id: displayId, user_id: userId });
  if (error && error.code !== '23505') throw error;
}
