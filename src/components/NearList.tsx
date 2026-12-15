import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, Link } from 'expo-router';
import { useRef, useState } from 'react';
import { type HostInstance, Pressable, Text, View } from 'react-native';

import { BestStreets } from '@/components/BestStreets';
import { DisplayRow } from '@/components/DisplayRow';
import { Chip } from '@/components/Chip';
import { ChipRow } from '@/components/ChipRow';
import { activeCount, filterArgs, type Filters } from '@/lib/filters';
import { moveFocus } from '@/lib/focus';
import type { LngLat } from '@/lib/geocoder';
import type { Located } from '@/lib/location';
import { DISTANCES, type From, FROM_LABEL, type Miles, milesText, type NearRow, nearWhat, roundPoint, type TrendRow, widerThan, withoutShown } from '@/lib/near';
import { loginHref } from '@/lib/next';
import type { NearStreet } from '@/lib/streets';
import { configured, supabase } from '@/lib/supabase';
import { c, s } from '@/lib/theme';

const LIT_ROWS = 10;
const ALL_ROWS = 20;
const TREND_ROWS = 5;

type Props = {
  origin: { from: From; point: LngLat } | null;
  /** What the person picked; null lets the app pick. */
  chosen: From | null;
  onChoose: (from: From) => void;
  miles: Miles;
  onMiles: (miles: Miles) => void;
  located: Located;
  onAskLocation: () => void;
  center: LngLat | null;
  place: { label: string } | null;
  signedIn: boolean;
  home: LngLat | null;
  homeFailed: boolean;
  homeLoading: boolean;
  onRetryHome: () => void;
  returnTo: string;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onOpen: (row: NearRow) => void;
  onOpenStreet: (row: NearStreet) => void;
  filters: Filters;
  onClearFilters: () => void;
};

// Keyed by person, so a cached home never shows to the next person who signs in on this browser.
export function useHome(userId: string | null) {
  return useQuery({
    queryKey: ['home', userId],
    enabled: configured && !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_home');
      if (error) throw error;
      return ((data as LngLat[])[0] ?? null) as LngLat | null;
    },
  });
}

function useNearby(origin: Props['origin'], miles: Miles, filters: Filters, litOnly: boolean) {
  const point = origin ? roundPoint(origin.point) : null;
  return useQuery({
    queryKey: ['near', point, miles, filters, litOnly],
    enabled: configured && !!point,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('nearby_displays', {
        ...filterArgs(filters),
        p_lng: point!.lng, p_lat: point!.lat, p_miles: miles, p_lit_only: litOnly || filters.flags.includes('lit'),
        p_limit: litOnly ? LIT_ROWS : ALL_ROWS + LIT_ROWS,
      });
      if (error) throw error;
      return data as NearRow[];
    },
  });
}

function useTrending(origin: Props['origin'], miles: Miles, filters: Filters) {
  const point = origin ? roundPoint(origin.point) : null;
  const { p_top: _, ...args } = filterArgs(filters);
  return useQuery({
    queryKey: ['trending', point, miles, filters],
    enabled: configured && !!point,
    // Counts over a whole day move slowly; every 5 minutes keeps the database light on busy nights.
    refetchInterval: 300_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('trending_near', { ...args, p_lng: point!.lng, p_lat: point!.lat, p_miles: miles, p_limit: TREND_ROWS });
      if (error) throw error;
      return data as TrendRow[];
    },
  });
}

