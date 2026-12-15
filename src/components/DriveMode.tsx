import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { type Href, router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, type HostInstance, Linking, Platform, ScrollView, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NightButton } from '@/components/NightButton';
import { useAwake } from '@/lib/awake';
import { moveFocus } from '@/lib/focus';
import { sendCheckIn } from '@/lib/checkin';
import { errorText } from '@/lib/errorText';
import {
  arrive, awayText, back, checkStop, deviceKind, displayIds, navApps, readTrip, skip, stationMap, stationText, type Trip, TRIP_KEY, usableFix,
} from '@/lib/drive';
import type { LngLat } from '@/lib/geocoder';
import { loginHref } from '@/lib/next';
import { stopLabel, stopName } from '@/lib/route';
import { track } from '@/lib/telemetry';
import { visitorSession } from '@/lib/stars';
import { configured, supabase } from '@/lib/supabase';
import { night } from '@/lib/theme';
import { useTabTitle } from '@/lib/tabTitle';

const keep = (trip: Trip | null) =>
  (trip ? AsyncStorage.setItem(TRIP_KEY, JSON.stringify(trip)) : AsyncStorage.removeItem(TRIP_KEY)).catch((e) =>
    console.error('Could not keep the drive on this phone', e),
  );

const device = deviceKind(Platform.OS, typeof navigator === 'undefined' ? '' : navigator.userAgent, typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints);

// A double tap on Go or Start would open two drive screens.
let startedAt = 0;

/** Opens drive mode with a route: kept on the phone first, so it still works after a reload without signal. */
export function useStartDrive() {
  const client = useQueryClient();
  return (trip: Trip) => {
    if (Date.now() - startedAt < 1000) return;
    startedAt = Date.now();
    client.setQueryData([TRIP_KEY], trip);
    void keep(trip);
    track('tour_started');
    router.push('/drive' as Href);
  };
}

function useTrip() {
  const client = useQueryClient();
  const trip = useQuery({
    queryKey: [TRIP_KEY],
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    queryFn: async () => readTrip(await AsyncStorage.getItem(TRIP_KEY)),
  });
  const update = useCallback(
    (change: (t: Trip) => Trip) => {
      const now = client.getQueryData<Trip | null>([TRIP_KEY]);
      if (!now) return;
      const next = change(now);
      if (next === now) return;
      client.setQueryData([TRIP_KEY], next);
      void keep(next);
    },
    [client],
  );
  const end = () => {
    client.setQueryData([TRIP_KEY], null);
    void keep(null);
  };
  return { trip, update, end };
}

/**
 * Follows the phone while drive mode is open, when location is allowed; the position never leaves the phone.
 * `watching` is true once location is allowed, so the screen can say it waits for a close enough fix.
 */
function useHere(onMove: (p: LngLat) => void, on: boolean) {
  const [here, setHere] = useState<LngLat | null>(null);
  const [watching, setWatching] = useState(false);
  useEffect(() => {
    if (!on) return;
    let gone = false;
    let sub: Location.LocationSubscription | null = null;
    (async () => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted || gone) return;
      setWatching(true);
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 10 }, (p) => {
        if (!usableFix(p.coords.accuracy)) return;
        const point = { lng: p.coords.longitude, lat: p.coords.latitude };
        setHere(point);
        onMove(point);
      });
      if (gone) sub.remove();
    })().catch((e) => console.warn('Could not follow your location; use Next stop instead', e));
    return () => {
      gone = true;
      sub?.remove();
    };
  }, [onMove, on]);
  return { here, watching };
}

const text = { color: night.text, fontSize: 17, lineHeight: 24 };
const dim = { color: night.dim, fontSize: 15 };
const card: ViewStyle = { backgroundColor: night.card, borderColor: night.line, borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 };

