import { useQuery } from '@tanstack/react-query';
import { type Href, Link, router } from 'expo-router';
import { Text, View } from 'react-native';

import Map from '@/components/Map';
import { loginHref } from '@/lib/next';
import { configured, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { METRO, type Pin } from '@/lib/types';

export default function MapScreen() {
  const session = useSession();
  const pins = useQuery({
    queryKey: ['pins'],
    enabled: configured,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('displays_in_bbox', {
        min_lng: METRO.minLng, min_lat: METRO.minLat, max_lng: METRO.maxLng, max_lat: METRO.maxLat,
      });
      if (error) throw error;
      return data as Pin[];
    },
  });
  const lit = pins.data?.filter((p) => p.lit_state === 'lit').length ?? 0;

  return (
    <View style={s.screen}>
      <Map pins={pins.data} onPinPress={(p) => router.push(`/d/${p.slug}`)} />
      <View pointerEvents="box-none" style={{ position: 'absolute', top: 12, left: 12, right: 12, gap: 8 }}>
        <View style={[s.card, s.row, { justifyContent: 'space-between' }]}>
          <View>
            <Text style={[s.h2, { color: c.glow }]}>Glowsota</Text>
            <Text style={s.dim}>
              {!configured ? 'Not connected: set the Supabase keys in .env' : pins.isError ? 'Could not load displays' : pins.isLoading ? 'Loading displays' : `${pins.data?.length ?? 0} displays, ${lit} lit tonight`}
            </Text>
          </View>
          <View style={s.row}>
            <Link href="/about" style={s.dim}>Rules</Link>
            <Link href={session ? '/add' : (loginHref('/add') as Href)} style={[s.btn, s.btnText]}>+ Add lights</Link>
          </View>
        </View>
      </View>
    </View>
  );
}