/** Displays that at least 2 people starred, checked in lit or commented on since noon; hidden when there are none. */
function Trending({ origin, miles, filters, near, props }: { origin: Props['origin']; miles: Miles; filters: Filters; near: string; props: Props }) {
  const trend = useTrending(origin, miles, filters);
  if (trend.isError) {
    return (
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.error} role="alert">Could not load what is trending.</Text>
        <Pressable accessibilityRole="button" onPress={() => trend.refetch()} style={[s.btn, s.btnGhost]}>
          <Text style={s.btnGhostText}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  if (!trend.data?.length) return null;
  return (
    <View testID="trending">
      <Section title={`Trending tonight ${near}`} rows={trend.data} props={props} prefix="trend-row" />
    </View>
  );
}

function HomeSetup({ signedIn, located, center, returnTo, onSaved }: Pick<Props, 'signedIn' | 'located' | 'center' | 'returnTo'> & { onSaved: () => void }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: async (p: LngLat) => {
      const { error } = await supabase.rpc('set_home', { p_lng: Number(p.lng.toFixed(5)), p_lat: Number(p.lat.toFixed(5)) });
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['home'] });
      onSaved();
    },
  });
  if (!signedIn) {
    return (
      <View style={s.card}>
        <Text style={s.text}>Sign in to save your home and find lights near it.</Text>
        <Link href={loginHref(returnTo) as Href} style={[s.btn, s.btnGhost, s.btnGhostText]}>Sign in</Link>
      </View>
    );
  }
  return (
    <View style={s.card}>
      <Text style={s.text}>Save your home to find lights near it. Only you can see it.</Text>
      <Text style={s.dim}>Search your address first to move the map there, then use the map center.</Text>
      <View style={s.row}>
        {located.state === 'on' && (
          <Pressable accessibilityRole="button" onPress={() => save.mutate(located.point)} style={[s.btn, s.btnGhost]}>
            <Text style={s.btnGhostText}>Use my location</Text>
          </Pressable>
        )}
        {center && (
          <Pressable accessibilityRole="button" onPress={() => save.mutate(center)} style={[s.btn, s.btnGhost]}>
            <Text style={s.btnGhostText}>Use the map center</Text>
          </Pressable>
        )}
      </View>
      {save.isError && <Text style={s.error} role="alert">Could not save your home. Try again.</Text>}
    </View>
  );
}

export function RemoveHome({ onRemoved }: { onRemoved?: () => void }) {
  const qc = useQueryClient();
  const clear = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('clear_home');
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['home'] });
      onRemoved?.();
    },
  });
  return (
    <View style={s.row}>
      <Pressable accessibilityRole="button" onPress={() => clear.mutate()} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Remove my home</Text>
      </Pressable>
      {clear.isError && <Text style={s.error} role="alert">Could not remove it. Try again.</Text>}
    </View>
  );
}

function note(props: Props): string | null {
  const { origin, chosen, located } = props;
  if (!origin) return null;
  if (located.state === 'asking' && (chosen === null || chosen === 'me')) return 'Finding your location…';
  if (chosen === 'me' && located.state === 'refused')
    return 'Location is blocked for this site. Turn it on in your browser settings, then tap My location again.';
  if (origin.from === 'center' && (chosen === null || chosen === 'me') && located.state === 'refused')
    return 'Location is off, so distances are from the map center.';
  return null;
}

function Section({ title, rows, props, prefix = 'near-row' }: { title: string; rows: NearRow[]; props: Props; prefix?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text role="heading" aria-level={3} style={[s.h2, { marginTop: 8 }]}>{title}</Text>
      {rows.map((r) => (
        <DisplayRow key={r.id} row={r} testID={`${prefix}-${r.slug}`} hovered={props.hoveredId === r.id} onHover={props.onHover} onOpen={props.onOpen} />
      ))}
    </View>
  );
}

