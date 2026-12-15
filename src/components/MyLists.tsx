import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { type Href, Link } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, type HostInstance, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { RemoveHome, useHome } from '@/components/NearList';
import { litLine } from '@/lib/display';
import { moveFocus } from '@/lib/focus';
import { profileHref, setBlocked, shownName } from '@/lib/social';
import { photoUrl, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import type { ListedDisplay, MySocial, Person } from '@/lib/types';

/** A display in a profile list: thumbnail, title and a short second line. */
export function DisplayRow({ d, line }: { d: Pick<ListedDisplay, 'slug' | 'title' | 'thumb'>; line: string }) {
  return (
    <Link href={`/d/${encodeURIComponent(d.slug)}` as Href} style={{ minHeight: 44, paddingVertical: 4 }}>
      <View style={[s.row, { flexWrap: 'nowrap' }]}>
        {d.thumb ? (
          <Image source={{ uri: photoUrl(d.thumb) }} style={{ width: 48, height: 48, borderRadius: 8 }} accessibilityLabel={`Photo of ${d.title}`} />
        ) : (
          <View style={{ width: 48, height: 48, borderRadius: 8, backgroundColor: c.line }} />
        )}
        <View style={{ flex: 1 }}>
          <Text style={[s.text, { fontWeight: '600' }]} numberOfLines={1}>{d.title}</Text>
          <Text style={s.dim} numberOfLines={1}>{line}</Text>
        </View>
      </View>
    </Link>
  );
}

function Section({ title, empty, children, count }: { title: string; empty: string; count: number; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text role="heading" style={s.h2}>{title}</Text>
      {count ? children : <Text style={s.dim}>{empty}</Text>}
    </View>
  );
}

const listed = (d: ListedDisplay) => `${d.city} · ${litLine(d.lit_state, null)}`;

/** The private half of your own profile: saves, follows, home and the people you blocked. */
export function MyLists({ userId }: { userId: string }) {
  const session = useSession();
  const qc = useQueryClient();
  const home = useHome(userId);
  const homeBox = useRef<HostInstance>(null);
  const [homeNote, setHomeNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['my-social', userId],
    queryFn: async () => {
      const { data, error: e } = await supabase.rpc('my_social');
      if (e) throw e;
      return data as MySocial;
    },
  });

  const unblock = async (p: Person) => {
    setBusy(p.id);
    setError(null);
    try {
      await setBlocked(p.id, session!.user.id, false);
      await qc.invalidateQueries();
    } catch {
      setError(`Could not unblock ${shownName(p.handle)}. Try again.`);
    } finally {
      setBusy(null);
    }
  };

  if (q.isLoading) return <ActivityIndicator color={c.glow} />;
  if (q.isError || !q.data) {
    return (
      <View style={{ gap: 8 }}>
        <Text style={s.error} role="alert">Could not load your saves and follows.</Text>
        <Button title="Try again" ghost onPress={() => q.refetch()} />
      </View>
    );
  }
  const m = q.data;
  return (
    <View style={{ gap: 20 }}>
      <Section title="Saved" count={m.saved.length} empty="Nothing saved yet. Tap Save on a display to keep it here.">
        {m.saved.map((d) => <DisplayRow key={d.slug} d={d} line={listed(d)} />)}
      </Section>
      <Section title="Displays you follow" count={m.following.length} empty="Follow a display to keep up with it here.">
        {m.following.map((d) => <DisplayRow key={d.slug} d={d} line={listed(d)} />)}
      </Section>
      <Section title="Neighbors you follow" count={m.people.length} empty="Follow a neighbor from their profile to see their lights here.">
        {m.people.map((p) => (
          <Link key={p.id} href={profileHref(p.handle) as Href} style={[s.text, { fontWeight: '600', minHeight: 44, paddingVertical: 10 }]}>{shownName(p.handle)}</Link>
        ))}
      </Section>
      <Section title="Home" count={1} empty="">
        {/* Remove my home leaves with the home, so focus moves to the section that says what happened. */}
        <View ref={homeBox} tabIndex={-1} testID="my-home" style={{ gap: 4 }}>
          {home.isLoading ? <ActivityIndicator color={c.glow} />
            : home.isError ? <Text style={s.error} role="alert">Could not load your home.</Text>
            : home.data ? (
              <View style={{ gap: 4 }}>
                <Text style={s.text}>Your home is saved. Only you can see it.</Text>
                <RemoveHome onRemoved={() => { setHomeNote('Removed your home.'); moveFocus(homeBox.current); }} />
              </View>
            ) : <Text style={s.dim}>No home saved. On the map, choose From: Home to save it.</Text>}
          <View role="status">{homeNote && !home.data ? <Text style={s.dim}>{homeNote}</Text> : null}</View>
        </View>
      </Section>
      <Section title="People you blocked" count={m.blocked.length} empty="You have not blocked anyone.">
        {m.blocked.map((p) => (
          <View key={p.id} style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.text}>{shownName(p.handle)}</Text>
            <Button title="Unblock" label={`Unblock ${shownName(p.handle)}`} ghost busy={busy === p.id} onPress={() => unblock(p)} />
          </View>
        ))}
      </Section>
      {error && <Text style={s.error} role="alert">{error}</Text>}
    </View>
  );
}
