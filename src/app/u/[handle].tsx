import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, Link, router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { Alerts } from '@/components/Alerts';
import { Button } from '@/components/Button';
import { DeleteAccount } from '@/components/DeleteAccount';
import { DisplayRow, MyLists } from '@/components/MyLists';
import { loginHref } from '@/lib/next';
import { signOut } from '@/lib/push';
import { pushDevice, pushSupported } from '@/lib/pushDevice';
import {
  handleError, handleProblem, isMadeUpHandle, normalizeHandle, PERSON_REPORTS, profileHref, Refused, reportItem, setBlocked,
  shownName, toggleFollowPerson,
} from '@/lib/social';
import { starText } from '@/lib/stars';
import { configured, hasEmail, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { stopCount } from '@/lib/tours';
import type { Profile } from '@/lib/types';
import { useTabTitle } from '@/lib/tabTitle';

function useProfile(handle: string | undefined, userId: string | null) {
  return useQuery({
    queryKey: ['profile', handle, userId],
    enabled: configured && !!handle,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('profile_detail', { p_handle: handle });
      if (error) throw error;
      return data as Profile | null;
    },
  });
}

/** Choosing the name neighbors see on comments, tours and this page. */
function NameForm({ profile }: { profile: Profile }) {
  const qc = useQueryClient();
  const [name, setName] = useState(isMadeUpHandle(profile.handle) ? '' : profile.handle);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const problem = handleProblem(name);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const handle = normalizeHandle(name);
    const { error: e } = await supabase.from('profiles').update({ handle }).eq('id', profile.id);
    setBusy(false);
    if (e) return setError(handleError(e));
    await qc.invalidateQueries();
    router.replace(profileHref(handle) as Href);
  };
  return (
    <View style={s.card}>
      <Text style={s.text}>{isMadeUpHandle(profile.handle) ? 'Choose the name neighbors see on your comments and tours.' : 'Your name on comments and tours'}</Text>
      <View style={s.row}>
        <TextInput
          style={[s.input, { flex: 1, minWidth: 180 }]}
          accessibilityLabel="Your name"
          placeholder="snow_family"
          placeholderTextColor={c.dim}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={24}
          value={name}
          onChangeText={setName}
          onSubmitEditing={save}
        />
        <Button title="Save name" busy={busy} disabled={!name.trim() || normalizeHandle(name) === profile.handle} onPress={save} />
      </View>
      <Text style={s.dim}>3 to 24 letters, numbers or _. Do not use your real name or address.</Text>
      {error && <Text style={s.error} role="alert">{error}</Text>}
    </View>
  );
}

