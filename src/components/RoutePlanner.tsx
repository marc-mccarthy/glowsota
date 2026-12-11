import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type Ref, useEffect, useState } from 'react';
import { ActivityIndicator, type HostInstance, Linking, Pressable, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { useStartDrive } from '@/components/DriveMode';
import { PopularTours, YourTours } from '@/components/PopularTours';
import { RouteActions, StopRow } from '@/components/RouteParts';
import { SaveTour } from '@/components/SaveTour';
import { SearchBox } from '@/components/SearchBox';
import { useAnnounce } from '@/lib/announce';
import { useNow } from '@/lib/clock';
import { newTrip } from '@/lib/drive';
import type { Season } from '@/lib/filters';
import { findTreat, type LngLat, type Treat } from '@/lib/geocoder';
import type { Located } from '@/lib/location';
import type { Box } from '@/lib/mapView';
import { DISTANCES, type Miles, milesText } from '@/lib/near';
import {
  boxCenter, DATE_TIMES, type Detour, DETOURS, forGoal, type Goal, MAX_CANDIDATES, type Minutes, type PlannedRoute, planRoute,
  type RouteRequest, routeRequest, type RouteStop, routeSummary, type Settings, TIMES, type Where,
} from '@/lib/route';
import { router, type Travel, withTimeout } from '@/lib/router';
import { asTonight, leaveNote } from '@/lib/tonight';
import { estimateNote } from '@/lib/tours';
import { configured, supabase } from '@/lib/supabase';
import { c, s, screenReaderOnly } from '@/lib/theme';

const WHERE: { key: Where; label: string }[] = [
  { key: 'area', label: 'This map area' },
  { key: 'me', label: 'Around me' },
  { key: 'home', label: 'Around home' },
  { key: 'place', label: 'Around a place' },
  { key: 'trip', label: 'Start to finish' },
];
const GOALS: { key: Goal; label: string; hint: string }[] = [
  { key: 'popular', label: 'Most popular', hint: 'The best-loved displays: stars and lit check-ins.' },
  { key: 'lights', label: 'Most lights', hint: 'The most lit houses per minute, so bright streets win.' },
  { key: 'date', label: 'Date night', hint: 'A walk past walk-throughs and photo spots, ending at a cafe or dessert place nearby.' },
];
const TRIP_DATE_HINT = 'A walk past walk-throughs and photo spots, ending at your finish.';

const TREAT_TIMEOUT_MS = 5000;

export type Place = LngLat & { label: string };

/** How the planner opens from the Tonight card's Change: its settings, tonight's rules, and driving only on a cold night. */
export type Opening = { settings: Settings; place: Place | null; tonight: boolean; driveOnly: boolean };

type Props = {
  /** The map's visible area right now. */
  box: Box | null;
  located: Located;
  onAskLocation: () => void;
  home: LngLat | null;
  /** The place last chosen in the map's search box. */
  searched: Place | null;
  season: Season;
  /** Each new value plans "this map area" at once (the map's "Best route here" button). */
  quick: number;
  onRoute: (route: PlannedRoute | null) => void;
  onOpenStop: (stop: RouteStop) => void;
  onClose: () => void;
  /** The page sign-in returns to. */
  returnTo: string;
  opening?: Opening;
  /** The Back control, which takes focus when the planner opens. */
  backRef?: Ref<HostInstance>;
};

/** Plans a route, cached by its request, so the Tonight card and the planner share one answer. */
export function usePlan(req: RouteRequest | null, season: Season) {
  return useQuery({
    queryKey: ['route', req, season],
    enabled: configured && !!req,
    staleTime: 5 * 60_000,
    retry: false,
    // The last route stays on screen while a changed one is planned.
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      planRoute(req!, {
        router: withTimeout(router, signal),
        // A slow place search ends the walk back at the start, as a failed one does, instead of holding the route.
        treat: (at) => findTreat(at, AbortSignal.any([signal, AbortSignal.timeout(TREAT_TIMEOUT_MS)])),
        candidates: async (area, meters, goal, tonight) => {
          const { data, error } = await supabase
            .rpc('route_stops', { p_area: area, p_meters: meters, p_goal: goal, p_season: season, p_limit: MAX_CANDIDATES, p_tonight: tonight })
            .abortSignal(signal);
          if (error) throw error;
          return data as RouteStop[];
        },
      }, signal),
  });
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }} role="group" aria-label={title}>
      <Text style={[s.dim, { fontWeight: '600' }]}>{title}</Text>
      <View style={s.row}>{children}</View>
    </View>
  );
}

