import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type Href, Link, router, useIsFocused, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type HostInstance, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useMapStreets } from '@/components/BestStreets';
import { Button } from '@/components/Button';
import { DisplayView, useDisplay } from '@/components/DisplayView';
import { FilterBar } from '@/components/FilterBar';
import { Icon } from '@/components/Icon';
import Map from '@/components/Map';
import { NearList, useHome } from '@/components/NearList';
import { type Opening, RoutePlanner } from '@/components/RoutePlanner';
import { SearchBox } from '@/components/SearchBox';
import { Sheet } from '@/components/Sheet';
import { TonightCard, TonightHidden, useTonightHidden } from '@/components/TonightCard';
import { filterArgs, type Filters, formatFilters, NO_FILTERS, parseFilters } from '@/lib/filters';
import type { LngLat } from '@/lib/geocoder';
import { moveFocus } from '@/lib/focus';
import { HEAT_MAX_ZOOM, type HeatCell, heatCell, heatTooWide } from '@/lib/heat';
import { useLocation } from '@/lib/location';
import { MAX_PINS } from '@/lib/mapFiles';
import { useMapPins } from '@/lib/useMapPins';
import { type Box, formatAt, paddedBox, parseAt, PEEK, type Snap, snapHeights, TONIGHT_PEEK } from '@/lib/mapView';
import { type From, type Miles, type NearRow, origin } from '@/lib/near';
import { loginHref } from '@/lib/next';
import type { Suggestion } from '@/lib/search';
import type { PlannedRoute, RouteStop } from '@/lib/route';
import { configured, hasEmail, supabase, useSession } from '@/lib/supabase';
import { c, s, shadow } from '@/lib/theme';
import { track } from '@/lib/telemetry';
import { followCenter, useEvening } from '@/lib/tonight';
import type { Pin } from '@/lib/types';
import { useTabTitle } from '@/lib/tabTitle';

const PANEL_WIDTH = 400;

type Focus = { lng: number; lat: number; zoom?: number };

function summary(pins: Pin[], filtered: boolean) {
  if (filtered && !pins.length) return 'No displays here match your filters';
  // At the drawing limit the true count and its lit ones are unknown, so the line says so instead of a wrong number.
  if (pins.length >= MAX_PINS) return `Over ${MAX_PINS} ${filtered ? 'matching ' : ''}displays here. Zoom in to see them all.`;
  const lit = pins.filter((p) => p.lit_state === 'lit').length;
  return `${pins.length} ${filtered ? 'matching ' : ''}${pins.length === 1 ? 'display' : 'displays'}, ${lit} lit tonight`;
}

