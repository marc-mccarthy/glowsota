import type { Session, SupabaseClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { useEffect } from 'react';
import { Alert, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';
import { captchaToken } from '@/lib/turnstile';

/**
 * Emails a sign-in link. A guest (anonymous) visitor gets the email added to their own account, so
 * their stars stay theirs. When the email already has an account, the link signs in to it and the
 * guest's stars are dropped once it is sent, so one person never stars a display twice.
 */
export async function sendSignInLink(
  email: string,
  redirectTo: string | undefined,
  session: Session | null | undefined,
  client: SupabaseClient = supabase,
  token: () => Promise<string | undefined> = captchaToken,
) {
  const guest = session?.user.is_anonymous ? session.user.id : null;
  if (guest) {
    const linked = await client.auth.updateUser({ email }, { emailRedirectTo: redirectTo });
    if (!linked.error) return;
    if (linked.error.code !== 'email_exists') throw linked.error;
  }
  const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo, captchaToken: await token() } });
  if (error) throw error;
  if (guest) {
    const dropped = await client.from('likes').delete().eq('user_id', guest);
    if (dropped.error) throw dropped.error;
  }
}

/** Where the emailed link returns to: the page on the web, the app's own scheme in the apps. */
export function signInRedirect(next: string) {
  return Platform.OS === 'web' ? window.location.origin + next : Linking.createURL(next);
}

/**
 * The one-time code, or the error, an opened sign-in link carries; null for any other link. Session tokens in a
 * link are never read: anyone can make a link that carries their own.
 */
export function linkCode(url: string): { code: string } | { error: string } | null {
  const hash = url.indexOf('#');
  const before = hash < 0 ? url : url.slice(0, hash);
  const ask = before.indexOf('?');
  const query = new URLSearchParams(ask < 0 ? '' : before.slice(ask + 1));
  const code = query.get('code');
  if (code) return { code };
  const fragment = new URLSearchParams(hash < 0 ? '' : url.slice(hash + 1));
  const error = query.get('error_description') ?? query.get('error') ?? fragment.get('error_description') ?? fragment.get('error');
  return error ? { error } : null;
}

let handled: string | null = null;

/**
 * Signs in from a sign-in link that opened the app, and gives the message to show when it could not. The code works
 * only on the phone that asked for the link (PKCE), so a link from anyone else signs no one in.
 */
export async function signInFromLink(url: string, client: SupabaseClient = supabase): Promise<string | null> {
  const found = linkCode(url);
  if (!found || url === handled) return null;
  handled = url;
  if ('error' in found) return `${found.error}. Ask for a new sign-in link.`;
  const { error } = await client.auth.exchangeCodeForSession(found.code);
  return error ? 'Open the link on the phone that asked for it, or ask for a new sign-in link.' : null;
}

/** In the apps, signs in from a sign-in link that opened the app (the web reads it through the Supabase client). */
export function useSignInLinks(client: SupabaseClient = supabase) {
  const url = Linking.useLinkingURL();
  useEffect(() => {
    if (Platform.OS === 'web' || !url) return;
    void signInFromLink(url, client).then((problem) => {
      if (problem) Alert.alert('Could not sign in', problem);
    });
  }, [url, client]);
}
