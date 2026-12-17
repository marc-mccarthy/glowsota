import { type Href, Link, Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { safeNext } from '@/lib/next';
import { signOut } from '@/lib/push';
import { pushDevice } from '@/lib/pushDevice';
import { sendSignInLink, signInRedirect } from '@/lib/signin';
import { hasEmail, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { useTabTitle } from '@/lib/tabTitle';

export default function Login() {
  useTabTitle('Sign in');
  const session = useSession();
  const params = useLocalSearchParams<{ next?: string }>();
  const next = safeNext(params.next);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await sendSignInLink(email.trim(), signInRedirect(next), session);
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (hasEmail(session) && params.next) return <Redirect href={next as Href} />;
  if (hasEmail(session)) {
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.text}>Signed in as {session.user.email}</Text>
        <Button title="Add a display" onPress={() => router.replace('/add')} />
        <Button title="Sign out" ghost onPress={() => signOut(pushDevice)} />
      </View>
    );
  }
  return (
    <View style={[s.screen, s.pad]}>
      <Text style={s.h1}>Sign in to post</Text>
      <Text style={s.dim}>Browsing, stars and check-ins need no account. To add lights, photos or comments, we email you a sign-in link. No password.</Text>
      {sent ? (
        <Text style={s.text}>Check {email.trim()} for your sign-in link, then come back to this tab.</Text>
      ) : (
        <>
          {/* Shown above the box, as a placeholder vanishes once someone types; the box carries the same name. */}
          <View style={{ gap: 4 }}>
            <Text aria-hidden style={[s.text, { fontWeight: '600' }]}>Your email</Text>
            <TextInput accessibilityLabel="Your email" style={s.input} placeholder="you@example.com" placeholderTextColor={c.dim} autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} onSubmitEditing={send} />
          </View>
          {error && <Text style={s.error} role="alert">{error}</Text>}
          <Button title="Email me a link" busy={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onPress={send} />
          <Text style={s.dim}>By signing in you agree to the <Link href="/about" style={s.link}>rules</Link>. You must be 13 or older.</Text>
        </>
      )}
    </View>
  );
}
