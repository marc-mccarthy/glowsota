import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { SearchBox } from '@/components/SearchBox';
import type { Season } from '@/lib/filters';
import type { LngLat } from '@/lib/geocoder';
import type { Located } from '@/lib/location';
import type { Box } from '@/lib/mapView';
import { DISTANCES, type Miles } from '@/lib/near';
import {
  appleUrl, type Detour, DETOURS, type Goal, googleLegs, MAX_CANDIDATES, type Minutes, type PlannedRoute, planRoute,
  type RouteRequest, routeRequest, type RouteStop, routeSummary, type Settings, stopLabel, stopName, TIMES, type Where,
} from '@/lib/route';
import { router, type Router, type Travel } from '@/lib/router';
import { configured, supabase } from '@/lib/supabase';
import { c, s } from '@/lib/theme';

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
];
const ROUTING_TIMEOUT = 8000;

export type Place = LngLat & { label: string };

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
};

/** The routing service with a time limit, so a slow server falls back to the estimate instead of hanging. */
function timed(signal: AbortSignal): Router {
  const limit = () => AbortSignal.any([signal, AbortSignal.timeout(ROUTING_TIMEOUT)]);
  return {
    table: (points, travel) => router.table(points, travel, limit()),
    path: (points, travel) => router.path(points, travel, limit()),
  };
}

