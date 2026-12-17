import { useQuery } from '@tanstack/react-query';
import { type Href, router, Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/Button';
import { DisplayRow } from '@/components/DisplayRow';
import Map from '@/components/Map';
import { awardLine, type BestBlock, type CityPage, cityLine, citySlug, cityTitle, cityView, isCityPath } from '@/lib/city';
import { formatAt } from '@/lib/mapView';
import { type NearStreet, streetName } from '@/lib/streets';
import { configured, supabase } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import type { Pin } from '@/lib/types';
import { useTabTitle } from '@/lib/tabTitle';

type CityStreet = Omit<NearStreet, 'meters'>;

const mapAt = (lng: number, lat: number, zoom: number, f?: string) =>
  `/?at=${formatAt({ lng, lat, zoom })}${f ? `&f=${f}` : ''}` as Href;

function useCity(state: string, city: string, enabled: boolean) {
  const args = { p_state: state, p_city: city };
  const page = useQuery({
    queryKey: ['city', state, city],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('city_page', args);
      if (error) throw error;
      return data as CityPage | null;
    },
  });
  const found = enabled && !!page.data;
  const streets = useQuery({
    queryKey: ['city-streets', state, city],
    enabled: found,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('city_streets', args);
      if (error) throw error;
      return data as CityStreet[];
    },
  });
  const award = useQuery({
    queryKey: ['best-block', state, city],
    enabled: found,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('best_block', args);
      if (error) throw error;
      return ((data as BestBlock[])[0] ?? null) as BestBlock | null;
    },
  });
  return { page, streets, award };
}

function Missing() {
  return (
    <View style={[s.screen, s.pad]} testID="city-missing">
      <Text style={s.text}>No lights are listed for this city yet. Know a display here? Add it to the map.</Text>
      <Button title="Add a display" onPress={() => router.push('/add')} />
      <Button ghost title="Back to the map" onPress={() => router.replace('/')} />
    </View>
  );
}

function StreetRow({ row, city, onOpen }: { row: CityStreet; city: string; onOpen: () => void }) {
  const label = [`${row.display_count} displays`, row.lit_tonight ? `${row.lit_tonight} lit tonight` : null].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${streetName(row.name, city)}, ${label}. Show on the map`}
      onPress={onOpen}
      style={{ paddingVertical: 10, paddingHorizontal: 8, minHeight: 44, borderRadius: 12 }}>
      <Text style={[s.text, { fontWeight: '600' }]}>{streetName(row.name, city)}</Text>
      <Text style={[s.dim, row.lit_tonight > 0 && { color: c.glow }]}>{label}</Text>
    </Pressable>
  );
}

export default function CityScreen() {
  const params = useLocalSearchParams<{ state: string; city: string }>();
  const { height } = useWindowDimensions();
  const valid = isCityPath(params.state, params.city);
  const state = valid ? params.state.toUpperCase() : '';
  const city = valid ? citySlug(params.city)! : '';
  const { page, streets, award } = useCity(state, city, configured && valid);
  const p = page.data;
  useTabTitle(p ? cityTitle(p.name, p.state) : 'Christmas lights');

  if (!configured) return <Text style={[s.pad, s.error]} role="alert">Not connected: set the Supabase keys in .env</Text>;
  if (!valid) return <Missing />;
  if (page.isLoading) {
    return (
      <View style={[s.screen, s.pad, s.row]} aria-live="polite">
        <ActivityIndicator color={c.glow} />
        <Text style={s.dim}>Loading the city…</Text>
      </View>
    );
  }
  if (page.isError) {
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.error} role="alert">Could not load this city. Check your connection and try again.</Text>
        <Button title="Try again" onPress={() => page.refetch()} />
      </View>
    );
  }
  if (!p) return <Missing />;

  const view = cityView(p.bounds);
  const open = (pin: Pin) => router.push(`/d/${encodeURIComponent(pin.slug)}` as Href);
  const best = award.data;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={s.screen} contentContainerStyle={{ paddingBottom: 24 }}>
      <Stack.Screen options={{ title: cityTitle(p.name, p.state) }} />
      <View style={{ height: Math.max(220, Math.min(380, height * 0.35)) }} testID="city-map">
        <Map pins={p.top} center={[view.lng, view.lat]} zoom={view.zoom} onPinPress={open} />
      </View>
      <View style={s.pad} testID="city-page">
        <View style={{ gap: 4 }}>
          <Text role="heading" style={s.h1}>{cityTitle(p.name, p.state)}</Text>
          <Text style={s.dim} testID="city-line">{cityLine(p)}</Text>
        </View>
        {award.isError && (
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.error} role="alert">Could not load the Best block.</Text>
            <Button ghost title="Try again" onPress={() => award.refetch()} />
          </View>
        )}
        {best && (
          <View style={[s.card, { gap: 6 }]} testID="best-block">
            <Text role="heading" aria-level={2} style={s.h2}>★ Best block in {p.name}</Text>
            <Text style={s.text}>{awardLine(best, p.name)}</Text>
            <Text style={s.dim}>Chosen from the stars, lit-tonight check-ins and photos of its displays.</Text>
            <Button ghost title="Show the block on the map" onPress={() => router.push(mapAt(best.lng, best.lat, 16))} />
          </View>
        )}
        <Button title="See all lights on the map" onPress={() => router.push(mapAt(view.lng, view.lat, view.zoom))} />
        {p.contest_count > 0 && (
          <Button
            ghost
            title="See city contest entries on the map"
            onPress={() => router.push(mapAt(view.lng, view.lat, view.zoom, 'contest'))}
          />
        )}
        <Text role="heading" aria-level={2} style={[s.h2, { marginTop: 8 }]}>Top rated</Text>
        <View testID="city-top">
          {p.top.map((pin) => (
            <DisplayRow key={pin.id} row={pin} testID={`city-row-${pin.slug}`} onOpen={open} />
          ))}
        </View>
        {streets.isError ? (
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.error} role="alert">Could not load the best streets.</Text>
            <Button ghost title="Try again" onPress={() => streets.refetch()} />
          </View>
        ) : streets.data?.length ? (
          <View testID="city-streets">
            <Text role="heading" aria-level={2} style={[s.h2, { marginTop: 8 }]}>Best streets in {p.name}</Text>
            {streets.data.map((row) => (
              <StreetRow key={row.id} row={row} city={p.name} onOpen={() => router.push(mapAt(row.lng, row.lat, 16))} />
            ))}
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}
