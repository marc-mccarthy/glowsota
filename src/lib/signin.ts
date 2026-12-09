import type { Session, SupabaseClient } from '@supabase/supabase-js';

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
