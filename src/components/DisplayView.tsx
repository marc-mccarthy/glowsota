import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { type Href, Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
// React Native's Linking opens a new tab on the web; expo-linking's would replace the app.
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';

import { ActionNote, type Note } from '@/components/ActionNote';
import { AddToTour } from '@/components/AddToTour';
import { Button } from '@/components/Button';
import { ClaimListing } from '@/components/ClaimListing';
import { Comments } from '@/components/Comments';
import { OwnerPanel } from '@/components/OwnerPanel';
import { PhotoViewer } from '@/components/PhotoViewer';
import { cityHref, cityName } from '@/lib/city';
import { sendCheckIn } from '@/lib/checkin';
import { errorText } from '@/lib/errorText';
import { directionsUrl, displayLink, fmText, litLine, noteSpot, shareLink, shareNav, siteOrigin, toggleSave } from '@/lib/display';
import { loginHref } from '@/lib/next';
import { timesLine } from '@/lib/nightly';
import { profileHref, reportItem, shownName, toggleFollowDisplay } from '@/lib/social';
import { lightsText, originLine, seasonDates } from '@/lib/source';
import { starLabel, starText, toggleStar, visitorSession } from '@/lib/stars';
import { hasEmail, photoUrl, supabase, useSession } from '@/lib/supabase';
import { track } from '@/lib/telemetry';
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
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);

  const q = useDisplay(slug);
  useEffect(() => track('display_opened'), [slug]);
  const d = q.data;

  // Your profile can stay open under this page, so its saved and followed lists are marked stale too.
  const refresh = () => Promise.all([
    q.refetch(), qc.invalidateQueries({ queryKey: ['pins'] }), qc.invalidateQueries({ queryKey: ['near'] }), qc.invalidateQueries({ queryKey: ['my-social'] }),
  ]);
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
      if (msg) setNote({ text: msg, spot: noteSpot(name), error: false });
      await refresh();
    } catch (e) {
      setNote({ text: errorText(e), spot: noteSpot(name), error: true });
    } finally {
      setBusy(null);
    }
  }

  const reportPhoto = (photo: { id: string }, reason: string) => {
    setViewing(null);
    if (needEmail()) return;
    void run('photo-report', async () => {
      await reportItem('photo', photo.id, reason);
      return 'Thanks: we review reports within 24 hours.';
    });
  };

  const checkIn = (state: 'lit' | 'dark') =>
    run(state, async () => {
      if (!(await visitorSession())) return void toLogin();
      return sendCheckIn(d!.id, state);
    });

  const star = () =>
    run('star', async () => {
      const visitor = await visitorSession();
      if (!visitor) return void toLogin();
      await toggleStar(d!.id, visitor.user.id, d!.liked);
    });

  const save = () =>
    run('save', async () => {
      if (needEmail()) return;
      await toggleSave(d!.id, session!.user.id, d!.saved);
    });

  async function share() {
    setNote(null);
    try {
      const url = displayLink(d!.slug, siteOrigin());
      if ((await shareLink({ title: d!.title, url }, shareNav())) === 'copied') setNote({ text: 'Link copied. Paste it anywhere to share these lights.', spot: 'actions', error: false });
    } catch (e) {
      setNote({ text: (e as Error).message, spot: 'actions', error: true });
    }
  }

  const follow = () =>
    run('follow', async () => {
      if (needEmail()) return;
      await toggleFollowDisplay(d!.id, session!.user.id, d!.following);
    });

  const addPhotos = () =>
    run('photo', async () => {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 6, quality: 1 });
      if (res.canceled) return;
      for (const a of res.assets) await uploadPhoto(d!.id, a);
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
        <Text style={s.error} role="alert">Could not load this display.</Text>
        <Button title="Try again" onPress={() => q.refetch()} />
      </View>
    );
  }
  // Both views start with the same status region, so it stays on the page when a report or Remove hides
  // the listing and screen readers announce the message.
  if (!d) {
    return (
      <View>
        <ActionNote note={note} spot={note?.spot ?? 'actions'} />
        <View style={{ gap: 12, marginTop: 12 }}>
          <Text style={s.text}>This display is not available.</Text>
          <Button title="Back to the map" onPress={close} />
        </View>
      </View>
    );
  }

  const fm = fmText(d.fm_station);
  const dates = seasonDates(d.starts_on, d.ends_on);
  const lights = lightsText(d.light_count);
  const nightly = timesLine({ on: d.lights_on, off: d.lights_off });
  const origin = originLine(d);
  const lit = d.lit_state === 'lit';
  const cityPage = d.on_city_page ? cityHref(d.state, d.city_slug) : null;
  return (
    <View>
      <ActionNote note={null} spot="actions" />
      <View style={{ gap: 12 }}>
        {d.status !== 'live' && <Text style={[s.card, s.text]}>Waiting for review. Only you can see this until it is approved.</Text>}
        {d.is_demo && <Text style={[s.card, s.text]}>Sample listing for testing the map. It is not a real display, so please do not visit.</Text>}
        <View style={{ gap: 4 }}>
          <Text role="heading" style={s.h1}>{d.title}</Text>
          <Text style={s.text}>{d.address}, {d.city}</Text>
          {(cityPage || d.poster) && (
            <View style={[s.row, { columnGap: 16, rowGap: 0 }]}>
              {cityPage && (
                <Link href={cityPage as Href} style={[s.dim, { paddingVertical: 14, lineHeight: 16 }]} testID="city-link">
                  More lights in <Text style={s.link}>{cityName(d.city)}</Text>
                </Link>
              )}
              {d.poster && (
                <Link href={profileHref(d.poster) as Href} style={[s.dim, { paddingVertical: 14, lineHeight: 16 }]}>
                  Posted by <Text style={s.link}>{d.mine ? 'you' : shownName(d.poster)}</Text>
                </Link>
              )}
            </View>
          )}
        </View>
        <View style={s.row}>
          <Text style={[s.chip, s.dim, lit && { color: c.glow, borderColor: c.glow }, d.lit_state === 'dark' && { color: c.text, borderColor: c.danger }]}>{litLine(d.lit_state, d.last_lit_at, undefined, d.confirmed)}</Text>
          {d.owner_listed && <Text style={[s.chip, { color: c.text, fontSize: 13, fontWeight: '600' }]}>Listed by the owner</Text>}
        </View>
        <Button title="Directions" icon="directions" onPress={() => Linking.openURL(directionsUrl(d.lat, d.lng))} />
        {d.status === 'live' && (
          <View>
            <View style={[s.row, { flexWrap: 'nowrap' }]}>
              <Button title={starText(d.like_count)} label={starLabel(d.like_count)} pressed={d.liked} ghost style={{ flex: 1 }} busy={busy === 'star'} onPress={star} />
              <Button title={d.saved ? 'Saved' : 'Save'} icon="save" pressed={d.saved} ghost style={{ flex: 1 }} busy={busy === 'save'} onPress={save} />
              <Button title="Share" icon="share" ghost style={{ flex: 1 }} onPress={share} />
            </View>
            <ActionNote note={note} spot="actions" />
          </View>
        )}
        {d.owner && (
          <View>
            <OwnerPanel display={d} run={run} busy={busy} note={note} />
            <ActionNote note={note} spot="owner" />
          </View>
        )}
        {d.photos.length > 0 && (
          <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
            {d.photos.map((p, i) => (
              <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`Open photo ${i + 1} of ${d.photos.length} full screen`} onPress={() => setViewing(i)}>
                <Image source={{ uri: photoUrl(p.full) }} placeholder={{ uri: photoUrl(p.thumb) }} contentFit="cover" style={{ width: 240, height: 160, borderRadius: 8, opacity: p.pending ? 0.6 : 1 }} accessibilityLabel={`Photo of ${d.title}`} />
              </Pressable>
            ))}
          </ScrollView>
        )}
        <PhotoViewer photos={d.photos} title={d.title} index={viewing} onIndex={setViewing} onReport={reportPhoto} />
        {d.status === 'live' && !d.owner && (
          <View>
            <View style={s.card}>
              <Text style={s.h2}>Are you there now?</Text>
              <View style={s.row}>
                <Button title="Lit tonight" ghost busy={busy === 'lit'} onPress={() => checkIn('lit')} />
                <Button title="It's dark" ghost busy={busy === 'dark'} onPress={() => checkIn('dark')} />
              </View>
            </View>
            <ActionNote note={note} spot="checkin" />
          </View>
        )}
        <View>
          <Button title="Add photos" ghost style={{ alignSelf: 'flex-start' }} busy={busy === 'photo'} onPress={() => !needEmail() && addPhotos()} />
          <ActionNote note={note} spot="photo" />
        </View>
        {d.status === 'live' && <AddToTour displayId={d.id} returnTo={returnTo} />}
        {d.status === 'live' && (
          <View>
            <Button
              title={d.following ? 'Following' : 'Follow'}
              label={d.following ? 'Following this display. Tap to stop.' : 'Follow this display'}
              pressed={d.following}
              ghost
              busy={busy === 'follow'}
              onPress={follow}
            />
            <ActionNote note={note} spot="follow" />
          </View>
        )}
        {(d.hours || nightly || fm || dates || lights || d.cost || d.website) && (
          <View style={{ gap: 4 }}>
            {dates && <Text style={s.text}><Text style={s.dim}>Season  </Text>{dates}</Text>}
            {d.hours && <Text style={s.text}><Text style={s.dim}>Hours  </Text>{d.hours}</Text>}
            {nightly && <Text style={s.text}><Text style={s.dim}>Lights on  </Text>{nightly}</Text>}
            {d.cost && <Text style={s.text}><Text style={s.dim}>Cost  </Text>{d.cost}</Text>}
            {lights && <Text style={s.text}>{lights}</Text>}
            {fm && <Text style={s.text}>{fm}</Text>}
            {d.website && <Text role="link" style={[s.text, s.link]} onPress={() => Linking.openURL(d.website!)}>Website</Text>}
          </View>
        )}
        {origin && (
          <Text style={s.dim}>
            {origin.text}
            {origin.url && <Text role="link" style={s.link} onPress={() => Linking.openURL(origin.url!)}>  Visit the guide</Text>}
          </Text>
        )}
        {d.tags.length > 0 && (
          <View style={s.row}>
            {d.tags.map((t) => <Text key={t} style={[s.chip, s.dim]}>{TAGS.find((x) => x.key === t)?.label ?? t}</Text>)}
          </View>
        )}
        <Text style={s.dim}>Visiting? Stay on the street, keep driveways clear, and treat lights-off as closed.</Text>
        {d.description && <Text style={s.text}>{d.description}</Text>}

        <Comments display={d} needEmail={needEmail} run={run} busy={busy} note={note} />
        <ClaimListing display={d} needEmail={needEmail} run={run} busy={busy} note={note} />

        <View>
          {/* A poster's own display still waiting for review is not public yet, so there is nothing to report. */}
          {!(d.mine && d.status === 'pending') && (
            <Pressable
              accessibilityRole="button"
              aria-expanded={reporting}
              onPress={() => !needEmail() && setReporting((v) => !v)}
              style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
              <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Report this listing</Text></Pressable>
          )}
          {reporting && (
            <View style={[s.card, { marginTop: 12 }]}>
              {REASONS.map((r) => <Button key={r.key} title={r.label} ghost busy={busy === 'report'} onPress={() => report(r.key)} />)}
            </View>
          )}
          <ActionNote note={note} spot="report" />
        </View>
      </View>
    </View>
  );
}
