import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';

export const configured = Boolean(url && key);

/** The apps sign in with a one-time code only the phone that asked can redeem (PKCE); the web keeps its link. */
export const authFlow = (os: string) => (os === 'web' ? 'implicit' : 'pkce');

export const supabase = createClient(url || 'http://localhost:54321', key || 'missing-key', {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
    flowType: authFlow(Platform.OS),
  },
});

/** Current login session; undefined while loading, null when signed out. */
export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

/** Signed in with email. Anonymous visitors may only star and check in. */
export function hasEmail(session: Session | null | undefined): session is Session {
  return !!session && !session.user.is_anonymous;
}

export function photoUrl(path: string | null | undefined) {
  if (!path) return undefined;
  return supabase.storage.from('photos').getPublicUrl(path).data.publicUrl;
}
