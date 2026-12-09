import { useQuery } from '@tanstack/react-query';
import { type Href, Link } from 'expo-router';
import { Text, View } from 'react-native';

import type { Season } from '@/lib/filters';
import type { LngLat } from '@/lib/geocoder';
import { formatMiles, roundPoint } from '@/lib/near';
import { starText } from '@/lib/stars';
import { configured, hasEmail, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { byLine, type MyTour, stopCount, type TourRow } from '@/lib/tours';

/** The signed-in person's own tours, newest first. */
export function useMyTours(enabled = true) {
  const session = useSession();
  const userId = hasEmail(session) ? session.user.id : null;
  return useQuery({
    queryKey: ['my-tours', userId],
    enabled: configured && enabled && !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.from('tours').select('id, name, stops')
        .eq('created_by', userId!).order('created_at', { ascending: false }).limit(20);
      if (error) throw error;
      return data as MyTour[];
    },
  });
}

/** "Your tours" in the planner, so a tour saved before dinner is one tap away at night. */
export function YourTours() {
  const q = useMyTours();
  if (q.isError) return <Text style={s.error} role="alert">Could not load your tours.</Text>;
  if (!q.data?.length) return null;
  return (
    <View style={{ gap: 6 }} testID="your-tours">
      <Text role="heading" style={[s.text, { fontWeight: '700' }]}>Your tours</Text>
      {q.data.map((t) => (
        <Link key={t.id} href={`/tour/${t.id}` as Href} style={{ minHeight: 44, paddingVertical: 6 }}>
          <Text style={[s.text, { fontWeight: '600', color: c.glow }]} numberOfLines={1}>{t.name}</Text>
          <Text style={s.dim}>{` · ${stopCount(t.stops.length)}`}</Text>
        </Link>
      ))}
    </View>
  );
}

/** Tours other people saved near a point, the most starred first. Shows nothing until there are some. */
export function PopularTours({ near, season }: { near: LngLat | null; season: Season }) {
  // About 100 m is close enough to list tours, and keeps where someone is out of the request.
  const at = near ? roundPoint(near) : null;
  const q = useQuery({
    queryKey: ['popular-tours', at, season],
    enabled: configured && !!at,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('popular_tours', { p_lng: at!.lng, p_lat: at!.lat, p_season: season, p_limit: 5 });
      if (error) throw error;
      return data as TourRow[];
    },
  });
  if (q.isError) return <Text style={s.error} role="alert">Could not load popular tours nearby.</Text>;
  if (!q.data?.length) return null;
  return (
    <View style={{ gap: 6 }} testID="popular-tours">
      <Text role="heading" style={[s.text, { fontWeight: '700' }]}>Or take a popular tour</Text>
      {q.data.map((t) => (
        <Link key={t.id} href={`/tour/${t.id}` as Href} style={{ minHeight: 52, paddingVertical: 6 }}>
          <View style={{ gap: 2 }}>
            <Text style={[s.text, { fontWeight: '600', color: c.glow }]} numberOfLines={1}>{t.name}</Text>
            <Text style={s.dim}>
              {[stopCount(t.stops), starText(t.star_count), byLine(t.handle), `${formatMiles(t.meters)} away`, t.is_demo ? 'sample' : null].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </Link>
      ))}
    </View>
  );
}
