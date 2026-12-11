import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, type HostInstance, Pressable, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { useStartDrive } from '@/components/DriveMode';
import { type Opening, usePlan } from '@/components/RoutePlanner';
import { useAnnounce } from '@/lib/announce';
import { useNow } from '@/lib/clock';
import { newTrip } from '@/lib/drive';
import { moveFocus } from '@/lib/focus';
import type { Season } from '@/lib/filters';
import type { LngLat } from '@/lib/geocoder';
import { c, s } from '@/lib/theme';
import { coldLine, emptyLine, HIDDEN_KEY, isCold, NEAR_MILES, nightOf, tonightLine, tonightRequest, tonightSettings, WIDER_MILES } from '@/lib/tonight';
import { weather } from '@/lib/weather';

type Props = {
  /** The family's location, or the map center when location is refused. */
  start: LngLat;
  located: boolean;
  season: Season;
  /** Change: opens the planner with the card's settings. */
  onOpen: (opening: Opening) => void;
  onHide: () => void;
};

/** Whether "Not tonight" hid the card for this night (undefined until the device answers), and whether it was just now. */
export function useTonightHidden() {
  const client = useQueryClient();
  const night = nightOf(new Date());
  const saved = useQuery({ queryKey: [HIDDEN_KEY], staleTime: Infinity, queryFn: () => AsyncStorage.getItem(HIDDEN_KEY) });
  const [justHidden, setJustHidden] = useState(false);
  const hide = () => {
    client.setQueryData([HIDDEN_KEY], night);
    setJustHidden(true);
    AsyncStorage.setItem(HIDDEN_KEY, night).catch((e) => console.error('Could not keep the Tonight card hidden', e));
  };
  const show = () => {
    client.setQueryData([HIDDEN_KEY], null);
    setJustHidden(false);
    AsyncStorage.removeItem(HIDDEN_KEY).catch((e) => console.error('Could not show the Tonight card again', e));
  };
  // A device that cannot answer shows the card.
  return { hidden: saved.isPending ? undefined : saved.data === night, justHidden, hide, show };
}

/** Takes the place of the card just hidden, with focus on Undo, until the page is left. */
export function TonightHidden({ onUndo }: { onUndo: () => void }) {
  const undo = useRef<HostInstance>(null);
  useEffect(() => moveFocus(undo.current), []);
  return (
    <View style={[s.row, { flexWrap: 'nowrap', justifyContent: 'space-between' }]} testID="tonight-hidden">
      <Text style={s.dim}>Hidden until tomorrow.</Text>
      <Pressable ref={undo} accessibilityRole="button" accessibilityLabel="Undo: show Tonight again" onPress={onUndo}
        style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' }}>
        <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Undo</Text>
      </Pressable>
    </View>
  );
}

/** "Tonight in one tap": a 60-minute drive past the lights that are on, back home by bedtime. */
export function TonightCard({ start, located, season, onOpen, onHide }: Props) {
  const [miles, setMiles] = useState(NEAR_MILES);
  const req = tonightRequest(start, located, miles);
  const plan = usePlan(req, season);
  const now = useNow();
  const chill = useQuery({
    queryKey: ['wind-chill', req.start],
    staleTime: 30 * 60_000,
    retry: false,
    queryFn: ({ signal }) => weather.windChill(req.start, signal),
  });
  // A failed weather call shows no weather line.
  const cold = isCold(chill.data);
  const route = plan.data;
  const startDrive = useStartDrive();
  const change = () =>
    onOpen({
      settings: tonightSettings(located, miles),
      place: located ? null : { ...req.start, label: 'The map center' },
      tonight: true,
      driveOnly: cold,
    });

  const line = route?.stops.length ? tonightLine(route, now, located) : emptyLine(now);
  useAnnounce(plan.isError || !route ? null : line, plan.isError ? null : route);

  let message: React.ReactNode = null;
  let actions: React.ReactNode = null;
  if (plan.isError) {
    actions = (
      <View style={[s.row, { flexWrap: 'nowrap' }]}>
        <Text role="alert" style={[s.error, { flexShrink: 1 }]}>Could not plan tonight&apos;s route.</Text>
        <Button title="Try again" ghost onPress={() => plan.refetch()} />
      </View>
    );
  } else if (!route) {
    message = (
      <View style={s.row}>
        <ActivityIndicator color={c.glow} />
        <Text style={s.dim}>Finding tonight&apos;s lights…</Text>
      </View>
    );
  } else if (!route.stops.length) {
    message = <Text style={s.text}>{line}</Text>;
    if (miles < WIDER_MILES) actions = <Button title={`Look ${WIDER_MILES} miles out`} ghost style={{ alignSelf: 'flex-start' }} busy={plan.isFetching} onPress={() => setMiles(WIDER_MILES)} />;
  } else {
    message = <Text style={s.text} testID="tonight-line">{line}</Text>;
    actions = (
      <View style={[s.row, { flexWrap: 'nowrap' }]}>
        <Button title="Go" label="Go: start tonight's drive" style={{ flex: 1 }} busy={plan.isFetching}
          onPress={() => startDrive(newTrip(route.stops, req.travel, req.start, req.finish))} />
        <Button title="Change" label="Change tonight's route" ghost style={{ flex: 1 }} onPress={change} />
      </View>
    );
  }

  return (
    <View style={[s.card, { gap: 8 }]} testID="tonight-card" role="region" aria-label="Tonight">
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]}>
        <Text role="heading" style={s.h2}>Tonight</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Not tonight: hide this until tomorrow" onPress={onHide}
          style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' }}>
          <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Not tonight</Text>
        </Pressable>
      </View>
      {cold ? <Text style={s.dim} testID="tonight-cold">{coldLine(chill.data!)}</Text> : null}
      {/* One status region that stays on the page and holds only the message, so each state is read out once. */}
      <View role="status" accessibilityLiveRegion="polite">{message}</View>
      {actions}
    </View>
  );
}