export default function ProfileScreen() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const session = useSession();
  const qc = useQueryClient();
  const userId = hasEmail(session) ? session.user.id : null;
  const q = useProfile(handle, session?.user.id ?? null);
  const p = q.data;
  useTabTitle(p ? (p.mine ? 'Your profile' : shownName(p.handle)) : 'Profile');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const returnTo = profileHref(handle ?? '');

  async function run(name: string, fn: () => Promise<string | void>) {
    if (!userId) return router.push(loginHref(returnTo) as Href);
    setBusy(name);
    setNote(null);
    try {
      setNote((await fn()) ?? null);
      await qc.invalidateQueries();
    } catch (e) {
      setNote(e instanceof Refused ? e.message : 'Something went wrong. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  }

  if (session === undefined || q.isLoading) {
    return <View style={[s.screen, s.pad]}><ActivityIndicator color={c.glow} /></View>;
  }
  if (q.isError) {
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.error} role="alert">Could not load this profile. Check your connection.</Text>
        <Button title="Try again" onPress={() => q.refetch()} />
      </View>
    );
  }
  if (!p) {
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.text}>No one has this name. They may have changed it.</Text>
        <Button title="Back to the map" onPress={() => router.replace('/')} />
      </View>
    );
  }

  const name = p.mine ? 'Your profile' : shownName(p.handle);
  const joined = new Date(p.joined).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={s.screen} contentContainerStyle={[s.pad, { gap: 20 }]} testID="profile-page">
      <Stack.Screen options={{ title: name }} />
      <View style={{ gap: 4 }}>
        <Text role="heading" style={s.h1}>{p.mine ? shownName(p.handle) : name}</Text>
        <Text style={s.dim}>On Lit & Found since {joined}</Text>
      </View>

      {p.mine && userId && <NameForm profile={p} />}
      {!p.mine && !p.blocked && (
        <View style={s.row}>
          <Button
            title={p.following ? 'Following' : 'Follow'}
            label={p.following ? `Following ${name}. Tap to stop.` : `Follow ${name}`}
            pressed={p.following}
            ghost={p.following}
            busy={busy === 'follow'}
            onPress={() => run('follow', () => toggleFollowPerson(p.id, userId!, p.following))}
          />
          <Button
            title="Block"
            label={`Block ${name}`}
            ghost
            busy={busy === 'block'}
            onPress={() => run('block', async () => {
              await setBlocked(p.id, userId!, true);
              return `Blocked ${name}. You will no longer see their displays, photos, comments or tours.`;
            })}
          />
        </View>
      )}
      {!p.mine && p.blocked && (
        <View style={s.card}>
          <Text style={s.text}>You blocked {name}. Their displays, photos, comments and tours are hidden from you.</Text>
          <Button title="Unblock" ghost busy={busy === 'block'} onPress={() => run('block', () => setBlocked(p.id, userId!, false))} />
        </View>
      )}
      {!p.mine && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Report ${name}`}
          aria-expanded={reporting}
          onPress={() => (userId ? setReporting((v) => !v) : router.push(loginHref(returnTo) as Href))}
          style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Report</Text>
        </Pressable>
      )}
      {reporting && (
        <View style={s.card}>
          {PERSON_REPORTS.map((r) => (
            <Button key={r.key} title={r.label} ghost busy={busy === 'report'} onPress={() => run('report', async () => {
              await reportItem('user', p.id, r.key);
              setReporting(false);
              return 'Thanks: we review reports within 24 hours.';
            })} />
          ))}
        </View>
      )}
      {/* Stays on the page, so a note put inside it is read out. */}
      <View role="status">{note ? <Text style={[s.card, s.text]}>{note}</Text> : null}</View>

      {!p.blocked && (
        <View style={{ gap: 6 }}>
          <Text role="heading" style={s.h2}>Lights {p.mine ? 'you' : 'they'} posted</Text>
          {p.displays.length ? p.displays.map((d) => (
            <DisplayRow key={d.slug} d={d} line={d.status === 'live' ? `${d.city} · ${starText(d.like_count)}` : `${d.city} · Waiting for review`} />
          )) : <Text style={s.dim}>{p.mine ? 'Nothing yet.' : 'No lights posted yet.'}</Text>}
          {p.mine && <Link href="/add" style={[s.text, { fontWeight: '600', minHeight: 44, paddingVertical: 10 }]}>+ Add lights</Link>}
        </View>
      )}
      {!p.blocked && (
        <View style={{ gap: 6 }}>
          <Text role="heading" style={s.h2}>Tours</Text>
          {p.tours.length ? p.tours.map((t) => (
            <Link key={t.id} href={`/tour/${t.id}` as Href} style={{ minHeight: 44, paddingVertical: 6 }}>
              <Text style={[s.text, { fontWeight: '600' }]}>{t.name}</Text>
              <Text style={s.dim}>{` · ${stopCount(t.stops)} · ${starText(t.star_count)}`}</Text>
            </Link>
          )) : <Text style={s.dim}>{p.mine ? 'Plan a lights route on the map and save it as a tour.' : 'No tours yet.'}</Text>}
        </View>
      )}

      {p.mine && userId && <MyLists userId={userId} />}
      {p.mine && userId && pushSupported && <Alerts userId={userId} />}
      {p.mine && <Button title="Sign out" ghost onPress={() => signOut(pushDevice).then(() => router.replace('/'))} />}
      {p.mine && userId && <DeleteAccount userId={userId} />}
    </ScrollView>
  );
}
