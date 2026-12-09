import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import * as Location from 'expo-location';
import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { loginHref } from '@/lib/next';
import { starLabel, starText, toggleStar, visitorSession } from '@/lib/stars';
import { hasEmail, photoUrl, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { TAGS, type DisplayDetail } from '@/lib/types';
import { uploadPhoto } from '@/lib/upload';

const REASONS: { key: string; label: string }[] = [
  { key: 'my_home_remove', label: 'This is my home, remove it' },
  { key: 'not_lit_up', label: 'Not there any more' },
  { key: 'wrong_address', label: 'Wrong address' },
  { key: 'offensive', label: 'Offensive' },
  { key: 'spam', label: 'Spam' },
  { key: 'safety', label: 'Safety concern' },
];

export function useDisplay(slug: string | undefined) {
  const session = useSession();
  return useQuery({
    queryKey: ['display', slug, session?.user.id ?? null],
    enabled: !!slug,
    // A first star signs the visitor in, which changes the key; keep showing the same display meanwhile.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === slug ? prev : undefined),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('display_detail', { p_slug: slug });
      if (error) throw error;
      return data as DisplayDetail | null;
    },
  });
}

type Props = {
  slug: string;
  /** The page sign-in returns to. */
  returnTo: string;
  /** Shown as the way out when the display is missing; defaults to the map. */
  onClose?: () => void;
};

