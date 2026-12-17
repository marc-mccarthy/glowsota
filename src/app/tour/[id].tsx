import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, type HostInstance, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/Button';
import { useStartDrive } from '@/components/DriveMode';
import Map from '@/components/Map';
import { RouteActions, StopRow } from '@/components/RouteParts';
import { shareLink, shareNav, siteOrigin } from '@/lib/display';
import { newTrip } from '@/lib/drive';
import { moveFocus } from '@/lib/focus';
import { formatAt } from '@/lib/mapView';
import { loginHref } from '@/lib/next';
import { routeSummary, type RouteStop, stopName } from '@/lib/route';
import { router as routing, withTimeout } from '@/lib/router';
import { reportItem, TOUR_REPORTS } from '@/lib/social';
import { starLabel, starText, visitorSession } from '@/lib/stars';
import { configured, hasEmail, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { byLine, deleteTour, estimateNote, isTourId, removeStop, toggleTourStar, type Tour, tourLink, tourRoute } from '@/lib/tours';
import { useTabTitle } from '@/lib/tabTitle';

function useTour(id: string | undefined) {
  return useQuery({
    queryKey: ['tour', id],
    enabled: configured && isTourId(id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('tour_detail', { p_id: id });
      if (error) throw error;
      return data as Tour | null;
    },
  });
}

function Missing() {
  return (
    <View style={[s.screen, s.pad]}>
      <Text style={s.text}>This tour is not available. Its owner may have deleted it.</Text>
      <Button title="Back to the map" onPress={() => router.replace('/')} />
    </View>
  );
}

export default function TourScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { height } = useWindowDimensions();
  const qc = useQueryClient();
  const tour = useTour(id);
  const startDrive = useStartDrive();
  const session = useSession();
  const t = tour.data;
  useTabTitle(t?.name ?? 'Lights tour');
  const [focus, setFocus] = useState<{ lng: number; lat: number; zoom: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const startButton = useRef<HostInstance>(null);
  const [deleting, setDeleting] = useState(false);
  const [reporting, setReporting] = useState(false);
  // An armed delete disarms after a few seconds, so a later tap never deletes by surprise.
  useEffect(() => {
    if (!deleting) return;
    const timer = setTimeout(() => setDeleting(false), 4000);
    return () => clearTimeout(timer);
  }, [deleting]);

  const path = useQuery({
    queryKey: ['tour-route', t?.stops, t?.travel],
    enabled: !!t?.stops.length,
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: ({ signal }) => tourRoute(t!.stops, t!.travel, withTimeout(routing, signal), signal),
  });

  async function run(name: string, fn: () => Promise<string | void>) {
    setBusy(name);
    setNote(null);
    try {
      const msg = await fn();
      if (msg) setNote(msg);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const star = () =>
    run('star', async () => {
      const visitor = await visitorSession();
      if (!visitor) return void router.push(loginHref(`/tour/${id}`) as Href);
      await toggleTourStar(t!.id, visitor.user.id, t!.starred);
      await tour.refetch();
    });
  const share = () =>
    run('share', async () => {
      const url = tourLink(t!.id, siteOrigin());
      if ((await shareLink({ title: t!.name, url }, shareNav())) === 'copied') return 'Link copied. Paste it anywhere to share this tour.';
    });
  const report = (reason: string) =>
    run('report', async () => {
      await reportItem('tour', t!.id, reason);
      setReporting(false);
      return 'Thanks: we review reports within 24 hours.';
    });
  const remove = (stop: RouteStop) =>
    run(`remove-${stop.kind}-${stop.id}`, async () => {
      await removeStop(t!.id, stop);
      await tour.refetch();
      // The Remove button left with its stop, so focus moves to Start, just under the note.
      moveFocus(startButton.current);
      return `Took ${stopName(stop)} off the tour.`;
    });
  const destroy = () =>
    run('delete', async () => {
      await deleteTour(t!.id);
      await qc.invalidateQueries({ queryKey: ['popular-tours'] });
      router.replace('/');
    });
  // One object per stops and path, so a re-render (a share note, a star) never fits the map again over a pan.
  const stops = t?.stops;
  const line = path.data?.line;
  const mapRoute = useMemo(
    () => (stops?.length ? { line: line ?? { type: 'LineString' as const, coordinates: stops.map((p) => [p.lng, p.lat]) }, stops } : null),
    [stops, line],
  );
  const open = (stop: RouteStop) => {
    if (stop.kind === 'display' && stop.slug) router.push(`/d/${encodeURIComponent(stop.slug)}` as Href);
    else setFocus({ lng: stop.lng, lat: stop.lat, zoom: 16 });
  };

  if (!configured) return <Text style={[s.pad, s.error]} role="alert">Not connected: set the Supabase keys in .env</Text>;
  if (!isTourId(id)) return <Missing />;
  if (tour.isLoading) {
    return (
      <View style={[s.screen, s.pad, s.row]} aria-live="polite">
        <ActivityIndicator color={c.glow} />
        <Text style={s.dim}>Loading the tour…</Text>
      </View>
    );
  }
  if (tour.isError) {
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.error} role="alert">Could not load this tour. Check your connection and try again.</Text>
        <Button title="Try again" onPress={() => tour.refetch()} />
      </View>
    );
  }
  if (!t) return <Missing />;

  const route = path.data;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={s.screen} contentContainerStyle={{ paddingBottom: 24 }}>
      <Stack.Screen options={{ title: t.name }} />
      {t.stops.length ? (
        <View style={{ height: Math.max(240, Math.min(420, height * 0.4)) }} testID="tour-map">
          <Map
            route={mapRoute}
            focus={focus}
          />
        </View>
      ) : null}
      <View style={s.pad} testID="tour-page">
        {t.is_demo && <Text style={[s.card, s.text]}>Sample tour for testing the map. Its stops are not real displays, so please do not visit.</Text>}
        <View style={{ gap: 4 }}>
          <Text role="heading" style={s.h1}>{t.name}</Text>
          <Text style={s.dim}>{[`A ${t.travel === 'walk' ? 'walking' : 'driving'} tour`, byLine(t.handle)].filter(Boolean).join(' ')}</Text>
          {route ? <Text style={s.text} testID="tour-summary">{routeSummary(route)}</Text> : null}
          {route?.estimated ? <Text style={s.dim}>{estimateNote(t.travel)}</Text> : null}
        </View>
        <View style={[s.row, { flexWrap: 'nowrap' }]}>
          <Button title={starText(t.star_count)} label={starLabel(t.star_count)} pressed={t.starred} ghost style={{ flex: 1 }} busy={busy === 'star'} onPress={star} />
          <Button title="Share" icon="share" ghost style={{ flex: 1 }} onPress={share} />
        </View>
        {/* Stays on the page, so a note put inside it is read out. */}
        <View role="status">{note ? <Text style={[s.card, s.text]}>{note}</Text> : null}</View>
        {t.stops.length ? (
          <>
            <Button ref={startButton} title="Start" label="Start: go stop by stop in drive mode" onPress={() => startDrive(newTrip(t.stops, t.travel, null, null))} />
            <RouteActions points={t.stops} travel={t.travel} />
            <Text style={s.dim}>The tour starts at stop 1. Your maps app takes you there from wherever you are.</Text>
            <View>
              {t.stops.map((stop, i) => (
                <StopRow
                  key={`${stop.kind}-${stop.id}`}
                  stop={stop}
                  n={i + 1}
                  onOpen={open}
                  onRemove={t.mine && t.stops.length > 1 ? remove : undefined}
                  removing={busy === `remove-${stop.kind}-${stop.id}`}
                />
              ))}
            </View>
          </>
        ) : (
          <Text style={[s.card, s.text]}>None of this tour&apos;s stops are on the map any more.</Text>
        )}
        <Button
          ghost
          title="See all lights on the map"
          onPress={() => router.push((t.stops.length ? `/?at=${formatAt({ lng: t.stops[0].lng, lat: t.stops[0].lat, zoom: 14 })}` : '/') as Href)}
        />
        {!t.mine && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Report the tour ${t.name}`}
            aria-expanded={reporting}
            onPress={() => (hasEmail(session) ? setReporting((v) => !v) : router.push(loginHref(`/tour/${id}`) as Href))}
            style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
            <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Report</Text>
          </Pressable>
        )}
        {reporting && (
          <View style={s.card}>
            {TOUR_REPORTS.map((r) => (
              <Button key={r.key} title={r.label} ghost busy={busy === 'report'} onPress={() => report(r.key)} />
            ))}
          </View>
        )}
        {t.mine && (
          <View style={{ gap: 8, marginTop: 8 }}>
            <Text style={s.dim}>Add displays from their page with Add to tour.</Text>
            <Button
              ghost
              title={deleting ? 'Tap again to delete the tour' : 'Delete this tour'}
              busy={busy === 'delete'}
              onPress={() => (deleting ? destroy() : setDeleting(true))}
            />
          </View>
        )}
      </View>
    </ScrollView>
  );
}