/** Date night's finish, ringed as on the map so it does not read as part of the last stop. Photon rarely knows opening hours, so the person checks them before walking there. */
function TreatRow({ treat }: { treat: Treat }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }} testID="route-treat">
      <View style={{ width: 30, alignItems: 'center', paddingTop: 2 }}>
        <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 4, borderColor: c.route }} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.dim}>Finish: warm up at</Text>
        <Text style={[s.text, { fontWeight: '600' }]}>{treat.name}</Text>
        {treat.address ? <Text style={s.dim}>{treat.address}</Text> : null}
        <Pressable accessibilityRole="link" accessibilityLabel={`Check the hours for ${treat.name}`} onPress={() => Linking.openURL(treat.hoursUrl)}
          style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={[s.text, { color: c.glow, textDecorationLine: 'underline' }]}>Check hours</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Result({ route, req, season, returnTo, onOpen }: { route: PlannedRoute; req: RouteRequest; season: Season; returnTo: string; onOpen: (s: RouteStop) => void }) {
  const end = route.treat ?? req.finish;
  const points: LngLat[] = [...route.stops, ...(end ? [end] : [])];
  const loop = !!req.finish && req.finish.lng === req.start.lng && req.finish.lat === req.start.lat;
  const startDrive = useStartDrive();
  const back = req.where === 'home' ? 'Then back home' : loop ? 'Then back to the start' : 'Then on to your finish';
  const then = req.goal === 'date' && loop && !route.treat ? `${back}: no cafe or dessert place is a short walk from the last stop.` : back;
  const now = useNow();
  const leave = leaveNote(route, now);
  return (
    <View style={{ gap: 12 }} testID="route-result">
      <View style={{ gap: 4 }}>
        <Text role="heading" style={s.h2}>Your lights route</Text>
        <Text style={s.text} testID="route-summary">{routeSummary(route)}</Text>
        {leave ? <Text style={s.text} testID="route-leave">{leave}</Text> : null}
        {route.estimated ? <Text style={s.dim}>{estimateNote(req.travel)}</Text> : null}
      </View>
      <View>
        {route.stops.map((stop, i) => <StopRow key={`${stop.kind}-${stop.id}`} stop={stop} n={i + 1} onOpen={onOpen} />)}
        {route.treat ? <TreatRow treat={route.treat} /> : req.finish ? <Text style={[s.dim, { paddingLeft: 42 }]}>{then}</Text> : null}
      </View>
      <Button title="Start" label="Start: go stop by stop in drive mode" onPress={() => startDrive(newTrip(route.stops, req.travel, req.start, end, route.treat?.name))} />
      <RouteActions points={points} travel={req.travel} />
      <SaveTour route={route} req={req} season={season} returnTo={returnTo} />
    </View>
  );
}