export function DisplayView({ slug, returnTo, onClose }: Props) {
  const session = useSession();
  const qc = useQueryClient();
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [reporting, setReporting] = useState(false);

  const q = useDisplay(slug);
  const d = q.data;

  const refresh = () => Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ['pins'] }), qc.invalidateQueries({ queryKey: ['near'] })]);
  const toLogin = () => router.push(loginHref(returnTo) as Href);
  // Posting needs an email account; starring and check-ins sign a visitor in anonymously instead.
  const needEmail = () => {
    if (hasEmail(session)) return false;
    toLogin();
    return true;
  };
  async function run(name: string, fn: () => Promise<string | void>) {
    setBusy(name);
    setNote(null);
    try {
      const msg = await fn();
      if (msg) setNote(msg);
      await refresh();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
    } finally {
      setBusy(null);
    }
  }

  const checkIn = (state: 'lit' | 'dark') =>
    run(state, async () => {
      if (!(await visitorSession())) return void toLogin();
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return 'Location is needed to check in: you have to be at the display.';
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const { error } = await supabase.rpc('check_in', { p_display: d!.id, p_lng: pos.coords.longitude, p_lat: pos.coords.latitude, p_state: state });
      if (error) throw error;
      return state === 'lit' ? 'Thanks: marked lit tonight.' : 'Thanks: noted as dark.';
    });

  const star = () =>
    run('star', async () => {
      const visitor = await visitorSession();
      if (!visitor) return void toLogin();
      await toggleStar(d!.id, visitor.user.id, d!.liked);
    });

  const addComment = () =>
    run('comment', async () => {
      const { error } = await supabase.from('comments').insert({ display_id: d!.id, user_id: session!.user.id, body: comment.trim() });
      if (error) throw error;
      setComment('');
    });

  const block = (userId: string, handle: string) =>
    run(`block-${userId}`, async () => {
      const { error } = await supabase.from('user_blocks')
        .upsert({ blocker_id: session!.user.id, blocked_id: userId }, { ignoreDuplicates: true });
      if (error) throw error;
      return `Blocked: you will no longer see comments from ${handle}.`;
    });

  const addPhotos = () =>
    run('photo', async () => {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 6, quality: 1 });
      if (res.canceled) return;
      for (const a of res.assets) await uploadPhoto(d!.id, session!.user.id, a);
      return 'Photos added. New accounts are reviewed before photos show to everyone.';
    });

  const report = (reason: string) =>
    run('report', async () => {
      const { data: hidden, error } = await supabase.rpc('report', { p_target_type: 'display', p_target_id: d!.id, p_reason: reason });
      if (error) throw error;
      setReporting(false);
      return hidden ? 'Done: the listing is hidden now.' : 'Thanks: we review reports within 24 hours.';
    });

  const close = onClose ?? (() => router.replace('/'));
  if (q.isLoading) return <Text style={s.dim}>Loading</Text>;
  if (q.isError) {
    return (
      <View style={{ gap: 12 }}>
        <Text style={s.error}>Could not load this display.</Text>
        <Button title="Try again" onPress={() => q.refetch()} />
      </View>
    );
  }
  if (!d) {
    return (
      <View style={{ gap: 12 }}>
        <Text style={s.text}>This display is not available.</Text>
        <Button title="Back to the map" onPress={close} />
      </View>
    );
  }

  const directions = `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}`;
  return (
    <View style={{ gap: 12 }}>
      {d.status !== 'live' && <Text style={[s.card, s.text]}>Waiting for review. Only you can see this until it is approved.</Text>}
      {d.is_demo && <Text style={[s.card, s.text]}>Sample listing for testing the map. It is not a real display, so please do not visit.</Text>}
      {d.photos.length > 0 && (
        <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
          {d.photos.map((p) => (
            <Image key={p.id} source={{ uri: photoUrl(p.full) }} placeholder={{ uri: photoUrl(p.thumb) }} contentFit="cover" style={{ width: 300, height: 220, borderRadius: 12, opacity: p.pending ? 0.6 : 1 }} accessibilityLabel={`Photo of ${d.title}`} />
          ))}
        </ScrollView>
      )}
      <Text role="heading" style={s.h1}>{d.title}</Text>
      <Text style={s.text}>{d.address}, {d.city}</Text>
      <View style={s.row}>
        <Text style={[s.chip, s.dim, d.lit_state === 'lit' && { backgroundColor: c.glow, color: '#1a1300', borderColor: c.glow }]}>
          {d.lit_state === 'lit' ? 'Lit tonight' : d.lit_state === 'dark' ? 'Reported dark' : 'No check-in tonight'}
        </Text>
        {d.owner_listed && <Text style={[s.chip, s.dim]}>Listed by the owner</Text>}
        {d.tags.map((t) => <Text key={t} style={[s.chip, s.dim]}>{TAGS.find((x) => x.key === t)?.label ?? t}</Text>)}
      </View>
      {d.description && <Text style={s.text}>{d.description}</Text>}

      <View style={s.row}>
        <Button title="Directions" onPress={() => Linking.openURL(directions)} />
        {d.status === 'live' && (
          <Button title={starText(d.like_count)} label={starLabel(d.like_count)} pressed={d.liked} ghost style={d.liked ? { borderColor: c.glow } : undefined} busy={busy === 'star'} onPress={star} />
        )}
        <Button title="Add photos" ghost busy={busy === 'photo'} onPress={() => !needEmail() && addPhotos()} />
      </View>
      {d.status === 'live' && (
        <View style={s.card}>
          <Text style={s.h2}>Are you there now?</Text>
          <View style={s.row}>
            <Button title="Lit tonight" ghost busy={busy === 'lit'} onPress={() => checkIn('lit')} />
            <Button title="It's dark" ghost busy={busy === 'dark'} onPress={() => checkIn('dark')} />
          </View>
        </View>
      )}
      {note && <Text style={[s.card, s.text]}>{note}</Text>}

      <Text style={s.h2}>Comments ({d.comments.length})</Text>
      {d.status === 'live' && (
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1, minWidth: 200 }]} placeholder="Say something nice" placeholderTextColor={c.dim} maxLength={500} value={comment} onChangeText={setComment} />
          <Button title="Post" busy={busy === 'comment'} disabled={!comment.trim()} onPress={() => !needEmail() && addComment()} />
        </View>
      )}
      {d.comments.map((cm) => (
        <View key={cm.id} style={s.card}>
          <Text style={s.dim}>{cm.handle} · {new Date(cm.created_at).toLocaleDateString()}</Text>
          <Text style={s.text}>{cm.body}</Text>
          {cm.user_id !== session?.user.id && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Block ${cm.handle}`}
              disabled={busy !== null}
              onPress={() => !needEmail() && block(cm.user_id, cm.handle)}
              style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
              <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Block</Text>
            </Pressable>
          )}
        </View>
      ))}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: reporting }}
        onPress={() => !needEmail() && setReporting((v) => !v)}
        style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Report this listing</Text></Pressable>
      {reporting && (
        <View style={s.card}>
          {REASONS.map((r) => <Button key={r.key} title={r.label} ghost busy={busy === 'report'} onPress={() => report(r.key)} />)}
        </View>
      )}
      <Text style={s.dim}>Stay on the street, keep driveways clear, and treat lights-off as closed.</Text>
    </View>
  );
}