/** The screen the family uses in the car: one big card for the next stop, run by a passenger. */
export function DriveMode() {
  useTabTitle('Drive mode');
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { trip, update, end } = useTrip();
  const loaded = !!trip.data?.stops.length;
  useAwake(loaded);
  const moved = useCallback((p: LngLat) => update((t) => arrive(t, p)), [update]);
  const { here, watching } = useHere(moved, loaded);
  const [navOpen, setNavOpen] = useState(false);
  const [asking, setAsking] = useState<'lit' | 'dark' | null>(null);
  const [busy, setBusy] = useState<'lit' | 'dark' | null>(null);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const t = trip.data;
  // The question replaces the tapped Lit or Dark button, and the answer removes the question, so focus is moved on each.
  const yes = useRef<HostInstance>(null);
  const after = useRef<HostInstance>(null);
  const hunt = useRef<HostInstance>(null);
  const endButton = useRef<HostInstance>(null);
  const answered = useRef(false);
  useEffect(() => {
    if (asking) moveFocus(yes.current);
    else if (answered.current) moveFocus(after.current ?? hunt.current ?? endButton.current);
    answered.current = false;
  }, [asking]);
  // Previous stop back at stop 1 removes itself, so focus moves on to Next stop.
  const backedToStart = useRef(false);
  const at = trip.data?.at;
  useEffect(() => {
    if (backedToStart.current && at === 0) moveFocus(after.current);
    backedToStart.current = false;
  }, [at]);

  const ids = t && !t.stations ? displayIds(t.stops) : [];
  const stations = useQuery({
    queryKey: ['stations', ids],
    enabled: configured && ids.length > 0,
    retry: false,
    // Signal in a car comes back with no "online" event, so a failed load tries again on a timer.
    refetchInterval: (query) => (query.state.status === 'error' ? 10_000 : false),
    queryFn: async () => {
      const { data, error } = await supabase.from('displays').select('id, fm_station').in('id', ids);
      if (error) throw error;
      return stationMap(data);
    },
  });
  useEffect(() => {
    if (stations.data) update((now) => (now.stations ? now : { ...now, stations: stations.data }));
  }, [stations.data, update]);

  const close = () => {
    end();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const screen = (body: React.ReactNode) => (
    <View style={{ flex: 1, backgroundColor: night.bg }} testID="drive-mode">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, paddingBottom: 16 + insets.bottom, gap: 14, maxWidth: 560, width: '100%', alignSelf: 'center' }}>{body}</ScrollView>
    </View>
  );

  if (trip.isPending) {
    return screen(
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }} aria-live="polite">
        <ActivityIndicator color={night.glow} />
        <Text style={dim}>Loading your route…</Text>
      </View>,
    );
  }
  if (trip.isError || !t || !t.stops.length) {
    return screen(
      <>
        <Text style={text} role={trip.isError ? 'alert' : 'status'}>
          {trip.isError ? 'Could not read the route kept on this phone.' : 'No route is loaded. Plan one on the map, then tap Start.'}
        </Text>
        <NightButton title="Back to the map" primary onPress={close} />
      </>,
    );
  }

  const done = t.at >= t.stops.length;
  const next = t.stops[t.at];
  const target = done ? t.finish : next;
  const near = checkStop(t, here);
  const check = t.passenger === false ? null : near;
  const away = awayText(t, here);
  const fm = next ? stationText(t, next) : null;
  // At a display the card has moved past, its station is the one playing outside.
  const nearFm = near && near.id !== next?.id ? stationText(t, near) : null;

  const send = async (state: 'lit' | 'dark') => {
    if (!check || busy) return;
    setBusy(state);
    setNote(null);
    try {
      if (!(await visitorSession())) return void router.push(loginHref('/drive') as Href);
      setNote({ text: await sendCheckIn(check.id, state), error: false });
      void qc.invalidateQueries({ queryKey: ['pins'] });
    } catch (e) {
      setNote({ text: errorText(e), error: true });
    } finally {
      setBusy(null);
    }
  };
  const tap = (state: 'lit' | 'dark') => (t.passenger === null ? setAsking(state) : void send(state));
  const answer = (yes: boolean) => {
    const state = asking;
    answered.current = true;
    setAsking(null);
    update((now) => ({ ...now, passenger: yes }));
    if (yes && state) void send(state);
  };
  const move = (change: (t: Trip) => Trip) => {
    setNavOpen(false);
    setNote(null);
    update(change);
  };

  return screen(
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text style={dim} role="heading" testID="drive-progress">
          {done ? `All ${t.stops.length} stops done` : `Stop ${t.at + 1} of ${t.stops.length}`}
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {t.at > 0 ? <NightButton title="Previous stop" label="Back to the previous stop" onPress={() => ((backedToStart.current = t.at === 1), move(back))} /> : null}
          <NightButton ref={endButton} title="End" label="End drive mode" onPress={close} />
        </View>
      </View>

      <View style={card} testID="drive-card" aria-live="polite">
        {next ? (
          <>
            <Text style={dim}>Next stop</Text>
            <Text style={{ color: night.text, fontSize: 28, fontWeight: '700', lineHeight: 34 }} testID="drive-stop">{stopName(next)}</Text>
            {stopLabel(next) ? <Text style={dim}>{stopLabel(next)}</Text> : null}
            {away ? <Text style={text} testID="drive-away">{away}</Text> : null}
            {fm ? <Text style={{ color: night.glow, fontSize: 30, fontWeight: '700', lineHeight: 36 }} testID="drive-fm">{fm}</Text> : null}
          </>
        ) : (
          <>
            <Text style={{ color: night.text, fontSize: 28, fontWeight: '700', lineHeight: 34 }}>That&apos;s every stop.</Text>
            <Text style={text}>{t.finishName ? `Time to warm up at ${t.finishName}.` : t.finish ? 'Time to head back.' : 'Thanks for driving the lights.'}</Text>
          </>
        )}
        {nearFm ? (
          <Text style={[text, { color: night.glow }]} testID="drive-fm-here">
            {stopName(near!)}: {nearFm}
          </Text>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        {target ? (
          <NightButton title={done && !t.finishName ? 'Navigate back' : 'Navigate'} style={{ flex: 1 }} primary={done} expanded={navOpen} onPress={() => setNavOpen((o) => !o)}
            label={done ? (t.finishName ? `Navigate to ${t.finishName}` : 'Navigate back to the start') : `Navigate to ${stopName(next!)}`} />
        ) : null}
        {next ? <NightButton ref={after} title="Next stop" primary style={{ flex: 1 }} onPress={() => move(skip)} label="Skip to the next stop" /> : null}
        {done && !t.finish ? <NightButton title="End the drive" primary style={{ flex: 1 }} onPress={close} /> : null}
      </View>
      {navOpen && target ? (
        <View style={{ gap: 10 }} role="group" aria-label="Open directions in">
          {navApps(target, t.travel, device).map((app) => (
            <NightButton key={app.name} title={app.name} label={`Open directions in ${app.name}`} onPress={() => void Linking.openURL(app.url)} />
          ))}
        </View>
      ) : null}

      {asking ? (
        <View style={card} role="group" aria-label="Are you a passenger?">
          <Text style={[text, { fontWeight: '700' }]}>Are you a passenger?</Text>
          <Text style={dim}>Drivers keep their eyes on the road.</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NightButton ref={yes} title="Yes" primary style={{ flex: 1 }} label="Yes, I am a passenger" onPress={() => answer(true)} />
            <NightButton title="No" style={{ flex: 1 }} label="No, I am driving" onPress={() => answer(false)} />
          </View>
        </View>
      ) : check ? (
        <View style={{ gap: 8 }} role="group" aria-label={`Is ${stopName(check)} lit?`}>
          <Text style={dim}>Is {stopName(check)} lit?</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NightButton title="Lit" style={{ flex: 1 }} label={`Lit: ${stopName(check)} is lit tonight`} busy={busy === 'lit'} onPress={() => tap('lit')} />
            <NightButton title="Dark" style={{ flex: 1 }} label={`Dark: ${stopName(check)} is dark tonight`} busy={busy === 'dark'} onPress={() => tap('dark')} />
          </View>
        </View>
      ) : watching && !here && t.passenger !== false ? (
        <Text style={dim} role="status">Waiting for a closer location to check in…</Text>
      ) : null}
      {note ? (
        <Text role={note.error ? 'alert' : 'status'} style={note.error ? { color: night.danger, fontSize: 15 } : text}>{note.text}</Text>
      ) : null}
      {t.passenger === false ? null : (
        <NightButton ref={hunt} title="Light hunt" label="Open the kids' light hunt" onPress={() => router.push('/hunt' as Href)} />
      )}
    </>,
  );
}