export function RoutePlanner({ box, located, onAskLocation, home, searched, season, quick, onRoute, onOpenStop, onClose, returnTo, opening, backRef }: Props) {
  const [set, setSet] = useState<Settings>(opening?.settings ?? { where: 'area', goal: 'popular', minutes: 60, travel: 'drive', miles: 5, detour: 1 });
  const [place, setPlace] = useState<Place | null>(opening?.place ?? searched);
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  // The map area is taken when the person asks, so the map moving to show the route never plans again.
  const [area, setArea] = useState<Box | null>(null);
  const [asked, setAsked] = useState(false);
  const tonight = opening?.tonight ?? false;
  const change = (next: Partial<Settings>) => setSet((now) => forGoal({ ...now, ...next }));

  const [lastQuick, setLastQuick] = useState(0);
  if (quick !== lastQuick) {
    setLastQuick(quick);
    setSet((now) => ({ ...now, where: 'area' }));
    setArea(box);
    setAsked(true);
  }

  const wanted = routeRequest(set, { box: area, me: located.point, home, place, from, to });
  const req = asked && !('problem' in wanted) ? (tonight ? asTonight(wanted) : wanted) : null;
  const plan = usePlan(req, season);
  const route = req ? plan.data ?? null : null;
  const emptyText = req?.finish && req.where === 'trip'
    ? 'No time to stop on the way. Try more time or more miles off the way.'
    : 'No displays within reach here. Try more time, a wider distance or another area.';
  const ready = route && !plan.isPending ? route : null;
  useAnnounce(ready ? (ready.stops.length ? `Your lights route: ${routeSummary(ready)}` : emptyText) : null, ready);

  useEffect(() => {
    onRoute(route);
  }, [route, onRoute]);
  useEffect(() => () => onRoute(null), [onRoute]);

  const go = () => {
    setArea(box);
    setAsked(true);
  };
  const problem = asked && 'problem' in wanted ? wanted.problem : null;
  const where = WHERE.filter((w) => w.key !== 'home' || home);

  const form = (
    <View style={{ gap: 14 }}>
      <Text role="heading" style={s.h2}>{route?.stops.length ? 'Change the route' : 'Plan a lights route'}</Text>
      <Group title="Where">
        {where.map((w) => <Chip key={w.key} label={w.label} on={set.where === w.key} onPress={() => change({ where: w.key })} />)}
      </Group>
      {set.where === 'place' ? (
        <SearchBox near={place ?? located.point} label="Place to plan around" placeholder="Search a place or address" listHeight={260}
          onChoose={(row) => setPlace({ lng: row.lng, lat: row.lat, label: row.label })} onClear={() => setPlace(null)} />
      ) : null}
      {set.where === 'trip' ? (
        <View style={{ gap: 8 }}>
          <SearchBox near={located.point} label="Start" placeholder={located.point ? 'Start: my location' : 'Start: search a place'} listHeight={260}
            onChoose={(row) => setFrom({ lng: row.lng, lat: row.lat, label: row.label })} onClear={() => setFrom(null)} />
          <SearchBox near={from ?? located.point} label="Finish" placeholder="Finish: search a place" listHeight={260}
            onChoose={(row) => setTo({ lng: row.lng, lat: row.lat, label: row.label })} onClear={() => setTo(null)} />
        </View>
      ) : null}
      {set.where === 'trip' ? (
        <Group title="How far off the way">
          {DETOURS.map((d: Detour) => (
            <Chip key={d} label={milesText(d)} a11y={`Up to ${milesText(d)} off the way`} on={set.detour === d} onPress={() => change({ detour: d })} />
          ))}
        </Group>
      ) : set.where !== 'area' ? (
        <Group title="Distance">
          {DISTANCES.map((d: Miles) => (
            <Chip key={d} label={milesText(d)} a11y={`Within ${milesText(d)}`} on={set.miles === d} onPress={() => change({ miles: d })} />
          ))}
        </Group>
      ) : null}

      <Group title="Goal">
        {GOALS.filter((g) => g.key !== 'date' || !opening?.driveOnly).map((g) => <Chip key={g.key} label={g.label} on={set.goal === g.key} onPress={() => change({ goal: g.key })} />)}
      </Group>
      <Text style={s.dim}>{set.goal === 'date' && set.where === 'trip' ? TRIP_DATE_HINT : GOALS.find((g) => g.key === set.goal)!.hint}</Text>
      <Group title="Time">
        {(set.goal === 'date' ? DATE_TIMES : TIMES).map((m: Minutes) => (
          <Chip key={String(m)} label={m ? `${m} min` : 'No limit'} on={set.minutes === m} onPress={() => change({ minutes: m })} />
        ))}
      </Group>
      {tonight ? <Text style={s.dim}>Tonight: only lights seen this season, not reported dark, and on when you get there.</Text> : null}
      <Group title="Travel">
        {((opening?.driveOnly ? ['drive'] : set.goal === 'date' ? ['walk'] : ['drive', 'walk']) as Travel[]).map((t) => (
          <Chip key={t} label={t === 'drive' ? 'Drive' : 'Walk'} on={set.travel === t} onPress={() => change({ travel: t })} />
        ))}
      </Group>
      {opening?.driveOnly ? <Text style={s.dim}>Too cold to walk tonight, so walking and Date night are off.</Text> : null}

      <Button title={set.where === 'area' && route ? 'Plan for this map area again' : 'Plan route'} onPress={go} busy={plan.isFetching} />
    </View>
  );

  const outcome = (
    <>
      {problem ? (
        <View style={s.card}>
          <Text style={s.text} role="alert">{problem}</Text>
          {set.where !== 'area' && located.state !== 'on' && (set.where === 'me' || set.where === 'trip') ? (
            <Button ghost title={located.state === 'asking' ? 'Finding you…' : 'Use my location'} onPress={onAskLocation} disabled={located.state === 'asking'} />
          ) : null}
        </View>
      ) : null}
      {/* One status region that stays on the page, so planning, an empty plan and a ready route are each read out. */}
      <View role="status" accessibilityLiveRegion="polite" style={{ gap: 14 }}>
        {req && plan.isPending ? (
          <View style={s.row}>
            <ActivityIndicator color={c.glow} />
            <Text style={s.dim}>Planning your route…</Text>
          </View>
        ) : null}
        {req && route && !route.stops.length ? (
          <View style={s.card}>
            <Text style={s.text}>{emptyText}</Text>
          </View>
        ) : null}
        {req && !!route?.stops.length && !plan.isPending ? <Text style={screenReaderOnly}>Your lights route: {routeSummary(route)}</Text> : null}
      </View>
      {req && plan.isError ? (
        <View style={s.card}>
          <Text style={s.error} role="alert">Could not plan a route. Check your connection and try again.</Text>
          <Button ghost title="Try again" onPress={() => plan.refetch()} />
        </View>
      ) : null}
      {req && route && route.stops.length ? <Result key={JSON.stringify(req)} route={route} req={req} season={season} returnTo={returnTo} onOpen={onOpenStop} /> : null}
    </>
  );

  // Once there is a route it comes first, so a phone shows it without scrolling past the choices.
  return (
    <View style={{ gap: 14 }} testID="route-planner">
      <Pressable ref={backRef} accessibilityRole="button" onPress={onClose} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Text style={s.text}>‹ Back to the map</Text>
      </Pressable>
      {route?.stops.length ? <>{outcome}{form}</> : <>{form}{outcome}<YourTours /><PopularTours near={located.point ?? boxCenter(box)} season={season} /></>}
    </View>
  );
}