function usePlan(req: RouteRequest | null, season: Season) {
  return useQuery({
    queryKey: ['route', req, season],
    enabled: configured && !!req,
    staleTime: 5 * 60_000,
    retry: false,
    // The last route stays on screen while a changed one is planned.
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      planRoute(req!, {
        router: timed(signal),
        candidates: async (area, meters, goal) => {
          const { data, error } = await supabase
            .rpc('route_candidates', { p_area: area, p_meters: meters, p_goal: goal, p_season: season, p_limit: MAX_CANDIDATES })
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

function StopRow({ stop, n, onOpen }: { stop: RouteStop; n: number; onOpen: (s: RouteStop) => void }) {
  const detail = stopLabel(stop);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Stop ${n}: ${stopName(stop)}${detail ? `, ${detail}` : ''}. ${stop.kind === 'street' ? 'Show on the map' : 'Open'}`}
      testID={`route-stop-${n}`}
      onPress={() => onOpen(stop)}
      style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 52, paddingVertical: 4 }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#1a1300', fontWeight: '700' }}>{n}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.text, { fontWeight: '600' }]} numberOfLines={1}>{stopName(stop)}</Text>
        {detail ? <Text style={[s.dim, stop.lit > 0 && { color: c.glow }]}>{detail}</Text> : null}
      </View>
    </Pressable>
  );
}

function Result({ route, req, onOpen }: { route: PlannedRoute; req: RouteRequest; onOpen: (s: RouteStop) => void }) {
  const [apple, setApple] = useState(0);
  const points: LngLat[] = [...route.stops, ...(req.finish ? [req.finish] : [])];
  const legs = googleLegs(points, req.travel);
  const next = points[apple % points.length];
  return (
    <View style={{ gap: 12 }} testID="route-result">
      <View style={{ gap: 4 }}>
        <Text role="heading" style={s.h2}>Your lights route</Text>
        <Text style={s.text} testID="route-summary">{routeSummary(route)}</Text>
        {route.estimated ? <Text style={s.dim}>Times are estimates; your maps app has the exact drive.</Text> : null}
      </View>
      <View>
        {route.stops.map((stop, i) => <StopRow key={`${stop.kind}-${stop.id}`} stop={stop} n={i + 1} onOpen={onOpen} />)}
        {req.finish ? <Text style={[s.dim, { paddingLeft: 42 }]}>{req.where === 'home' ? 'Then back home' : 'Then on to your finish'}</Text> : null}
      </View>
      <View style={{ gap: 8 }}>
        {legs.map((url, i) => (
          <Button
            key={url}
            ghost={i > 0}
            icon="directions"
            title={legs.length === 1 ? 'Open in Google Maps' : `Google Maps, part ${i + 1} of ${legs.length}`}
            onPress={() => Linking.openURL(url)}
          />
        ))}
        <Button
          ghost
          title={`Apple Maps, stop ${(apple % points.length) + 1} of ${points.length}`}
          label={`Open stop ${(apple % points.length) + 1} of ${points.length} in Apple Maps`}
          onPress={() => {
            Linking.openURL(appleUrl(next, req.travel));
            setApple((n) => n + 1);
          }}
        />
      </View>
    </View>
  );
}

export function RoutePlanner({ box, located, onAskLocation, home, searched, season, quick, onRoute, onOpenStop, onClose }: Props) {
  const [set, setSet] = useState<Settings>({ where: 'area', goal: 'popular', minutes: 60, travel: 'drive', miles: 5, detour: 1 });
  const [place, setPlace] = useState<Place | null>(searched);
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  // The map area is taken when the person asks, so the map moving to show the route never plans again.
  const [area, setArea] = useState<Box | null>(null);
  const [asked, setAsked] = useState(false);
  const change = (next: Partial<Settings>) => setSet((now) => ({ ...now, ...next }));

  const [lastQuick, setLastQuick] = useState(0);
  if (quick !== lastQuick) {
    setLastQuick(quick);
    setSet((now) => ({ ...now, where: 'area' }));
    setArea(box);
    setAsked(true);
  }

  const wanted = routeRequest(set, { box: area, me: located.point, home, place, from, to });
  const req = asked && !('problem' in wanted) ? wanted : null;
  const plan = usePlan(req, season);
  const route = req ? plan.data ?? null : null;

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
            <Chip key={d} label={`${d} mi`} a11y={`Up to ${d} ${d === 1 ? 'mile' : 'miles'} off the way`} on={set.detour === d} onPress={() => change({ detour: d })} />
          ))}
        </Group>
      ) : set.where !== 'area' ? (
        <Group title="Distance">
          {DISTANCES.map((d: Miles) => (
            <Chip key={d} label={`${d} mi`} a11y={`Within ${d} ${d === 1 ? 'mile' : 'miles'}`} on={set.miles === d} onPress={() => change({ miles: d })} />
          ))}
        </Group>
      ) : null}

      <Group title="Goal">
        {GOALS.map((g) => <Chip key={g.key} label={g.label} on={set.goal === g.key} onPress={() => change({ goal: g.key })} />)}
      </Group>
      <Text style={s.dim}>{GOALS.find((g) => g.key === set.goal)!.hint}</Text>
      <Group title="Time">
        {TIMES.map((m: Minutes) => (
          <Chip key={String(m)} label={m ? `${m} min` : 'No limit'} on={set.minutes === m} onPress={() => change({ minutes: m })} />
        ))}
      </Group>
      <Group title="Travel">
        {(['drive', 'walk'] as Travel[]).map((t) => (
          <Chip key={t} label={t === 'drive' ? 'Drive' : 'Walk'} on={set.travel === t} onPress={() => change({ travel: t })} />
        ))}
      </Group>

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
      {req && plan.isPending ? (
        <View style={s.row} aria-live="polite">
          <ActivityIndicator color={c.glow} />
          <Text style={s.dim}>Planning your route…</Text>
        </View>
      ) : null}
      {req && plan.isError ? (
        <View style={s.card}>
          <Text style={s.error} role="alert">Could not plan a route. Check your connection and try again.</Text>
          <Button ghost title="Try again" onPress={() => plan.refetch()} />
        </View>
      ) : null}
      {req && route && !route.stops.length ? (
        <View style={s.card}>
          <Text style={s.text} role="status">
            {req.finish && req.where === 'trip'
              ? 'No time to stop on the way. Try more time or more miles off the way.'
              : 'No displays within reach here. Try more time, a wider distance or another area.'}
          </Text>
        </View>
      ) : null}
      {req && route && route.stops.length ? <Result key={JSON.stringify(req)} route={route} req={req} onOpen={onOpenStop} /> : null}
    </>
  );

  // Once there is a route it comes first, so a phone shows it without scrolling past the choices.
  return (
    <View style={{ gap: 14 }} testID="route-planner">
      <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Text style={[s.text, { color: c.glow }]}>‹ Back to the map</Text>
      </Pressable>
      {route?.stops.length ? <>{outcome}{form}</> : <>{form}{outcome}</>}
    </View>
  );
}