export function NearList(props: Props) {
  const { origin, chosen, onChoose, miles, onMiles, onAskLocation, place, home, signedIn } = props;
  const { filters, onClearFilters } = props;
  const lit = useNearby(origin, miles, filters, true);
  const all = useNearby(origin, miles, filters, false);
  const filtered = activeCount(filters) > 0;
  const from = origin?.from ?? null;
  const shown = chosen === 'home' && !home ? 'home' : from;
  const choices: From[] = ['me', 'home', 'center', ...(place ? (['place'] as From[]) : [])];
  const litRows = lit.data ?? [];
  const otherRows = withoutShown(all.data ?? [], litRows).slice(0, ALL_ROWS);
  const loading = lit.isPending || all.isPending;
  const failed = lit.isError || all.isError;
  const wider = widerThan(miles);
  const message = note(props);
  const near = from ? nearWhat(from, place?.label) : 'near you';
  const chips = useRef<Record<string, HostInstance | null>>({});
  const [said, setSaid] = useState('');
  // A pressed button that leaves the screen takes focus with it, so focus moves to the chip that shows the change.
  const settle = (chip: string, words = '') => {
    setSaid(words);
    moveFocus(chips.current[chip] ?? null);
  };
  const widen = (to: Miles) => {
    onMiles(to);
    settle(String(to));
  };

  return (
    <View style={{ gap: 8 }} testID="near-list">
      {/* The status line lives in the chip block, so it adds no gap while empty. */}
      <View>
        {/* One row, so the first results stay in view on a half-open phone sheet. */}
        <ChipRow testID="near-chips" name="distances" label="Distances from and distance">
          {choices.map((f) => (
            <Chip
              key={f}
              label={f === 'place' && place ? place.label : FROM_LABEL[f]}
              a11y={`From ${f === 'place' && place ? place.label : FROM_LABEL[f]}`}
              on={shown === f}
              ref={(el) => { chips.current[f] = el; }}
              onPress={() => {
                setSaid('');
                if (f === 'me') onAskLocation();
                onChoose(f);
              }}
            />
          ))}
          <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: c.line }} />
          {DISTANCES.map((d) => (
            <Chip
              key={d}
              label={milesText(d)}
              a11y={`Within ${milesText(d)}`}
              on={miles === d}
              ref={(el) => { chips.current[String(d)] = el; }}
              onPress={() => {
                setSaid('');
                onMiles(d);
              }}
            />
          ))}
        </ChipRow>
        <View role="status">{said ? <Text style={[s.dim, { marginTop: 8 }]}>{said}</Text> : null}</View>
      </View>
      {message && <Text style={s.dim} role="status">{message}</Text>}
      {shown === 'home' && props.homeFailed ? (
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={s.error} role="alert">Could not load your home.</Text>
          <Pressable accessibilityRole="button" onPress={props.onRetryHome} style={[s.btn, s.btnGhost]}>
            <Text style={s.btnGhostText}>Try again</Text>
          </Pressable>
        </View>
      ) : shown === 'home' && props.homeLoading ? (
        <Text style={s.dim} role="status">Loading your home…</Text>
      ) : (
        shown === 'home' && !home && <HomeSetup {...props} onSaved={() => settle('home', 'Saved your home.')} />
      )}
      {shown === 'home' && home && signedIn && <RemoveHome onRemoved={() => settle('home', 'Removed your home.')} />}

      {!configured ? null : !origin ? (
        <Text style={s.dim}>Finding displays near you…</Text>
      ) : failed ? (
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={s.error} role="alert">Could not load displays near you.</Text>
          <Pressable accessibilityRole="button" onPress={() => { lit.refetch(); all.refetch(); }} style={[s.btn, s.btnGhost]}>
            <Text style={s.btnGhostText}>Try again</Text>
          </Pressable>
        </View>
      ) : loading ? (
        <Text style={s.dim} role="status">Finding displays near you…</Text>
      ) : litRows.length + otherRows.length === 0 ? (
        <View style={s.card}>
          <Text style={s.text}>
            {filtered ? 'No displays match your filters' : 'No displays'} within {milesText(miles)}{filtered ? '.' : ' yet.'}
          </Text>
          {filtered && (
            <Pressable accessibilityRole="button" onPress={() => { onClearFilters(); settle(String(miles), 'Filters cleared.'); }} style={[s.btn, s.btnGhost]}>
              <Text style={s.btnGhostText}>Clear filters</Text>
            </Pressable>
          )}
          {wider && (
            <Pressable accessibilityRole="button" onPress={() => widen(wider)} style={[s.btn, s.btnGhost]}>
              <Text style={s.btnGhostText}>Look within {wider} miles</Text>
            </Pressable>
          )}
        </View>
      ) : (
        <>
          {litRows.length ? (
            <Section title={`Lit tonight ${near}`} rows={litRows} props={props} />
          ) : (
            <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <Text style={[s.dim, { flexShrink: 1 }]}>Nobody has seen lights on within {milesText(miles)} tonight yet.</Text>
              {wider && (
                <Pressable accessibilityRole="button" onPress={() => widen(wider)} style={[s.btn, s.btnGhost]}>
                  <Text style={s.btnGhostText}>Look within {wider} miles</Text>
                </Pressable>
              )}
            </View>
          )}
          <Trending origin={origin} miles={miles} filters={filters} near={near} props={props} />
          {/* Between the lit list and the rest: a street of lit houses beats one more house. */}
          <BestStreets point={origin.point} miles={miles} season={filters.season} near={near} onOpen={props.onOpenStreet} />
          {otherRows.length > 0 && <Section title={`${litRows.length ? 'More displays' : 'Displays'} ${near}`} rows={otherRows} props={props} />}
        </>
      )}
    </View>
  );
}