export default function MapScreen() {
  useTabTitle('Lit & Found');
  const session = useSession();
  const params = useLocalSearchParams<{ at?: string; d?: string; f?: string }>();
  const { width, height: windowHeight } = useWindowDimensions();
  // On the phone apps the map runs under the status bar; the floating search and the sheet's full stop sit below it.
  const { top: topInset } = useSafeAreaInsets();
  const height = windowHeight - topInset;
  const phone = width < 768;
  const slug = typeof params.d === 'string' && params.d ? params.d : undefined;
  useEffect(() => track('map_opened'), []);

  // The view in the URL is read once; after that the map owns it and writes it back.
  const [start] = useState(() => parseAt(params.at));
  const [flyToDisplay] = useState(() => !start && !!slug);
  const [box, setBox] = useState<Box | null>(null);
  const [zoom, setZoom] = useState(0);
  const [filters, setFilters] = useState<Filters>(() => parseFilters(params.f));
  const [snap, setSnap] = useState<Snap>(slug ? 'half' : 'peek');
  const [picked, setPicked] = useState<Focus | null>(null);
  const [center, setCenter] = useState<LngLat | null>(null);
  const [searched, setSearched] = useState<(LngLat & { label: string }) | null>(null);
  const [chosen, setChosen] = useState<From | null>(null);
  const [miles, setMiles] = useState<Miles>(5);
  const [hovered, setHovered] = useState<string | null>(null);
  const [bounds, setBounds] = useState<Box | null>(null);
  const [planning, setPlanning] = useState(false);
  const [quick, setQuick] = useState(0);
  const [route, setRoute] = useState<PlannedRoute | null>(null);
  const [opening, setOpening] = useState<Opening | undefined>(undefined);
  // Tonight's start when location is refused: the map center, moved only once the map settles a mile away.
  const [tonightCenter, setTonightCenter] = useState<LngLat | null>(null);
  const [heatOn, setHeatOn] = useState(false);
  const { located, ask } = useLocation(!slug);
  const home = useHome(hasEmail(session) ? session.user.id : null);
  const pushedEntry = useRef(false);
  // Opening or closing a display or the planner swaps the panel, so focus goes to the top of what replaced it.
  const panel = slug ? 'display' : planning ? 'planner' : 'map';
  const shownPanel = useRef(panel);
  const displayBack = useRef<HostInstance>(null);
  const plannerBack = useRef<HostInstance>(null);
  const planButton = useRef<HostInstance>(null);
  useEffect(() => {
    if (shownPanel.current === panel) return;
    shownPanel.current = panel;
    moveFocus({ display: displayBack, planner: plannerBack, map: planButton }[panel].current);
  }, [panel]);
  const lastView = useRef<string | null>(null);
  // The map stays mounted under other pages; only the page on top may write its URL.
  const focused = useIsFocused();
  // The map's own route: `router.setParams` writes to whichever page is on top, and the map can finish moving after another page opened.
  const navigation = useNavigation<{ setParams: (p: Record<string, string | undefined>) => void }>();
  const display = useDisplay(slug);
  const lng = flyToDisplay ? display.data?.lng : undefined;
  const lat = flyToDisplay ? display.data?.lat : undefined;
  const linked = useMemo(() => (lng !== undefined && lat !== undefined ? { lng, lat, zoom: 15 } : null), [lng, lat]);

  // The browser's Back can close the display, so the sheet follows the URL rather than the close button.
  const [shownSlug, setShownSlug] = useState(slug);
  if (slug !== shownSlug) {
    setShownSlug(slug);
    if (!slug) setSnap('peek');
  }

  // Going back restores the URL from before the display opened; keep the map's current view and filters in it.
  const f = formatFilters(filters) || undefined;
  useEffect(() => {
    if (slug || !focused) return;
    pushedEntry.current = false;
    if (lastView.current && params.at !== lastView.current) navigation.setParams({ at: lastView.current });
    if ((params.f || undefined) !== f) navigation.setParams({ f });
  }, [slug, params.at, params.f, f, focused, navigation]);

  const pins = useMapPins(box, filters, display);

  const glow = useMapStreets(box, zoom, filters.season);

  const cell = heatCell(zoom);
  const { p_top: _, ...heatArgs } = filterArgs(filters);
  const heatWide = !!box && heatTooWide(box);
  const heat = useQuery({
    queryKey: ['heat', box, cell, filters],
    enabled: configured && !!box && heatOn && zoom < HEAT_MAX_ZOOM && !heatWide,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('display_heat', {
        min_lng: box!.minLng, min_lat: box!.minLat, max_lng: box!.maxLng, max_lat: box!.maxLat, p_cell: cell, ...heatArgs,
      });
      if (error) throw error;
      return data as HeatCell[];
    },
  });

  const showDisplay = (next: string) => {
    // Expo Router replaces history when only params change; a new entry lets the browser's Back close the display.
    if (Platform.OS === 'web' && !slug) {
      window.history.pushState(window.history.state, '');
      pushedEntry.current = true;
    }
    router.setParams({ d: next });
    if (snap === 'peek') setSnap('half');
  };
  const open = (pin: Pin) => {
    showDisplay(pin.slug);
    if (phone) setPicked({ lng: pin.lng, lat: pin.lat });
  };
  const close = () => {
    if (pushedEntry.current) window.history.back();
    else router.setParams({ d: undefined });
  };
  const changeFilters = (next: Filters) => {
    setFilters(next);
    navigation.setParams({ f: formatFilters(next) || undefined });
  };
  const choose = (row: Suggestion) => {
    if (row.kind === 'display') showDisplay(row.slug);
    else if (slug) close();
    setSearched(row.kind === 'display' ? null : { lng: row.lng, lat: row.lat, label: row.label });
    if (row.kind !== 'display') setChosen('place');
    setPicked({ lng: row.lng, lat: row.lat, zoom: row.zoom });
  };
  const clearSearch = () => {
    setSearched(null);
    if (chosen === 'place') setChosen(null);
  };
  const here = new URLSearchParams();
  if (typeof params.at === 'string') here.set('at', params.at);
  if (slug) here.set('d', slug);
  if (f) here.set('f', f);
  const query = here.toString();
  // Commas are safe in a query value; keeping them makes the return link match the shared one.
  const returnTo = `/${query ? `?${query.replaceAll('%2C', ',')}` : ''}`;

  const heatNote = !heatOn ? '' : heatWide ? 'Zoom in to see the heat map' : heat.isError ? 'Could not load the heat map' : 'Heat map on';
  const failed = configured && pins.isError;
  const loadNote = !configured ? 'Not connected: set the Supabase keys in .env' : !failed && !pins.data ? 'Loading displays' : '';
  // Everything but the counts, for the phone's open display or route, which hide the title row.
  const notes = [loadNote, glow.failed ? 'Could not load the glowing streets' : '', heatNote].filter(Boolean).join('. ');
  // A season is which lights the map shows, not a narrowing, so the line says "matching" only for real filters.
  const status = loadNote || [pins.data ? summary(pins.data, filters.flags.length + filters.tags.length > 0) : '', notes].filter(Boolean).join('. ');
  // An empty night map looks like no lights nearby, so a failed load is an alert with a way to try again.
  const loadError = failed ? (
    <View style={[s.row, { flexWrap: 'nowrap' }]}>
      <Text role="alert" style={[s.error, { flexShrink: 1 }]}>Could not load displays. Check your connection.</Text>
      <Button title="Try again" ghost onPress={() => pins.refetch()} />
    </View>
  ) : null;

  const tonight = useTonightHidden();
  const evening = useEvening();
  // "Hidden until tomorrow." and its Undo, which take the card's place and keep its height, only on the map itself.
  const showHidden = tonight.hidden && tonight.justHidden && !slug && !planning;
  // After 4 p.m., from the family's location, or the map center once location is refused.
  const tonightStart = configured && evening && tonight.hidden === false && !slug && !planning
    ? located.point ?? (located.state === 'asking' ? null : tonightCenter)
    : null;
  const openTonight = (next: Opening) => {
    setOpening(next);
    setPlanning(true);
    if (snap === 'peek') setSnap('half');
  };

  const header = (
    <View style={{ gap: 8 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]}>
        {/* A long status wraps inside its column, so the links stay on the title's line. */}
        <View style={{ flexShrink: 1 }}>
          <Text role="heading" style={s.h2}>Lit & Found</Text>
          {status ? <Text style={s.dim}>{status}</Text> : null}
        </View>
        <View style={[s.row, { flexWrap: 'nowrap', gap: 4 }]}>
          <Link href="/about" style={[s.dim, { paddingHorizontal: 8, paddingVertical: 14, lineHeight: 16 }]}>Rules</Link>
          <Link href={'/me' as Href} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel="Profile" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              {Platform.OS === 'web' ? <Icon name="person" size={22} color={c.dim} /> : <Text style={s.dim}>Profile</Text>}
            </Pressable>
          </Link>
          {/* An outline button, so "Best route here" or Directions stays the one gold action. */}
          <Link href={hasEmail(session) ? '/add' : (loginHref('/add') as Href)} style={[s.btn, s.btnGhost, s.btnGhostText]}>
            + Add lights
          </Link>
        </View>
      </View>
      {loadError}
      {tonightStart ? <TonightCard start={tonightStart} located={!!located.point} season={filters.season} onOpen={openTonight} onHide={tonight.hide} /> : null}
      {showHidden ? <TonightHidden onUndo={tonight.show} /> : null}
    </View>
  );

  const from = origin(chosen, { me: located.point, home: home.data ?? null, center, place: searched });
  const openRow = (row: NearRow) => {
    setHovered(null);
    showDisplay(row.slug);
    setPicked({ lng: row.lng, lat: row.lat, zoom: 15 });
  };

  const openStop = (stop: RouteStop) => {
    if (stop.kind === 'display' && stop.slug) showDisplay(stop.slug);
    setPicked({ lng: stop.lng, lat: stop.lat, zoom: stop.kind === 'street' ? 16 : 15 });
  };
  const planHere = () => {
    setPlanning(true);
    setQuick((n) => n + 1);
    if (snap === 'peek') setSnap('half');
  };
  const closePlanner = () => {
    setOpening(undefined);
    setPlanning(false);
    setQuick(0);
    setRoute(null);
  };

  // The planner stays mounted under an open display, so Back returns to the same route.
  const planner = planning ? (
    <View style={slug ? { display: 'none' } : undefined}>
      <RoutePlanner
        box={bounds}
        located={located}
        onAskLocation={ask}
        home={home.data ?? null}
        searched={searched}
        season={filters.season}
        quick={quick}
        onRoute={setRoute}
        onOpenStop={openStop}
        onClose={closePlanner}
        returnTo={returnTo}
        opening={opening}
        backRef={plannerBack}
      />
    </View>
  ) : null;

  const body = slug ? (
    <>
      <Pressable
        ref={displayBack}
        accessibilityRole="button"
        onPress={close}
        style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Text style={s.text}>{planning ? '‹ Back to the route' : '‹ Back to the map'}</Text>
      </Pressable>
      <DisplayView key={slug} slug={slug} returnTo={returnTo} onClose={close} />
      {planner}
    </>
  ) : planning ? planner : (
    <>
      <Text style={s.dim}>Tap a glowing pin to see the lights. Bright pins: someone saw them lit tonight.</Text>
      <View style={s.row}>
        <Pressable
          ref={planButton}
          accessibilityRole="button"
          onPress={() => setPlanning(true)}
          style={[s.btn, s.btnGhost, { flexDirection: 'row', gap: 8 }]}>
          <Text style={s.btnGhostText}>Plan a lights route</Text>
        </Pressable>
        <Link href={'/hunt' as Href} style={[s.btn, s.btnGhost, s.btnGhostText]}>Kids&apos; light hunt</Link>
      </View>
      <NearList
        origin={from}
        chosen={chosen}
        onChoose={setChosen}
        miles={miles}
        onMiles={setMiles}
        located={located}
        onAskLocation={ask}
        center={center}
        place={searched}
        signedIn={hasEmail(session)}
        home={home.data ?? null}
        homeFailed={home.isError}
        homeLoading={home.isLoading}
        onRetryHome={() => home.refetch()}
        returnTo={returnTo}
        hoveredId={hovered}
        onHover={setHovered}
        onOpen={openRow}
        onOpenStreet={(row) => setPicked({ lng: row.lng, lat: row.lat, zoom: 16 })}
        filters={filters}
        onClearFilters={() => changeFilters(NO_FILTERS)}
      />
    </>
  );

  const heights = snapHeights(height, tonightStart || showHidden ? TONIGHT_PEEK : PEEK);
  return (
    <View style={s.screen}>
      {/* Search comes first in Tab and swipe order, as it is first on screen. On phones it sits above the sheet's full
          height, which stops 120 px short of the top so the search and filter chips stay in view. */}
      {phone ? (
        <View style={{ position: 'absolute', top: 8 + topInset, left: 12, right: 12, zIndex: 2 }}>
          {/* About five rows, so the list stays above a phone keyboard. */}
          <SearchBox near={center} season={filters.season} onChoose={choose} onClear={clearSearch} listHeight={Math.min(290, height * 0.4)} floating />
          <View style={{ marginTop: 8 }}>
            <FilterBar filters={filters} onChange={changeFilters} floating />
          </View>
        </View>
      ) : (
        <View
          testID="side-panel"
          style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: PANEL_WIDTH, borderRightWidth: 1, borderColor: c.line, backgroundColor: c.bg }}>
          <View style={{ padding: 16, gap: 12, borderBottomWidth: 1, borderColor: c.line }}>
            <SearchBox near={center} season={filters.season} onChoose={choose} onClear={clearSearch} listHeight={height - 200} />
            <FilterBar filters={filters} onChange={changeFilters} />
            {header}
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12 }}>{body}</ScrollView>
        </View>
      )}
      {/* The map stays at the same place in the tree in both layouts, so resizing never rebuilds it. */}
      <View style={phone ? StyleSheet.absoluteFill : [StyleSheet.absoluteFill, { left: PANEL_WIDTH }]}>
        <Map
          floatingTop
          pins={pins.data}
          streets={filters.flags.includes('lit') ? glow.streets?.filter((h) => h.lit_tonight > 0) : glow.streets}
          neighborhoods={glow.neighborhoods}
          heat={heatOn && !heatWide ? (heat.data ?? []) : null}
          onToggleHeat={() => setHeatOn((on) => !on)}
          onPinPress={open}
          center={start ? [start.lng, start.lat] : undefined}
          zoom={start?.zoom}
          locate={!start && !slug}
          focus={picked ?? linked}
          marker={searched}
          route={planning && route?.stops.length ? { line: route.line, stops: route.stops, end: route.treat } : null}
          bottomInset={phone ? Math.min(heights[snap], heights.half) : 0}
          selectedId={display.data?.id ?? null}
          hoveredId={hovered}
          onPinHover={setHovered}
          onMoveEnd={(view, bounds) => {
            lastView.current = formatAt(view);
            navigation.setParams({ at: lastView.current });
            setBox(paddedBox(bounds, view.zoom));
            setBounds(bounds);
            setZoom(view.zoom);
            setCenter({ lng: view.lng, lat: view.lat });
            setTonightCenter((start) => followCenter(start, { lng: view.lng, lat: view.lat }));
          }}
        />
      </View>
      {!planning && !slug ? (
        // One tap plans the best route for what is on screen; it sits just above the phone's sheet.
        <View
          pointerEvents="box-none"
          style={{ position: 'absolute', left: phone ? 0 : PANEL_WIDTH, right: 0, alignItems: 'center', ...(phone ? { bottom: Math.min(heights[snap], heights.half) + 12 } : { top: 16 }) }}>
          <Pressable
            accessibilityRole="button"
            onPress={planHere}
            style={[s.btn, tonightStart && [s.btnGhost, { backgroundColor: c.card }], { borderRadius: 999, paddingHorizontal: 18, boxShadow: shadow.low }]}>
            {/* With the Tonight card up, its Go stays the one gold action. */}
            <Text style={tonightStart ? s.btnGhostText : s.btnText}>Best route here</Text>
          </Pressable>
        </View>
      ) : null}
      {/* An open display or route gets the whole sheet, as in Google Maps, keeping only load and heat map notes; Back returns to the title row. */}
      {phone ? (
        <Sheet snap={snap} onSnap={setSnap} windowHeight={height} peek={heights.peek} header={slug || planning ? (notes || loadError ? <View style={{ gap: 8 }}>{notes ? <Text style={s.dim}>{notes}</Text> : null}{loadError}</View> : null) : header}>{body}</Sheet>
      ) : null}
    </View>
  );
}
