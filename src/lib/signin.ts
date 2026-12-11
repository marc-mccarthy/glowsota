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

/** The session tokens, or the error, an opened sign-in link carries after `#`; null for any other link. */
export function linkSession(url: string): { access_token: string; refresh_token: string } | { error: string } | null {
  const hash = url.indexOf('#');
  if (hash < 0) return null;
  const p = new URLSearchParams(url.slice(hash + 1));
  const access_token = p.get('access_token');
  const refresh_token = p.get('refresh_token');
  if (access_token && refresh_token) return { access_token, refresh_token };
  const error = p.get('error_description') ?? p.get('error');
  return error ? { error } : null;
}

/** In the apps, signs in from a sign-in link that opened the app (the web reads it through the Supabase client). */
export function useSignInLinks(client: SupabaseClient = supabase) {
  const url = Linking.useLinkingURL();
  useEffect(() => {
    if (Platform.OS === 'web' || !url) return;
    const found = linkSession(url);
    if (!found) return;
    if ('error' in found) {
      Alert.alert('Could not sign in', `${found.error}. Ask for a new sign-in link.`);
      return;
    }
    client.auth.setSession(found).then(({ error }) => {
      if (error) Alert.alert('Could not sign in', `${error.message}. Ask for a new sign-in link.`);
    });
  }, [url, client]);
}
