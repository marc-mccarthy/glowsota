import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pressable, Text, View } from 'react-native';

import type { LngLat } from '@/lib/geocoder';
import type { Box } from '@/lib/mapView';
import { type Miles, roundPoint } from '@/lib/near';
import { HALO_ZOOM, type HotStreet, type Neighborhood, type NearStreet, STREET_MIN_ZOOM, streetLabel, streetName } from '@/lib/streets';
import { configured, supabase } from '@/lib/supabase';
import { c, s } from '@/lib/theme';

const ROWS = 5;
// The views behind these refresh every 15 minutes.
const REFRESH = 5 * 60_000;

function boxArgs(box: Box) {
  return { min_lng: box.minLng, min_lat: box.minLat, max_lng: box.maxLng, max_lat: box.maxLat };
}

/** Hot streets and light neighborhoods in view, loaded only at zooms where the map draws them. */
export function useMapStreets(box: Box | null, zoom: number, season: string) {
  const streets = useQuery({
    queryKey: ['hot-streets', box, season],
    enabled: configured && !!box && zoom >= STREET_MIN_ZOOM,
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('hot_streets_in_bbox', { ...boxArgs(box!), p_season: season });
      if (error) throw error;
      return data as HotStreet[];
    },
  });
  const neighborhoods = useQuery({
    queryKey: ['neighborhoods', box, season],
    enabled: configured && !!box && zoom >= HALO_ZOOM.min && zoom < HALO_ZOOM.max,
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('light_neighborhoods_in_bbox', { ...boxArgs(box!), p_season: season });
      if (error) throw error;
      return data as Neighborhood[];
    },
  });
  return { streets: streets.data, neighborhoods: neighborhoods.data, failed: streets.isError || neighborhoods.isError };
}

type Props = { point: LngLat; miles: Miles; season: string; near: string; onOpen: (row: NearStreet) => void };

/** "The best streets near you": the brightest hot streets within the chosen distance. */
export function BestStreets({ point, miles, season, near, onOpen }: Props) {
  const at = roundPoint(point);
  const list = useQuery({
    queryKey: ['best-streets', at, miles, season],
    enabled: configured,
    refetchInterval: REFRESH,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('hot_streets_near', { p_lng: at.lng, p_lat: at.lat, p_miles: miles, p_season: season, p_limit: ROWS });
      if (error) throw error;
      return data as NearStreet[];
    },
  });

  // A short list that is only there when it helps; the display lists already cover the empty case.
  if (list.isPending || (list.data && !list.data.length)) return null;
  return (
    <View style={{ gap: 2 }} testID="best-streets">
      <Text role="heading" aria-level={3} style={[s.h2, { marginTop: 8 }]}>Best streets {near}</Text>
      {list.isError ? (
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={s.error} role="alert">Could not load the best streets.</Text>
          <Pressable accessibilityRole="button" onPress={() => list.refetch()} style={[s.btn, s.btnGhost]}>
            <Text style={s.btnGhostText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        list.data!.map((row) => (
          <Pressable
            key={row.id}
            accessibilityRole="button"
            accessibilityLabel={`${streetName(row.name, row.city)}, ${streetLabel(row)}. Show on the map`}
            onPress={() => onOpen(row)}
            testID={`street-row-${row.id}`}
            style={({ hovered }: { hovered?: boolean }) => ({
              flexDirection: 'row', gap: 12, alignItems: 'center', padding: 8, minHeight: 56, borderRadius: 12,
              backgroundColor: hovered ? c.card : 'transparent', borderWidth: 1, borderColor: hovered ? c.line : 'transparent',
            })}>
            {/* A short glowing stroke, the way hot streets look on the map. */}
            <View style={{ width: 56, height: 40, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 40, height: 6, borderRadius: 3, backgroundColor: c.glow, boxShadow: `0 0 10px 3px ${c.glow}99` }} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[s.text, { fontWeight: '600' }]} numberOfLines={1}>{streetName(row.name, row.city)}</Text>
              <Text style={[s.dim, row.lit_tonight > 0 && { color: c.glow }]}>{streetLabel(row)}</Text>
            </View>
          </Pressable>
        ))
      )}
    </View>
  );
}
