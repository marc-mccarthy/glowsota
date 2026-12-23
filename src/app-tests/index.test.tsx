import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, router, useIsFocused, useLocalSearchParams, useNavigation } from 'expo-router';
import { act, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Home from '@/app/index';
import { useMapStreets } from '@/components/BestStreets';
import { Button } from '@/components/Button';
import type { DisplayView } from '@/components/DisplayView';
import { useDisplay } from '@/components/DisplayView';
import type { FilterBar } from '@/components/FilterBar';
import { Icon } from '@/components/Icon';
import type MapView from '@/components/Map';
import type { NearList } from '@/components/NearList';
import { useHome } from '@/components/NearList';
import type { Opening, RoutePlanner } from '@/components/RoutePlanner';
import type { SearchBox } from '@/components/SearchBox';
import type { Sheet } from '@/components/Sheet';
import type { TonightCard, TonightHidden } from '@/components/TonightCard';
import { useTonightHidden } from '@/components/TonightCard';
import { NO_FILTERS } from '@/lib/filters';
import { useLocation } from '@/lib/location';
import { paddedBox } from '@/lib/mapView';
import type { NearRow } from '@/lib/near';
import type { PlannedRoute, RouteStop } from '@/lib/route';
import type { Suggestion } from '@/lib/search';
import { supabase, useSession } from '@/lib/supabase';
import { useTabTitle } from '@/lib/tabTitle';
import { track } from '@/lib/telemetry';
import { c, s, shadow } from '@/lib/theme';
import { useEvening } from '@/lib/tonight';
import type { Pin } from '@/lib/types';
import { useMapPins } from '@/lib/useMapPins';
import { cleanup, press, render } from '@/testing/web';

const mockSeen = {
  DisplayView: jest.fn(), FilterBar: jest.fn(), Map: jest.fn(), NearList: jest.fn(), RoutePlanner: jest.fn(), SearchBox: jest.fn(), Sheet: jest.fn(), TonightCard: jest.fn(), TonightHidden: jest.fn(),
};
const mockWindow = jest.fn();
const mockScrollProps = jest.fn();

/** A stand-in for a big child: it writes down the props it got and leaves a mark on the page. */
function mockStandIn(name: keyof typeof mockSeen) {
  return function StandIn(props: object) {
    mockSeen[name](props);
    return <div data-testid={name} />;
  };
}

jest.mock('expo-router', () => {
  const { StyleSheet: Styles } = jest.requireActual('react-native-web');
  return {
    Link: ({ href, style, asChild, children }: { href: string; style?: object; asChild?: boolean; children: ReactNode }) => (
      <a data-href={href} data-as-child={String(!!asChild)} data-style={JSON.stringify(Styles.flatten(style) ?? null)}>{children}</a>
    ),
    router: { setParams: jest.fn() },
    useIsFocused: jest.fn(),
    useLocalSearchParams: jest.fn(),
    useNavigation: jest.fn(),
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: jest.fn() }));
jest.mock('react-native-web/dist/exports/useWindowDimensions', () => ({ __esModule: true, default: () => mockWindow() }));
// The real scroll view, with its props written down on the way in.
jest.mock('react-native-web/dist/exports/ScrollView', () => {
  const Actual = jest.requireActual('react-native-web/dist/exports/ScrollView').default;
  const { createElement } = jest.requireActual('react');
  return {
    __esModule: true,
    default: (props: Record<string, unknown>) => {
      mockScrollProps(props);
      return createElement(Actual, props);
    },
  };
});
jest.mock('@/components/BestStreets', () => ({ useMapStreets: jest.fn() }));
jest.mock('@/components/DisplayView', () => ({ DisplayView: mockStandIn('DisplayView'), useDisplay: jest.fn() }));
jest.mock('@/components/FilterBar', () => ({ FilterBar: mockStandIn('FilterBar') }));
jest.mock('@/components/Icon', () => ({ Icon: (props: object) => <div data-testid="Icon" data-props={JSON.stringify(props)} /> }));
jest.mock('@/components/Map', () => ({ __esModule: true, default: mockStandIn('Map') }));
jest.mock('@/components/NearList', () => ({ NearList: mockStandIn('NearList'), useHome: jest.fn() }));
jest.mock('@/components/RoutePlanner', () => {
  return {
    RoutePlanner: (props: { backRef: React.Ref<HTMLButtonElement> }) => {
      mockSeen.RoutePlanner(props);
      return <button data-testid="RoutePlanner" ref={props.backRef} />;
    },
  };
});
jest.mock('@/components/SearchBox', () => ({ SearchBox: mockStandIn('SearchBox') }));
jest.mock('@/components/Sheet', () => {
  return {
    Sheet: (props: { header: ReactNode; children: ReactNode }) => {
      mockSeen.Sheet(props);
      return (
        <div data-testid="Sheet">
          <div data-testid="sheet-header">{props.header}</div>
          <div data-testid="sheet-body">{props.children}</div>
        </div>
      );
    },
  };
});
jest.mock('@/components/TonightCard', () => ({
  TonightCard: mockStandIn('TonightCard'),
  TonightHidden: mockStandIn('TonightHidden'),
  useTonightHidden: jest.fn(),
}));
jest.mock('@/lib/location', () => ({ useLocation: jest.fn() }));
jest.mock('@/lib/useMapPins', () => ({ useMapPins: jest.fn() }));
let mockConfigured = true;
jest.mock('@/lib/supabase', () => ({
  get configured() {
    return mockConfigured;
  },
  hasEmail: jest.requireActual('@/lib/supabase').hasEmail,
  supabase: { rpc: jest.fn() },
  useSession: jest.fn(),
}));
jest.mock('@/lib/tabTitle', () => ({ useTabTitle: jest.fn() }));
jest.mock('@/lib/telemetry', () => ({ track: jest.fn() }));
jest.mock('@/lib/tonight', () => ({ ...jest.requireActual('@/lib/tonight'), useEvening: jest.fn() }));

const params = useLocalSearchParams as jest.Mock;
const session = useSession as jest.Mock;
const insets = useSafeAreaInsets as jest.Mock;
const focused = useIsFocused as jest.Mock;
const display = useDisplay as jest.Mock;
const pins = useMapPins as jest.Mock;
const streets = useMapStreets as jest.Mock;
const location = useLocation as jest.Mock;
const home = useHome as jest.Mock;
const tonight = useTonightHidden as jest.Mock;
const evening = useEvening as jest.Mock;
const rpc = supabase.rpc as jest.Mock;
const routerSet = router.setParams as jest.Mock;
const navSet = jest.fn();
const navigation = { setParams: navSet };
const refetchPins = jest.fn();
const refetchHome = jest.fn();
const ask = jest.fn();
const hide = jest.fn();
const show = jest.fn();

const map = () => mockSeen.Map.mock.lastCall![0] as ComponentProps<typeof MapView>;
const nearList = () => mockSeen.NearList.mock.lastCall![0] as ComponentProps<typeof NearList>;
const planner = () => mockSeen.RoutePlanner.mock.lastCall![0] as ComponentProps<typeof RoutePlanner>;
const searchBox = () => mockSeen.SearchBox.mock.lastCall![0] as ComponentProps<typeof SearchBox>;
const filterBar = () => mockSeen.FilterBar.mock.lastCall![0] as ComponentProps<typeof FilterBar>;
const sheet = () => mockSeen.Sheet.mock.lastCall![0] as ComponentProps<typeof Sheet>;
const displayView = () => mockSeen.DisplayView.mock.lastCall![0] as ComponentProps<typeof DisplayView>;
const tonightCard = () => mockSeen.TonightCard.mock.lastCall![0] as ComponentProps<typeof TonightCard>;
const tonightHidden = () => mockSeen.TonightHidden.mock.lastCall![0] as ComponentProps<typeof TonightHidden>;

const EMAIL = { user: { id: 'me', is_anonymous: false } };
const GUEST = { user: { id: 'guest', is_anonymous: true } };
const LIT: Pin = { id: 'a', slug: 'candy-lane', title: 'Candy Lane', lng: -93.2, lat: 44.9, lit_state: 'lit', confirmed: true, like_count: 3, thumb: null };
const DARK: Pin = { id: 'b', slug: 'dark-house', title: 'Dark House', lng: -93.3, lat: 44.8, lit_state: 'dark', confirmed: true, like_count: 0, thumb: null };
const VIEW = { lng: -93.265, lat: 44.9778, zoom: 12.3 };
const BOUNDS = { minLng: -93.4, minLat: 44.9, maxLng: -93.1, maxLat: 45.05 };
const AT = '44.97780,-93.26500,12.30';
const ME = { lng: -93.1, lat: 44.95 };
const PLACE: Suggestion = { kind: 'place', id: 'place:edina', label: 'Edina', detail: 'Minnesota', lng: -93.35, lat: 44.89, zoom: 12 };
const FOUND: Suggestion = { kind: 'display', id: 'd1', label: 'Candy Lane', detail: 'Edina', lng: -93.2, lat: 44.9, zoom: 16, slug: 'candy-lane' };
const STOP: RouteStop = { kind: 'display', id: 's1', slug: 'stop-house', title: 'Stop House', city: 'Edina', lng: -93.21, lat: 44.91, displays: 1, lit: 1, popular: 0, lights: 0 };
const ROUTE = { stops: [STOP], line: { type: 'LineString', coordinates: [[-93.2, 44.9], [-93.21, 44.91]] }, treat: { name: 'Cocoa' } } as unknown as PlannedRoute;
const OPENING = { settings: { where: 'me' }, place: null, tonight: true, driveOnly: false } as unknown as Opening;
const HEAT = [{ lng: -93.2, lat: 44.9, n: 4 }];

let client: QueryClient;
let page: Awaited<ReturnType<typeof render>>;

const tree = () => (
  <QueryClientProvider client={client}>
    <Home />
  </QueryClientProvider>
);

async function open(url: Record<string, unknown> = {}) {
  params.mockReturnValue(url);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  page = await render(tree());
  return page.container;
}

/** Draws the screen again, as React does when a hook it reads has news. */
const refresh = () => page.rerender(tree());

/** What the router does after `setParams`: the screen sees the new URL. */
async function url(next: Record<string, unknown>) {
  params.mockReturnValue(next);
  await refresh();
}

const does = (work: () => void) => act(async () => void work());
// React Query hands results over on a timer, so one turn of the timers lets a finished load reach the screen.
const loaded = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));
const moveMap = (view = VIEW, bounds = BOUNDS) => does(() => map().onMoveEnd!(view, bounds));

const phone = (width = 390, height = 800) => mockWindow.mockReturnValue({ width, height });
const html = async (ui: ReactElement) => (await render(ui)).container.innerHTML;
const mark = (name: string) => page.container.querySelector(`[data-testid="${name}"]`);
const button = (title: string) => [...page.container.querySelectorAll('[role="button"]')].find((el) => el.textContent === title);
const link = (href: string) => page.container.querySelector(`a[data-href="${href}"]`);
const linkStyle = (href: string) => JSON.parse(link(href)!.getAttribute('data-style')!);
const status = () => page.container.querySelector('[role="heading"]')!.nextElementSibling?.textContent ?? null;
const manyPins = (n: number) => Array.from({ length: n }, (_, i) => ({ ...DARK, id: `p${i}` }));

function header(statusLine: string, addHref: string, rest: ReactNode = null) {
  return (
    <View style={{ gap: 8 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]}>
        <View style={{ flexShrink: 1 }}>
          <Text role="heading" style={s.h2}>Lit & Found</Text>
          {statusLine ? <Text style={s.dim}>{statusLine}</Text> : null}
        </View>
        <View style={[s.row, { flexWrap: 'nowrap', gap: 4 }]}>
          <Link href="/about" style={[s.dim, { paddingHorizontal: 8, paddingVertical: 14, lineHeight: 16 }]}>Rules</Link>
          <Link href="/me" asChild>
            <Pressable accessibilityRole="link" accessibilityLabel="Profile" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="person" size={22} color={c.dim} />
            </Pressable>
          </Link>
          <Link href={addHref as '/add'} style={[s.btn, s.btnGhost, s.btnGhostText]}>
            + Add lights
          </Link>
        </View>
      </View>
      {rest}
    </View>
  );
}

const loadError = (
  <View style={[s.row, { flexWrap: 'nowrap' }]}>
    <Text role="alert" style={[s.error, { flexShrink: 1 }]}>Could not load displays. Check your connection.</Text>
    <Button title="Try again" ghost />
  </View>
);

beforeEach(() => {
  jest.clearAllMocks();
  mockConfigured = true;
  mockWindow.mockReturnValue({ width: 1024, height: 800 });
  insets.mockReturnValue({ top: 0 });
  focused.mockReturnValue(true);
  (useNavigation as jest.Mock).mockReturnValue(navigation);
  session.mockReturnValue(null);
  display.mockReturnValue({ data: undefined, dataUpdatedAt: 0 });
  pins.mockReturnValue({ data: [LIT, DARK], isError: false, refetch: refetchPins });
  streets.mockReturnValue({ streets: undefined, neighborhoods: undefined, failed: false });
  location.mockReturnValue({ located: { state: 'off', point: null }, ask });
  home.mockReturnValue({ data: undefined, isError: false, isLoading: false, refetch: refetchHome });
  tonight.mockReturnValue({ hidden: undefined, justHidden: false, hide, show });
  evening.mockReturnValue(false);
  rpc.mockResolvedValue({ data: HEAT, error: null });
  jest.spyOn(window.history, 'pushState').mockImplementation(() => {});
  jest.spyOn(window.history, 'back').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('the map home screen: what it tells its hooks', () => {
  it('names the browser tab after the app and counts one map opening', async () => {
    await open();
    await refresh();
    expect(useTabTitle).toHaveBeenCalledWith('Lit & Found');
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('map_opened');
  });

  it('asks for location at once on the bare map, and looks up no display and no home for a visitor', async () => {
    await open();
    expect(location).toHaveBeenCalledWith(true);
    expect(display).toHaveBeenCalledWith(undefined);
    expect(home).toHaveBeenCalledWith(null);
  });

  it('does not ask for location when the link opens a display, and loads that display', async () => {
    await open({ d: 'candy-lane' });
    expect(location).toHaveBeenCalledWith(false);
    expect(display).toHaveBeenCalledWith('candy-lane');
  });

  it.each([[''], [['candy-lane']], [7]])('treats the display value %p in the URL as no display', async (d) => {
    await open({ d });
    expect(display).toHaveBeenCalledWith(undefined);
    expect(location).toHaveBeenCalledWith(true);
    expect(mark('DisplayView')).toBeNull();
  });

  it('looks up the home of someone signed in with email, and of no guest', async () => {
    session.mockReturnValue(EMAIL);
    await open();
    expect(home).toHaveBeenLastCalledWith('me');
    session.mockReturnValue(GUEST);
    await refresh();
    expect(home).toHaveBeenLastCalledWith(null);
  });

  it('loads pins and glowing streets for nothing until the map says what is in view, then for the padded view', async () => {
    const opened = { data: undefined, dataUpdatedAt: 0 };
    display.mockReturnValue(opened);
    await open({ f: 'halloween,lit' });
    const filters = { season: 'halloween', flags: ['lit'], tags: [] };
    expect(pins).toHaveBeenLastCalledWith(null, filters, opened);
    expect(streets).toHaveBeenLastCalledWith(null, 0, 'halloween');
    await moveMap();
    const box = paddedBox(BOUNDS, 12.3);
    expect(box).not.toEqual(BOUNDS);
    expect(pins).toHaveBeenLastCalledWith(box, filters, opened);
    expect(streets).toHaveBeenLastCalledWith(box, 12.3, 'halloween');
  });
});

describe('the map home screen: the status line', () => {
  const statusFor = async (data: Pin[] | undefined, f?: string) => {
    pins.mockReturnValue({ data, isError: false, refetch: refetchPins });
    await open(f === undefined ? {} : { f });
    return status();
  };

  it('counts the displays in view and the lit ones', async () => {
    expect(await statusFor([LIT, DARK, { ...DARK, id: 'c', lit_state: 'unknown' }])).toBe('3 displays, 1 lit tonight');
  });

  it('says "display" for exactly one', async () => {
    expect(await statusFor([LIT])).toBe('1 display, 1 lit tonight');
  });

  it('counts zero displays when no filter is on', async () => {
    expect(await statusFor([])).toBe('0 displays, 0 lit tonight');
  });

  it('says nothing matches when a filter is on and nothing is in view', async () => {
    expect(await statusFor([], 'lit')).toBe('No displays here match your filters');
  });

  it.each([['lit'], ['free'], ['lit,free']])('says "matching" when the filter "%s" is on', async (f) => {
    expect(await statusFor([LIT, DARK], f)).toBe('2 matching displays, 1 lit tonight');
  });

  it('says "1 matching display" for one match', async () => {
    expect(await statusFor([DARK], 'free')).toBe('1 matching display, 0 lit tonight');
  });

  it('does not call another season a filter', async () => {
    expect(await statusFor([LIT, DARK], 'halloween')).toBe('2 displays, 1 lit tonight');
    cleanup();
    expect(await statusFor([], 'halloween')).toBe('0 displays, 0 lit tonight');
  });

  it('counts normally one short of the drawing limit', async () => {
    expect(await statusFor(manyPins(1999))).toBe('1999 displays, 0 lit tonight');
  });

  it('says "Over 2000" at the drawing limit, where the true count is unknown', async () => {
    expect(await statusFor(manyPins(2000))).toBe('Over 2000 displays here. Zoom in to see them all.');
    cleanup();
    expect(await statusFor(manyPins(2000), 'top')).toBe('Over 2000 matching displays here. Zoom in to see them all.');
  });

  it('says "Loading displays" until the first pins arrive', async () => {
    expect(await statusFor(undefined)).toBe('Loading displays');
  });

  it('says only that the app is not connected when it has no database, with no error and no Tonight card', async () => {
    mockConfigured = false;
    evening.mockReturnValue(true);
    tonight.mockReturnValue({ hidden: false, justHidden: false, hide, show });
    location.mockReturnValue({ located: { state: 'on', point: ME }, ask });
    streets.mockReturnValue({ streets: undefined, neighborhoods: undefined, failed: true });
    pins.mockReturnValue({ data: undefined, isError: true, refetch: refetchPins });
    await open();
    expect(status()).toBe('Not connected: set the Supabase keys in .env');
    expect(page.container.querySelector('[role="alert"]')).toBeNull();
    expect(mark('TonightCard')).toBeNull();
  });

  it('adds that the glowing streets could not load after the counts', async () => {
    streets.mockReturnValue({ streets: undefined, neighborhoods: undefined, failed: true });
    await open();
    expect(status()).toBe('2 displays, 1 lit tonight. Could not load the glowing streets');
  });

  it('shows only the loading note while pins load, even with other notes waiting', async () => {
    streets.mockReturnValue({ streets: undefined, neighborhoods: undefined, failed: true });
    expect(await statusFor(undefined)).toBe('Loading displays');
  });

  it('shows no status line at all when the pins failed and there is nothing else to say', async () => {
    pins.mockReturnValue({ data: undefined, isError: true, refetch: refetchPins });
    await open();
    expect(status()).toBeNull();
  });

  it('keeps the other notes when the pins failed', async () => {
    streets.mockReturnValue({ streets: undefined, neighborhoods: undefined, failed: true });
    pins.mockReturnValue({ data: undefined, isError: true, refetch: refetchPins });
    await open();
    expect(status()).toBe('Could not load the glowing streets');
  });

  it('keeps the counts of the pins it still has when a reload failed', async () => {
    pins.mockReturnValue({ data: [LIT], isError: true, refetch: refetchPins });
    await open();
    expect(status()).toBe('1 display, 1 lit tonight');
  });
});

describe('the map home screen: a failed load', () => {
  it('shows an alert with "Try again", which loads the pins again', async () => {
    pins.mockReturnValue({ data: undefined, isError: true, refetch: refetchPins });
    await open();
    const alert = page.container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Could not load displays. Check your connection.');
    expect(alert.parentElement!.outerHTML).toBe(await html(loadError));
    expect(alert.getAttribute('style')).toBe('flex-shrink: 1;');
    expect(alert.parentElement!.getAttribute('style')).toBe('flex-wrap: nowrap;');
    expect(refetchPins).not.toHaveBeenCalled();
    await press(button('Try again')!);
    expect(refetchPins).toHaveBeenCalledTimes(1);
  });

  it('shows no alert while the pins are fine', async () => {
    await open();
    expect(page.container.querySelector('[role="alert"]')).toBeNull();
    expect(button('Try again')).toBeUndefined();
  });
});

describe('the map home screen on a wide window', () => {
  it('puts search, filters and the title row in a 400 px side panel, with the list scrolling under them', async () => {
    await open();
    expect(mark('Sheet')).toBeNull();
    const panel = mark('side-panel')!;
    expect(page.container.firstElementChild!.firstElementChild).toBe(panel);
    expect(panel.outerHTML.startsWith(
      (await html(<View testID="side-panel" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 400, borderRightWidth: 1, borderColor: c.line, backgroundColor: c.bg }} />)).replace('</div>', ''),
    )).toBe(true);
    const top = panel.children[0];
    expect(top.outerHTML.startsWith((await html(<View style={{ padding: 16, gap: 12, borderBottomWidth: 1, borderColor: c.line }} />)).replace('</div>', ''))).toBe(true);
    expect([...top.children].map((el) => el.getAttribute('data-testid'))).toEqual(['SearchBox', 'FilterBar', null]);
    expect(top.children[2].outerHTML).toBe(await html(header('2 displays, 1 lit tonight', '/login?next=%2Fadd')));
    expect(panel.children).toHaveLength(2);
    expect(panel.children[1].contains(mark('NearList'))).toBe(true);
    expect(mockScrollProps).toHaveBeenLastCalledWith(expect.objectContaining({ keyboardShouldPersistTaps: 'handled', contentContainerStyle: { padding: 16, gap: 12 } }));
  });

  it('is the screen-colored page', async () => {
    await open();
    expect(page.container.firstElementChild!.className).toBe((await render(<View style={s.screen} />)).container.firstElementChild!.className);
  });

  it('gives the search box the map center, the season and a list as tall as the window less 200 px', async () => {
    mockWindow.mockReturnValue({ width: 1024, height: 900 });
    insets.mockReturnValue({ top: 30 });
    await open({ f: 'easter' });
    expect(searchBox()).toEqual({ near: null, season: 'easter', onChoose: expect.any(Function), onClear: expect.any(Function), listHeight: 670 });
    await moveMap();
    expect(searchBox().near).toEqual({ lng: -93.265, lat: 44.9778 });
  });

  it('gives the filter bar the filters from the URL, not floating', async () => {
    await open({ f: 'lit,free' });
    expect(filterBar()).toEqual({ filters: { season: 'christmas', flags: ['lit'], tags: ['free'] }, onChange: expect.any(Function) });
  });

  it('starts with no filters when the URL has none', async () => {
    await open();
    expect(filterBar().filters).toEqual(NO_FILTERS);
  });

  it('draws the map to the right of the panel, with nothing under it to clear', async () => {
    await open();
    const holder = mark('Map')!.parentElement!;
    expect(holder.outerHTML).toBe((await html(<View style={[StyleSheet.absoluteFill, { left: 400 }]}><div data-testid="Map" /></View>)));
    expect(holder.getAttribute('style')).toBe('left: 400px;');
    expect(map().bottomInset).toBe(0);
  });

  it('is still the wide layout at 768 px', async () => {
    mockWindow.mockReturnValue({ width: 768, height: 800 });
    await open();
    expect(mark('side-panel')).not.toBeNull();
    expect(mark('Sheet')).toBeNull();
  });

  it('floats "Best route here" 16 px from the top of the map, gold, and lets map taps through around it', async () => {
    await open();
    const best = button('Best route here')!;
    expect(best.parentElement!.outerHTML).toBe(
      await html(
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 400, right: 0, alignItems: 'center', top: 16 }}>
          <Pressable accessibilityRole="button" style={[s.btn, false, { borderRadius: 999, paddingHorizontal: 18, boxShadow: shadow.low }]}>
            <Text style={s.btnText}>Best route here</Text>
          </Pressable>
        </View>,
      ),
    );
    expect(page.container.firstElementChild!.lastElementChild).toBe(best.parentElement);
  });

  it('makes "Best route here" an outline button on the card color while the Tonight card is up', async () => {
    evening.mockReturnValue(true);
    tonight.mockReturnValue({ hidden: false, justHidden: false, hide, show });
    location.mockReturnValue({ located: { state: 'on', point: ME }, ask });
    await open();
    expect(button('Best route here')!.outerHTML).toBe(
      await html(
        <Pressable accessibilityRole="button" style={[s.btn, [s.btnGhost, { backgroundColor: c.card }], { borderRadius: 999, paddingHorizontal: 18, boxShadow: shadow.low }]}>
          <Text style={s.btnGhostText}>Best route here</Text>
        </Pressable>,
      ),
    );
  });
});

describe('the map home screen: the title row', () => {
  it('links to the rules, the profile and, for a visitor, sign-in before adding lights', async () => {
    await open();
    expect(page.container.querySelector('[role="heading"]')!.textContent).toBe('Lit & Found');
    expect(link('/about')!.textContent).toBe('Rules');
    expect(linkStyle('/about')).toEqual({ color: c.dim, fontSize: 13, paddingHorizontal: 8, paddingVertical: 14, lineHeight: 16 });
    const profile = link('/me')!;
    expect(profile.getAttribute('data-as-child')).toBe('true');
    const pressable = profile.firstElementChild!;
    expect(pressable.getAttribute('role')).toBe('link');
    expect(pressable.getAttribute('aria-label')).toBe('Profile');
    expect(pressable.getAttribute('style')).toBe('width: 44px; height: 44px; align-items: center; justify-content: center;');
    expect(pressable.textContent).toBe('');
    expect(JSON.parse(pressable.querySelector('[data-testid="Icon"]')!.getAttribute('data-props')!)).toEqual({ name: 'person', size: 22, color: c.dim });
    const add = link('/login?next=%2Fadd')!;
    expect(add.textContent).toBe('+ Add lights');
    expect(linkStyle('/login?next=%2Fadd')).toEqual(StyleSheet.flatten([s.btn, s.btnGhost, s.btnGhostText]));
    expect(linkStyle('/login?next=%2Fadd')).toMatchObject({ backgroundColor: 'transparent', borderWidth: 1, color: c.text, minHeight: 44 });
    expect(link('/add')).toBeNull();
  });

  it('sends a guest to sign in before adding lights too', async () => {
    session.mockReturnValue(GUEST);
    await open();
    expect(link('/login?next=%2Fadd')).not.toBeNull();
    expect(link('/add')).toBeNull();
  });

  it('links someone signed in with email straight to the add page', async () => {
    session.mockReturnValue(EMAIL);
    await open();
    expect(link('/add')!.textContent).toBe('+ Add lights');
    expect(link('/login?next=%2Fadd')).toBeNull();
    expect(mark('side-panel')!.children[0].children[2].outerHTML).toBe(await html(header('2 displays, 1 lit tonight', '/add')));
  });

  it('shows the word "Profile" in place of the icon in the phone apps', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await open();
    const pressable = link('/me')!.firstElementChild!;
    expect(pressable.querySelector('[data-testid="Icon"]')).toBeNull();
    expect(pressable.innerHTML).toBe(await html(<Text style={s.dim}>Profile</Text>));
    expect(pressable.textContent).toBe('Profile');
  });

  it('puts the failed-load alert under the title row', async () => {
    pins.mockReturnValue({ data: [LIT], isError: true, refetch: refetchPins });
    await open();
    expect(mark('side-panel')!.children[0].children[2].outerHTML).toBe(await html(header('1 display, 1 lit tonight', '/login?next=%2Fadd', loadError)));
  });
});

describe('the map home screen: the list under the map', () => {
  it('explains the pins and offers the route planner and the kids\' hunt above the nearby lists', async () => {
    await open();
    const body = mark('NearList')!.parentElement!;
    expect(body.innerHTML).toBe(
      await html(
        <>
          <Text style={s.dim}>Tap a glowing pin to see the lights. Bright pins: someone saw them lit tonight.</Text>
          <View style={s.row}>
            <Pressable accessibilityRole="button" style={[s.btn, s.btnGhost, { flexDirection: 'row', gap: 8 }]}>
              <Text style={s.btnGhostText}>Plan a lights route</Text>
            </Pressable>
            <Link href="/hunt" style={[s.btn, s.btnGhost, s.btnGhostText]}>Kids&apos; light hunt</Link>
          </View>
          <div data-testid="NearList" />
        </>,
      ),
    );
    expect(body.children[0].textContent).toBe('Tap a glowing pin to see the lights. Bright pins: someone saw them lit tonight.');
    expect(button('Plan a lights route')!.getAttribute('style')).toBe('flex-direction: row; gap: 8px;');
    expect(link('/hunt')!.textContent).toBe("Kids' light hunt");
    expect(linkStyle('/hunt')).toEqual(StyleSheet.flatten([s.btn, s.btnGhost, s.btnGhostText]));
  });

  it('hands the nearby lists everything they need, for a visitor with nothing known yet', async () => {
    await open();
    expect(nearList()).toEqual({
      origin: null,
      chosen: null,
      onChoose: expect.any(Function),
      miles: 5,
      onMiles: expect.any(Function),
      located: { state: 'off', point: null },
      onAskLocation: ask,
      center: null,
      place: null,
      signedIn: false,
      home: null,
      homeFailed: false,
      homeLoading: false,
      onRetryHome: expect.any(Function),
      returnTo: '/',
      hoveredId: null,
      onHover: expect.any(Function),
      onOpen: expect.any(Function),
      onOpenStreet: expect.any(Function),
      filters: NO_FILTERS,
      onClearFilters: expect.any(Function),
    });
  });

  it('passes on the sign-in state and the home lookup as they are', async () => {
    session.mockReturnValue(EMAIL);
    home.mockReturnValue({ data: { lng: -93.5, lat: 45.1 }, isError: true, isLoading: true, refetch: refetchHome });
    await open();
    expect(nearList()).toMatchObject({ signedIn: true, home: { lng: -93.5, lat: 45.1 }, homeFailed: true, homeLoading: true });
    expect(refetchHome).not.toHaveBeenCalled();
    nearList().onRetryHome();
    expect(refetchHome).toHaveBeenCalledTimes(1);
  });

  it('treats a guest as not signed in', async () => {
    session.mockReturnValue(GUEST);
    await open();
    expect(nearList().signedIn).toBe(false);
  });

  it('measures from the person\'s location when it is known', async () => {
    location.mockReturnValue({ located: { state: 'on', point: ME }, ask });
    await open();
    await moveMap();
    expect(nearList().origin).toEqual({ from: 'me', point: ME });
    expect(nearList().located).toEqual({ state: 'on', point: ME });
  });

  it('measures from the map center once the map has settled, when location is unknown', async () => {
    await open();
    await moveMap();
    expect(nearList().center).toEqual({ lng: -93.265, lat: 44.9778 });
    expect(nearList().origin).toEqual({ from: 'center', point: { lng: -93.265, lat: 44.9778 } });
  });

  it('measures from home when the person chooses it, and remembers the chosen distance', async () => {
    location.mockReturnValue({ located: { state: 'on', point: ME }, ask });
    home.mockReturnValue({ data: { lng: -93.5, lat: 45.1 }, isError: false, isLoading: false, refetch: refetchHome });
    await open();
    await does(() => nearList().onChoose('home'));
    expect(nearList().chosen).toBe('home');
    expect(nearList().origin).toEqual({ from: 'home', point: { lng: -93.5, lat: 45.1 } });
    await does(() => nearList().onMiles(10));
    expect(nearList().miles).toBe(10);
  });

  it('falls back to the person\'s location when home is chosen but none is saved', async () => {
    location.mockReturnValue({ located: { state: 'on', point: ME }, ask });
    home.mockReturnValue({ data: null, isError: false, isLoading: false, refetch: refetchHome });
    await open();
    await does(() => nearList().onChoose('home'));
    expect(nearList().home).toBeNull();
    expect(nearList().origin).toEqual({ from: 'me', point: ME });
  });

  it('lights up the same display on the map and in the list on hover', async () => {
    await open();
    expect(map().hoveredId).toBeNull();
    await does(() => nearList().onHover('a'));
    expect(map().hoveredId).toBe('a');
    expect(nearList().hoveredId).toBe('a');
    await does(() => map().onPinHover!('b'));
    expect(nearList().hoveredId).toBe('b');
    await does(() => map().onPinHover!(null));
    expect(map().hoveredId).toBeNull();
  });

  it('opens a row\'s display, flies to it at street zoom and drops the hover', async () => {
    await open();
    await does(() => nearList().onHover('a'));
    await does(() => nearList().onOpen({ ...LIT, meters: 120 } as NearRow));
    expect(routerSet).toHaveBeenCalledWith({ d: 'candy-lane' });
    expect(map().focus).toEqual({ lng: -93.2, lat: 44.9, zoom: 15 });
    expect(map().hoveredId).toBeNull();
  });

  it('flies to a street closer in, without opening anything', async () => {
    await open();
    await does(() => nearList().onOpenStreet({ lng: -93.22, lat: 44.92 } as Parameters<ComponentProps<typeof NearList>['onOpenStreet']>[0]));
    expect(map().focus).toEqual({ lng: -93.22, lat: 44.92, zoom: 16 });
    expect(routerSet).not.toHaveBeenCalled();
  });

  it('clears every filter from the list\'s "clear filters"', async () => {
    await open({ f: 'halloween,lit,free' });
    navSet.mockClear();
    await does(() => nearList().onClearFilters());
    expect(nearList().filters).toEqual(NO_FILTERS);
    expect(filterBar().filters).toEqual(NO_FILTERS);
    expect(navSet).toHaveBeenCalledWith({ f: undefined });
  });
});

describe('the map home screen: filters', () => {
  it('applies a filter change everywhere and writes it to the map\'s own URL', async () => {
    await open();
    await moveMap();
    navSet.mockClear();
    const next = { season: 'halloween', flags: ['lit'], tags: ['free'] } as typeof NO_FILTERS;
    await does(() => filterBar().onChange(next));
    expect(navSet).toHaveBeenCalledWith({ f: 'halloween,lit,free' });
    expect(routerSet).not.toHaveBeenCalled();
    expect(filterBar().filters).toEqual(next);
    expect(nearList().filters).toEqual(next);
    expect(searchBox().season).toBe('halloween');
    expect(pins).toHaveBeenLastCalledWith(paddedBox(BOUNDS, 12.3), next, expect.anything());
    expect(streets).toHaveBeenLastCalledWith(paddedBox(BOUNDS, 12.3), 12.3, 'halloween');
    expect(status()).toBe('2 matching displays, 1 lit tonight');
    expect(nearList().returnTo).toBe('/?f=halloween,lit,free');
  });

  it('draws only streets with something lit tonight when "Lit tonight" is on', async () => {
    const all = [{ id: 'x', lit_tonight: 0 }, { id: 'y', lit_tonight: 1 }, { id: 'z', lit_tonight: 3 }];
    streets.mockReturnValue({ streets: all, neighborhoods: [{ id: 'n' }], failed: false });
    await open({ f: 'lit' });
    expect(map().streets).toEqual([all[1], all[2]]);
    expect(map().neighborhoods).toEqual([{ id: 'n' }]);
  });

  it('draws every glowing street otherwise', async () => {
    const all = [{ id: 'x', lit_tonight: 0 }, { id: 'y', lit_tonight: 1 }];
    streets.mockReturnValue({ streets: all, neighborhoods: undefined, failed: false });
    await open({ f: 'top' });
    expect(map().streets).toBe(all);
    expect(map().neighborhoods).toBeUndefined();
  });

  it('draws no streets, without failing, while they load under "Lit tonight"', async () => {
    await open({ f: 'lit' });
    expect(map().streets).toBeUndefined();
  });
});

describe('the map home screen: what the map is told', () => {
  it('starts with pins, no route, no marker, no focus, and finds the visitor on a bare link', async () => {
    await open();
    expect(map()).toEqual({
      floatingTop: true,
      pins: [LIT, DARK],
      streets: undefined,
      neighborhoods: undefined,
      heat: null,
      onToggleHeat: expect.any(Function),
      onPinPress: expect.any(Function),
      center: undefined,
      zoom: undefined,
      locate: true,
      focus: null,
      marker: null,
      route: null,
      bottomInset: 0,
      selectedId: null,
      hoveredId: null,
      onPinHover: expect.any(Function),
      onMoveEnd: expect.any(Function),
    });
    expect(mark('Map')).not.toBeNull();
  });

  it('opens at the view in the URL and does not jump to the visitor', async () => {
    await open({ at: '44.9,-93.2,13' });
    expect(map()).toMatchObject({ center: [-93.2, 44.9], zoom: 13, locate: false });
  });

  it('reads the view in the URL once: later URL changes do not move the map', async () => {
    await open({ at: '44.9,-93.2,13' });
    await url({ at: '45.5,-94.1,9' });
    expect(map()).toMatchObject({ center: [-93.2, 44.9], zoom: 13 });
    await url({});
    expect(map()).toMatchObject({ center: [-93.2, 44.9], zoom: 13, locate: false });
  });

  it('ignores a view it cannot read', async () => {
    await open({ at: 'nowhere' });
    expect(map()).toMatchObject({ center: undefined, zoom: undefined, locate: true });
  });

  it('does not jump to the visitor when the link opens a display', async () => {
    await open({ d: 'candy-lane' });
    expect(map().locate).toBe(false);
  });

  it('flies to a display opened by link once it loads, and marks its pin', async () => {
    await open({ d: 'candy-lane' });
    expect(map().focus).toBeNull();
    expect(map().selectedId).toBeNull();
    display.mockReturnValue({ data: { id: 'a', lng: -93.2, lat: 44.9 }, dataUpdatedAt: 1 });
    await refresh();
    expect(map().focus).toEqual({ lng: -93.2, lat: 44.9, zoom: 15 });
    expect(map().selectedId).toBe('a');
    const first = map().focus;
    await refresh();
    expect(map().focus).toBe(first);
  });

  it('follows the display to a corrected place', async () => {
    display.mockReturnValue({ data: { id: 'a', lng: -93.2, lat: 44.9 }, dataUpdatedAt: 1 });
    await open({ d: 'candy-lane' });
    display.mockReturnValue({ data: { id: 'a', lng: -93.2, lat: 44.95 }, dataUpdatedAt: 2 });
    await refresh();
    expect(map().focus).toEqual({ lng: -93.2, lat: 44.95, zoom: 15 });
    display.mockReturnValue({ data: { id: 'a', lng: -93.25, lat: 44.95 }, dataUpdatedAt: 3 });
    await refresh();
    expect(map().focus).toEqual({ lng: -93.25, lat: 44.95, zoom: 15 });
  });

  it.each([
    [{ id: 'a', lng: -93.2 }],
    [{ id: 'a', lat: 44.9 }],
    [null],
  ])('does not fly to a display without a full position: %p', async (data) => {
    display.mockReturnValue({ data, dataUpdatedAt: 1 });
    await open({ d: 'candy-lane' });
    expect(map().focus).toBeNull();
    expect(map().selectedId).toBe(data?.id ?? null);
  });

  it('keeps the view from the URL when the link has both a view and a display', async () => {
    display.mockReturnValue({ data: { id: 'a', lng: -93.2, lat: 44.9 }, dataUpdatedAt: 1 });
    await open({ at: '44.9,-93.2,13', d: 'candy-lane' });
    expect(map().focus).toBeNull();
    expect(map().selectedId).toBe('a');
  });

  it('does not fly to a display the visitor opened from the map, which is already in view', async () => {
    await open();
    await does(() => map().onPinPress!(LIT));
    display.mockReturnValue({ data: { id: 'a', lng: -93.2, lat: 44.9 }, dataUpdatedAt: 1 });
    await url({ d: 'candy-lane' });
    expect(map().focus).toBeNull();
    expect(map().selectedId).toBe('a');
  });

  it('writes each settled view to the map\'s own URL', async () => {
    await open();
    navSet.mockClear();
    await moveMap();
    expect(navSet).toHaveBeenCalledTimes(1);
    expect(navSet).toHaveBeenCalledWith({ at: AT });
    expect(routerSet).not.toHaveBeenCalled();
  });
});

describe('the map home screen: opening and closing a display', () => {
  it('opens a tapped pin\'s display as a new history entry, so the browser\'s Back closes it', async () => {
    window.history.replaceState({ key: 'map' }, '');
    await open();
    await does(() => map().onPinPress!(LIT));
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    expect(window.history.pushState).toHaveBeenCalledWith({ key: 'map' }, '');
    expect(routerSet).toHaveBeenCalledTimes(1);
    expect(routerSet).toHaveBeenCalledWith({ d: 'candy-lane' });
    expect(map().focus).toBeNull();
    window.history.replaceState(null, '');
  });

  it('shows the display in the panel with a way back, and takes "Best route here" away', async () => {
    await open({ at: '44.9,-93.2,13', f: 'lit,free' });
    await url({ at: '44.9,-93.2,13', f: 'lit,free', d: 'candy lane' });
    expect(mark('NearList')).toBeNull();
    expect(button('Best route here')).toBeUndefined();
    expect(button('Plan a lights route')).toBeUndefined();
    const back = button('‹ Back to the map')!;
    expect(back.outerHTML).toBe(
      await html(
        <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={s.text}>‹ Back to the map</Text>
        </Pressable>,
      ),
    );
    expect(back.getAttribute('style')).toBe('min-height: 44px; justify-content: center; align-self: flex-start;');
    expect(back.nextElementSibling).toBe(mark('DisplayView'));
    expect(back.parentElement!.children).toHaveLength(2);
    expect(displayView()).toEqual({ slug: 'candy lane', returnTo: '/?at=44.9,-93.2,13&d=candy+lane&f=lit,free', onClose: expect.any(Function) });
  });

  it('closes a display it opened itself by going back in history', async () => {
    await open();
    await does(() => map().onPinPress!(LIT));
    await url({ d: 'candy-lane' });
    await press(button('‹ Back to the map')!);
    expect(window.history.back).toHaveBeenCalledTimes(1);
    expect(routerSet).toHaveBeenCalledTimes(1);
  });

  it('closes a display opened by link by clearing it from the URL', async () => {
    await open({ d: 'candy-lane' });
    await press(button('‹ Back to the map')!);
    expect(window.history.back).not.toHaveBeenCalled();
    // Strict, because only a named `d: undefined` clears the display from the URL; an empty object leaves it.
    expect(routerSet.mock.calls).toStrictEqual([[{ d: undefined }]]);
  });

  it('gives the display the same way out for when it is missing', async () => {
    await open({ d: 'candy-lane' });
    await does(() => displayView().onClose!());
    expect(routerSet).toHaveBeenCalledWith({ d: undefined });
  });

  it('forgets its own history entry once the display has closed', async () => {
    await open();
    await does(() => map().onPinPress!(LIT));
    await url({ d: 'candy-lane' });
    await url({});
    await url({ d: 'dark-house' });
    routerSet.mockClear();
    await press(button('‹ Back to the map')!);
    expect(window.history.back).not.toHaveBeenCalled();
    expect(routerSet).toHaveBeenCalledWith({ d: undefined });
  });

  it('adds no second history entry when another display opens over an open one', async () => {
    await open({ d: 'candy-lane' });
    await does(() => map().onPinPress!(DARK));
    expect(window.history.pushState).not.toHaveBeenCalled();
    expect(routerSet).toHaveBeenCalledWith({ d: 'dark-house' });
    await url({ d: 'dark-house' });
    await press(button('‹ Back to the map')!);
    expect(window.history.back).not.toHaveBeenCalled();
    expect(routerSet).toHaveBeenLastCalledWith({ d: undefined });
  });

  it('adds no browser history entry in the phone apps', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    // The web build of React Native has no such call; the apps use it to move focus.
    const native = Object.assign(AccessibilityInfo, { sendAccessibilityEvent: jest.fn() });
    await open();
    await does(() => map().onPinPress!(LIT));
    expect(window.history.pushState).not.toHaveBeenCalled();
    expect(routerSet).toHaveBeenCalledWith({ d: 'candy-lane' });
    await url({ d: 'candy-lane' });
    await press(button('‹ Back to the map')!);
    expect(window.history.back).not.toHaveBeenCalled();
    expect(routerSet).toHaveBeenLastCalledWith({ d: undefined });
    Reflect.deleteProperty(native, 'sendAccessibilityEvent');
  });
});

describe('the map home screen: keeping its URL after a display closes', () => {
  it('writes nothing on a fresh link with a view and filters', async () => {
    await open({ at: '44.9,-93.2,13', f: 'lit' });
    expect(navSet).not.toHaveBeenCalled();
  });

  it('writes nothing for an empty filter value', async () => {
    await open({ f: '' });
    expect(navSet).not.toHaveBeenCalled();
  });

  it('puts the current view back when Back restored an older URL', async () => {
    await open();
    await moveMap();
    await url({ d: 'candy-lane' });
    navSet.mockClear();
    await url({});
    expect(navSet).toHaveBeenCalledTimes(1);
    expect(navSet).toHaveBeenCalledWith({ at: AT });
  });

  it('leaves a URL that already has the current view', async () => {
    await open();
    await moveMap();
    await url({ at: AT, d: 'candy-lane' });
    navSet.mockClear();
    await url({ at: AT });
    expect(navSet).not.toHaveBeenCalled();
  });

  it('puts the current view back when only the view in the URL changed', async () => {
    await open();
    await moveMap();
    await url({ at: AT });
    navSet.mockClear();
    await url({ at: '1,2,3' });
    expect(navSet).toHaveBeenCalledTimes(1);
    expect(navSet).toHaveBeenCalledWith({ at: AT });
  });

  it('puts the current filters back when Back restored older ones', async () => {
    await open({ f: 'lit' });
    await does(() => filterBar().onChange({ season: 'christmas', flags: ['lit', 'top'], tags: [] }));
    await url({ f: 'lit,top', d: 'candy-lane' });
    navSet.mockClear();
    await url({ f: 'lit' });
    expect(navSet).toHaveBeenCalledTimes(1);
    expect(navSet).toHaveBeenCalledWith({ f: 'lit,top' });
  });

  it('clears filters from the URL that were turned off since', async () => {
    await open({ f: 'lit' });
    await does(() => filterBar().onChange(NO_FILTERS));
    navSet.mockClear();
    await url({ f: 'lit', at: 'x' });
    expect(navSet).toHaveBeenCalledTimes(1);
    expect(navSet).toHaveBeenCalledWith({ f: undefined });
  });

  it('writes the filters again when they change while the URL stands still', async () => {
    await open({ f: 'lit' });
    navSet.mockClear();
    await does(() => filterBar().onChange({ season: 'christmas', flags: ['top'], tags: [] }));
    expect(navSet.mock.calls).toEqual([[{ f: 'top' }], [{ f: 'top' }]]);
  });

  it('writes nothing while a display is open', async () => {
    await open();
    await moveMap();
    await does(() => filterBar().onChange({ season: 'christmas', flags: ['top'], tags: [] }));
    await url({ at: AT, f: 'top' });
    navSet.mockClear();
    await url({ d: 'candy-lane' });
    expect(navSet).not.toHaveBeenCalled();
  });

  it('writes nothing while another page is on top of the map', async () => {
    await open();
    await moveMap();
    await does(() => filterBar().onChange({ season: 'christmas', flags: ['top'], tags: [] }));
    await url({ at: AT, f: 'top' });
    navSet.mockClear();
    focused.mockReturnValue(false);
    await url({});
    expect(navSet).not.toHaveBeenCalled();
    focused.mockReturnValue(true);
    await refresh();
    expect(navSet.mock.calls).toEqual([[{ at: AT }], [{ f: 'top' }]]);
  });

  it('keeps its own history entry while another page is on top', async () => {
    await open();
    await does(() => map().onPinPress!(LIT));
    focused.mockReturnValue(false);
    await url({});
    await url({ d: 'candy-lane' });
    await press(button('‹ Back to the map')!);
    expect(window.history.back).toHaveBeenCalledTimes(1);
  });
});

describe('the map home screen: search', () => {
  it('opens a display chosen in search and flies to it at the row\'s zoom', async () => {
    await open();
    await does(() => searchBox().onChoose(FOUND));
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    expect(routerSet).toHaveBeenCalledWith({ d: 'candy-lane' });
    expect(map().focus).toEqual({ lng: -93.2, lat: 44.9, zoom: 16 });
    expect(map().marker).toBeNull();
    expect(nearList().chosen).toBeNull();
    expect(nearList().place).toBeNull();
  });

  it('marks a chosen place, flies to it and measures the lists from it', async () => {
    await open();
    await does(() => searchBox().onChoose(PLACE));
    expect(routerSet).not.toHaveBeenCalled();
    expect(window.history.back).not.toHaveBeenCalled();
    expect(map().focus).toEqual({ lng: -93.35, lat: 44.89, zoom: 12 });
    expect(map().marker).toEqual({ lng: -93.35, lat: 44.89, label: 'Edina' });
    expect(nearList().place).toEqual({ lng: -93.35, lat: 44.89, label: 'Edina' });
    expect(nearList().chosen).toBe('place');
    expect(nearList().origin).toEqual({ from: 'place', point: { lng: -93.35, lat: 44.89, label: 'Edina' } });
  });

  it('closes an open display when a place is chosen', async () => {
    await open({ d: 'candy-lane' });
    await does(() => searchBox().onChoose(PLACE));
    expect(routerSet).toHaveBeenCalledTimes(1);
    expect(routerSet).toHaveBeenCalledWith({ d: undefined });
    expect(map().marker).toEqual({ lng: -93.35, lat: 44.89, label: 'Edina' });
  });

  it('swaps to a display chosen in search while another is open, without closing first', async () => {
    await open({ d: 'dark-house' });
    await does(() => searchBox().onChoose(FOUND));
    expect(routerSet).toHaveBeenCalledTimes(1);
    expect(routerSet).toHaveBeenCalledWith({ d: 'candy-lane' });
    expect(window.history.pushState).not.toHaveBeenCalled();
  });

  it('drops the place marker when a display is chosen next', async () => {
    await open();
    await does(() => searchBox().onChoose(PLACE));
    await does(() => searchBox().onChoose(FOUND));
    expect(map().marker).toBeNull();
    expect(map().focus).toEqual({ lng: -93.2, lat: 44.9, zoom: 16 });
  });

  it('forgets the place when the search is cleared, and goes back to choosing the start itself', async () => {
    await open();
    await does(() => searchBox().onChoose(PLACE));
    await does(() => searchBox().onClear!());
    expect(map().marker).toBeNull();
    expect(nearList().place).toBeNull();
    expect(nearList().chosen).toBeNull();
  });

  it('keeps a start the person chose themselves when the search is cleared', async () => {
    await open();
    await does(() => searchBox().onChoose(PLACE));
    await does(() => nearList().onChoose('home'));
    await does(() => searchBox().onClear!());
    expect(nearList().place).toBeNull();
    expect(nearList().chosen).toBe('home');
  });
});

describe('the map home screen: the heat map', () => {
  const heatOn = async () => {
    await does(() => map().onToggleHeat!());
    await loaded();
  };
  const heatCalls = () => rpc.mock.calls.filter(([name]) => name === 'display_heat');

  it('is off at first: no layer, no note, no question to the database', async () => {
    await open();
    await moveMap();
    await loaded();
    expect(map().heat).toBeNull();
    expect(status()).toBe('2 displays, 1 lit tonight');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('loads the cells for the padded view and the filters, without the top-rated flag, and draws them', async () => {
    await open({ f: 'halloween,lit,top,free' });
    await moveMap();
    await heatOn();
    const box = paddedBox(BOUNDS, 12.3);
    expect(heatCalls()).toEqual([
      ['display_heat', {
        min_lng: box.minLng, min_lat: box.minLat, max_lng: box.maxLng, max_lat: box.maxLat, p_cell: 11.25 / 4096,
        p_season: 'halloween', p_tags: ['free'], p_lit_only: true, p_photos: false, p_new: false, p_owner: false,
      }],
    ]);
    expect(Object.keys(heatCalls()[0][1])).not.toContain('p_top');
    expect(map().heat).toEqual(HEAT);
    expect(status()).toBe('2 matching displays, 1 lit tonight. Heat map on');
    expect(client.getQueryData(['heat', box, 11.25 / 4096, { season: 'halloween', flags: ['lit', 'top'], tags: ['free'] }])).toEqual(HEAT);
  });

  it('draws an empty layer while the cells load', async () => {
    rpc.mockReturnValue(new Promise(() => {}));
    await open();
    await moveMap();
    await heatOn();
    expect(map().heat).toEqual([]);
    expect(status()).toBe('2 displays, 1 lit tonight. Heat map on');
  });

  it('turns off again on a second tap', async () => {
    await open();
    await moveMap();
    await heatOn();
    await heatOn();
    expect(map().heat).toBeNull();
    expect(status()).toBe('2 displays, 1 lit tonight');
  });

  it('asks for nothing before the map says what is in view', async () => {
    await open();
    await heatOn();
    expect(rpc).not.toHaveBeenCalled();
    expect(map().heat).toEqual([]);
  });

  it('asks again for each new view, cell size and filter', async () => {
    await open();
    await moveMap();
    await heatOn();
    await moveMap({ ...VIEW, lng: -95 }, { minLng: -95.2, minLat: 44.9, maxLng: -94.9, maxLat: 45.05 });
    await loaded();
    expect(heatCalls()).toHaveLength(2);
    expect(heatCalls()[1][1].min_lng).toBe(paddedBox({ minLng: -95.2, minLat: 44.9, maxLng: -94.9, maxLat: 45.05 }, 12.3).minLng);
    await does(() => filterBar().onChange({ season: 'easter', flags: [], tags: [] }));
    await loaded();
    expect(heatCalls()).toHaveLength(3);
    expect(heatCalls()[2][1].p_season).toBe('easter');
  });

  it('keeps the last cells on the map while the next view loads', async () => {
    await open();
    await moveMap();
    await heatOn();
    rpc.mockReturnValue(new Promise(() => {}));
    await moveMap({ ...VIEW, lng: -95 }, { minLng: -95.2, minLat: 44.9, maxLng: -94.9, maxLat: 45.05 });
    await loaded();
    expect(map().heat).toEqual(HEAT);
  });

  it('asks just under street zoom, and not from zoom 17, where the pins show instead', async () => {
    await open();
    await moveMap({ ...VIEW, zoom: 16.99 });
    await heatOn();
    expect(heatCalls()).toHaveLength(1);
    expect(heatCalls()[0][1].p_cell).toBe(0.0005);
    cleanup();
    rpc.mockClear();
    await open();
    await moveMap({ ...VIEW, zoom: 17 });
    await heatOn();
    expect(rpc).not.toHaveBeenCalled();
    expect(status()).toBe('2 displays, 1 lit tonight. Heat map on');
  });

  it('asks to zoom in, with no layer and no question, when the view is wider than the database allows', async () => {
    await open();
    await moveMap({ lng: -93, lat: 45, zoom: 3 }, { minLng: -120, minLat: 30, maxLng: -70, maxLat: 55 });
    await heatOn();
    expect(rpc).not.toHaveBeenCalled();
    expect(map().heat).toBeNull();
    expect(status()).toBe('2 displays, 1 lit tonight. Zoom in to see the heat map');
  });

  it('says the heat map could not load when the database refuses', async () => {
    rpc.mockResolvedValue({ data: HEAT, error: { message: 'down' } });
    await open();
    await moveMap();
    await heatOn();
    expect(status()).toBe('2 displays, 1 lit tonight. Could not load the heat map');
    expect(map().heat).toEqual([]);
  });

  it('asks the database for nothing when the app has none', async () => {
    mockConfigured = false;
    await open();
    await moveMap();
    await heatOn();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('lists every note in order after the counts', async () => {
    streets.mockReturnValue({ streets: undefined, neighborhoods: undefined, failed: true });
    await open();
    await moveMap();
    await heatOn();
    expect(status()).toBe('2 displays, 1 lit tonight. Could not load the glowing streets. Heat map on');
  });
});

describe('the map home screen: the route planner', () => {
  it('opens the planner in place of the list, with what it needs, from "Plan a lights route"', async () => {
    location.mockReturnValue({ located: { state: 'on', point: ME }, ask });
    home.mockReturnValue({ data: { lng: -93.5, lat: 45.1 }, isError: false, isLoading: false, refetch: refetchHome });
    await open({ at: '44.9,-93.2,13', f: 'easter' });
    await moveMap();
    await does(() => searchBox().onChoose(PLACE));
    expect(mark('RoutePlanner')).toBeNull();
    await press(button('Plan a lights route')!);
    expect(mark('NearList')).toBeNull();
    expect(button('Best route here')).toBeUndefined();
    const holder = mark('RoutePlanner')!.parentElement!;
    expect(holder.getAttribute('style')).toBeNull();
    expect(holder.parentElement!.children).toHaveLength(1);
    expect(planner()).toEqual({
      box: BOUNDS,
      located: { state: 'on', point: ME },
      onAskLocation: ask,
      home: { lng: -93.5, lat: 45.1 },
      searched: { lng: -93.35, lat: 44.89, label: 'Edina' },
      season: 'easter',
      quick: 0,
      onRoute: expect.any(Function),
      onOpenStop: expect.any(Function),
      onClose: expect.any(Function),
      returnTo: '/?at=44.9,-93.2,13&f=easter',
      opening: undefined,
      backRef: expect.objectContaining({ current: mark('RoutePlanner') }),
    });
  });

  it('gives the planner nothing it does not have yet', async () => {
    await open();
    await press(button('Plan a lights route')!);
    expect(planner()).toMatchObject({ box: null, home: null, searched: null, season: 'christmas', quick: 0 });
  });

  it('plans at once from "Best route here", and again each time it is pressed', async () => {
    await open();
    await press(button('Best route here')!);
    expect(planner().quick).toBe(1);
    expect(planner().opening).toBeUndefined();
    await does(() => planner().onClose());
    expect(mark('RoutePlanner')).toBeNull();
    expect(mark('NearList')).not.toBeNull();
    await press(button('Plan a lights route')!);
    expect(planner().quick).toBe(0);
  });

  it('draws the planned route on the map, with the treat stop as its end', async () => {
    await open();
    await press(button('Plan a lights route')!);
    expect(map().route).toBeNull();
    await does(() => planner().onRoute(ROUTE));
    expect(map().route).toEqual({ line: ROUTE.line, stops: [STOP], end: { name: 'Cocoa' } });
  });

  it('draws no route that has no stops', async () => {
    await open();
    await press(button('Plan a lights route')!);
    await does(() => planner().onRoute({ ...ROUTE, stops: [] }));
    expect(map().route).toBeNull();
  });

  it('takes the route off the map when the planner closes, and does not bring it back', async () => {
    await open();
    await press(button('Plan a lights route')!);
    await does(() => planner().onRoute(ROUTE));
    await does(() => planner().onClose());
    expect(map().route).toBeNull();
    await press(button('Plan a lights route')!);
    expect(map().route).toBeNull();
  });

  it('ignores a route that arrives after the planner closed', async () => {
    await open();
    await press(button('Plan a lights route')!);
    const late = planner().onRoute;
    await does(() => planner().onClose());
    await does(() => late(ROUTE));
    expect(map().route).toBeNull();
  });

  it('opens a display stop over the route and flies to it', async () => {
    await open();
    await press(button('Plan a lights route')!);
    await does(() => planner().onOpenStop(STOP));
    expect(routerSet).toHaveBeenCalledWith({ d: 'stop-house' });
    expect(map().focus).toEqual({ lng: -93.21, lat: 44.91, zoom: 15 });
  });

  it('only flies to a street stop, closer in', async () => {
    await open();
    await press(button('Plan a lights route')!);
    await does(() => planner().onOpenStop({ ...STOP, kind: 'street', slug: 'not-a-display' }));
    expect(routerSet).not.toHaveBeenCalled();
    expect(map().focus).toEqual({ lng: -93.21, lat: 44.91, zoom: 16 });
  });

  it('only flies to a display stop that has no page', async () => {
    await open();
    await press(button('Plan a lights route')!);
    await does(() => planner().onOpenStop({ ...STOP, slug: null }));
    expect(routerSet).not.toHaveBeenCalled();
    expect(map().focus).toEqual({ lng: -93.21, lat: 44.91, zoom: 15 });
  });

  it('keeps the planner, hidden, under a display opened from the route, and offers the way back to the route', async () => {
    await open();
    await press(button('Plan a lights route')!);
    await does(() => planner().onRoute(ROUTE));
    await url({ d: 'stop-house' });
    const back = button('‹ Back to the route')!;
    expect(button('‹ Back to the map')).toBeUndefined();
    expect([...back.parentElement!.children].map((el) => el.getAttribute('data-testid') ?? el.firstElementChild?.getAttribute('data-testid') ?? el.textContent)).toEqual(['‹ Back to the route', 'DisplayView', 'RoutePlanner']);
    expect(mark('RoutePlanner')!.parentElement!.getAttribute('style')).toBe('display: none;');
    expect(map().route).toEqual({ line: ROUTE.line, stops: [STOP], end: { name: 'Cocoa' } });
    expect(button('Best route here')).toBeUndefined();
    await url({});
    expect(mark('RoutePlanner')!.parentElement!.getAttribute('style')).toBeNull();
    expect(mark('DisplayView')).toBeNull();
  });
});

describe('the map home screen: keyboard focus follows the panel', () => {
  it('leaves focus alone when the screen opens', async () => {
    await open();
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when a link opens a display', async () => {
    await open({ d: 'candy-lane' });
    expect(document.activeElement).toBe(document.body);
  });

  it('moves to the planner\'s back control when the planner opens, and to "Plan a lights route" when it closes', async () => {
    await open();
    await press(button('Plan a lights route')!);
    expect(document.activeElement).toBe(mark('RoutePlanner'));
    await does(() => planner().onClose());
    expect(document.activeElement).toBe(button('Plan a lights route'));
  });

  it('moves to the display\'s back button when a display opens, and to the list\'s first button when it closes', async () => {
    await open();
    await url({ d: 'candy-lane' });
    expect(document.activeElement).toBe(button('‹ Back to the map'));
    await url({});
    expect(document.activeElement).toBe(button('Plan a lights route'));
  });

  it('moves between the route and a display opened from it', async () => {
    await open();
    await press(button('Plan a lights route')!);
    await url({ d: 'stop-house' });
    expect(document.activeElement).toBe(button('‹ Back to the route'));
    await url({});
    expect(document.activeElement).toBe(mark('RoutePlanner'));
  });

  it('stays put when the screen draws again without a panel change', async () => {
    await open();
    await press(button('Plan a lights route')!);
    (document.activeElement as HTMLElement).blur();
    await refresh();
    expect(document.activeElement).toBe(document.body);
  });
});

describe('the map home screen: the Tonight card', () => {
  const ready = () => {
    evening.mockReturnValue(true);
    tonight.mockReturnValue({ hidden: false, justHidden: false, hide, show });
    location.mockReturnValue({ located: { state: 'on', point: ME }, ask });
  };

  it('shows in the evening from the person\'s location, under the title row', async () => {
    ready();
    await open({ f: 'halloween' });
    expect(tonightCard()).toEqual({ start: ME, located: true, season: 'halloween', onOpen: expect.any(Function), onHide: hide });
    expect(mark('side-panel')!.children[0].children[2].outerHTML).toBe(
      await html(header('2 displays, 1 lit tonight', '/login?next=%2Fadd', <div data-testid="TonightCard" />)),
    );
    expect(mark('TonightHidden')).toBeNull();
  });

  it('does not show before the evening', async () => {
    ready();
    evening.mockReturnValue(false);
    await open();
    expect(mark('TonightCard')).toBeNull();
  });

  it.each([[undefined], [true]])('does not show while its hidden state is %p', async (hidden) => {
    ready();
    tonight.mockReturnValue({ hidden, justHidden: false, hide, show });
    await open();
    expect(mark('TonightCard')).toBeNull();
    expect(mark('TonightHidden')).toBeNull();
  });

  it('does not show over an open display', async () => {
    ready();
    await open({ d: 'candy-lane' });
    expect(mark('TonightCard')).toBeNull();
  });

  it('does not show beside the planner', async () => {
    ready();
    await open();
    await press(button('Plan a lights route')!);
    expect(mark('TonightCard')).toBeNull();
  });

  it('waits, without a card, while location is being asked', async () => {
    ready();
    location.mockReturnValue({ located: { state: 'asking', point: null }, ask });
    await open();
    await moveMap();
    expect(mark('TonightCard')).toBeNull();
  });

  it('has no card before the map settles when location is refused', async () => {
    ready();
    location.mockReturnValue({ located: { state: 'refused', point: null }, ask });
    await open();
    expect(mark('TonightCard')).toBeNull();
  });

  it('starts from the map center when location is refused, and moves only once the map settles a mile away', async () => {
    ready();
    location.mockReturnValue({ located: { state: 'refused', point: null }, ask });
    await open();
    await moveMap();
    expect(tonightCard()).toMatchObject({ start: { lng: -93.265, lat: 44.9778 }, located: false, season: 'christmas' });
    await moveMap({ ...VIEW, lat: 44.98 });
    expect(tonightCard().start).toEqual({ lng: -93.265, lat: 44.9778 });
    await moveMap({ ...VIEW, lat: 45.1 });
    expect(tonightCard().start).toEqual({ lng: -93.265, lat: 45.1 });
  });

  it('opens the planner with the card\'s plan', async () => {
    ready();
    await open();
    await does(() => tonightCard().onOpen(OPENING));
    expect(planner().opening).toBe(OPENING);
    expect(planner().quick).toBe(0);
    expect(mark('TonightCard')).toBeNull();
    await does(() => planner().onClose());
    await press(button('Plan a lights route')!);
    expect(planner().opening).toBeUndefined();
  });

  it('shows "Hidden until tomorrow" with Undo in the card\'s place right after it is hidden', async () => {
    ready();
    tonight.mockReturnValue({ hidden: true, justHidden: true, hide, show });
    await open();
    expect(mark('TonightCard')).toBeNull();
    expect(tonightHidden()).toEqual({ onUndo: show });
    expect(mark('side-panel')!.children[0].children[2].outerHTML).toBe(
      await html(header('2 displays, 1 lit tonight', '/login?next=%2Fadd', <div data-testid="TonightHidden" />)),
    );
  });

  it.each([
    ['it was hidden on an earlier visit', { hidden: true, justHidden: false }, {}, false],
    ['the card is showing again', { hidden: false, justHidden: true }, {}, false],
    ['a display is open', { hidden: true, justHidden: true }, { d: 'candy-lane' }, false],
    ['the planner is open', { hidden: true, justHidden: true }, {}, true],
  ])('shows no "Hidden until tomorrow" when %s', async (_why, state, at, planning) => {
    tonight.mockReturnValue({ ...state, hide, show });
    await open(at);
    if (planning) await press(button('Plan a lights route')!);
    expect(mark('TonightHidden')).toBeNull();
  });
});

describe('the map home screen on a phone', () => {
  beforeEach(() => phone());

  it('is the phone layout up to 767 px wide', async () => {
    phone(767);
    await open();
    expect(mark('Sheet')).not.toBeNull();
    expect(mark('side-panel')).toBeNull();
  });

  it('floats search and filters over the top of the map, below the status bar', async () => {
    insets.mockReturnValue({ top: 40 });
    await open({ f: 'easter' });
    const top = page.container.firstElementChild!.firstElementChild!;
    expect(top.outerHTML).toBe(
      await html(
        <View style={{ position: 'absolute', top: 48, left: 12, right: 12, zIndex: 2 }}>
          <div data-testid="SearchBox" />
          <View style={{ marginTop: 8 }}>
            <div data-testid="FilterBar" />
          </View>
        </View>,
      ),
    );
    expect(top.getAttribute('style')).toBe('position: absolute; top: 48px; left: 12px; right: 12px; z-index: 2;');
    expect(mark('FilterBar')!.parentElement!.getAttribute('style')).toBe('margin-top: 8px;');
    expect(searchBox()).toEqual({ near: null, season: 'easter', onChoose: expect.any(Function), onClear: expect.any(Function), listHeight: 290, floating: true });
    expect(filterBar()).toEqual({ filters: { season: 'easter', flags: [], tags: [] }, onChange: expect.any(Function), floating: true });
  });

  it('keeps the search list to 40% of a short screen', async () => {
    phone(390, 640);
    insets.mockReturnValue({ top: 40 });
    await open();
    expect(searchBox().listHeight).toBe(240);
  });

  it('fills the screen with the map', async () => {
    await open();
    const holder = mark('Map')!.parentElement!;
    expect(holder.outerHTML).toBe(await html(<View style={StyleSheet.absoluteFill}><div data-testid="Map" /></View>));
    expect(holder.getAttribute('style')).toBeNull();
  });

  it('puts the title row and the list in a sheet that starts at its peek, below the status bar', async () => {
    insets.mockReturnValue({ top: 40 });
    await open();
    expect(sheet()).toEqual({ snap: 'peek', onSnap: expect.any(Function), windowHeight: 760, peek: 148, header: expect.anything(), children: expect.anything() });
    expect(mark('sheet-header')!.innerHTML).toBe(await html(header('2 displays, 1 lit tonight', '/login?next=%2Fadd')));
    expect(mark('sheet-body')!.contains(mark('NearList'))).toBe(true);
    expect(page.container.firstElementChild!.lastElementChild).toBe(mark('Sheet'));
  });

  it('keeps the map clear of the sheet up to its half stop', async () => {
    await open();
    expect(map().bottomInset).toBe(148);
    await does(() => sheet().onSnap('half'));
    expect(sheet().snap).toBe('half');
    expect(map().bottomInset).toBe(400);
    await does(() => sheet().onSnap('full'));
    expect(sheet().snap).toBe('full');
    expect(map().bottomInset).toBe(400);
  });

  it('floats "Best route here" 12 px above the sheet, across the whole width', async () => {
    await open();
    const holder = button('Best route here')!.parentElement!;
    expect(holder.outerHTML).toBe(
      await html(
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, alignItems: 'center', bottom: 160 }}>
          <Pressable accessibilityRole="button" style={[s.btn, false, { borderRadius: 999, paddingHorizontal: 18, boxShadow: shadow.low }]}>
            <Text style={s.btnText}>Best route here</Text>
          </Pressable>
        </View>,
      ),
    );
    expect(holder.getAttribute('style')).toBe('position: absolute; left: 0px; right: 0px; align-items: center; bottom: 160px;');
    await does(() => sheet().onSnap('full'));
    expect(button('Best route here')!.parentElement!.getAttribute('style')).toContain('bottom: 412px;');
  });

  it('makes room in the peek for the Tonight card', async () => {
    evening.mockReturnValue(true);
    tonight.mockReturnValue({ hidden: false, justHidden: false, hide, show });
    location.mockReturnValue({ located: { state: 'on', point: ME }, ask });
    await open();
    expect(sheet().peek).toBe(300);
    expect(map().bottomInset).toBe(300);
    expect(mark('sheet-header')!.contains(mark('TonightCard'))).toBe(true);
  });

  it('keeps that room for "Hidden until tomorrow"', async () => {
    tonight.mockReturnValue({ hidden: true, justHidden: true, hide, show });
    await open();
    expect(sheet().peek).toBe(300);
  });

  it('opens a link to a display with the sheet at half', async () => {
    await open({ d: 'candy-lane' });
    expect(sheet().snap).toBe('half');
  });

  it('raises the sheet to half and centers the pin, at the map\'s own zoom, when a pin is tapped', async () => {
    await open();
    await does(() => map().onPinPress!(LIT));
    expect(sheet().snap).toBe('half');
    expect(map().focus).toEqual({ lng: -93.2, lat: 44.9 });
  });

  it('leaves a full sheet full when a display opens', async () => {
    await open();
    await does(() => sheet().onSnap('full'));
    await does(() => map().onPinPress!(LIT));
    expect(sheet().snap).toBe('full');
  });

  it('drops the sheet back to its peek when the display closes, however it closes', async () => {
    await open({ d: 'candy-lane' });
    await does(() => sheet().onSnap('full'));
    await url({});
    expect(sheet().snap).toBe('peek');
  });

  it('keeps the sheet where it is when one display replaces another', async () => {
    await open({ d: 'candy-lane' });
    await does(() => sheet().onSnap('full'));
    await url({ d: 'dark-house' });
    expect(sheet().snap).toBe('full');
    expect(displayView().slug).toBe('dark-house');
  });

  it('raises the sheet to half for "Best route here" and for the Tonight card\'s plan, but not above full', async () => {
    evening.mockReturnValue(true);
    tonight.mockReturnValue({ hidden: false, justHidden: false, hide, show });
    location.mockReturnValue({ located: { state: 'on', point: ME }, ask });
    await open();
    await press(button('Best route here')!);
    expect(sheet().snap).toBe('half');
    await does(() => planner().onClose());
    await does(() => sheet().onSnap('full'));
    await press(button('Best route here')!);
    expect(sheet().snap).toBe('full');
    await does(() => planner().onClose());
    await does(() => tonightCard().onOpen(OPENING));
    expect(sheet().snap).toBe('full');
    await does(() => planner().onClose());
    await does(() => sheet().onSnap('peek'));
    await does(() => tonightCard().onOpen(OPENING));
    expect(sheet().snap).toBe('half');
  });

  it('leaves the sheet at its peek for "Plan a lights route"', async () => {
    await open();
    await press(button('Plan a lights route')!);
    expect(sheet().snap).toBe('peek');
    expect(mark('sheet-body')!.contains(mark('RoutePlanner'))).toBe(true);
  });

  it('gives an open display the whole sheet: no title row when there is nothing to note', async () => {
    await open({ d: 'candy-lane' });
    expect(mark('sheet-header')!.innerHTML).toBe('');
    expect(sheet().header).toBeNull();
    expect(mark('sheet-body')!.contains(mark('DisplayView'))).toBe(true);
  });

  it('gives the planner the whole sheet too', async () => {
    await open();
    await press(button('Plan a lights route')!);
    expect(sheet().header).toBeNull();
  });

  it('keeps only the notes above an open display', async () => {
    streets.mockReturnValue({ streets: undefined, neighborhoods: undefined, failed: true });
    pins.mockReturnValue({ data: undefined, isError: false, refetch: refetchPins });
    await open({ d: 'candy-lane' });
    await does(() => map().onToggleHeat!());
    expect(mark('sheet-header')!.innerHTML).toBe(
      await html(
        <View style={{ gap: 8 }}>
          <Text style={s.dim}>Loading displays. Could not load the glowing streets. Heat map on</Text>
        </View>,
      ),
    );
    expect(mark('sheet-header')!.firstElementChild!.getAttribute('style')).toBe('gap: 8px;');
  });

  it('keeps only the failed-load alert above the planner', async () => {
    pins.mockReturnValue({ data: undefined, isError: true, refetch: refetchPins });
    await open();
    await press(button('Plan a lights route')!);
    expect(mark('sheet-header')!.innerHTML).toBe(await html(<View style={{ gap: 8 }}>{loadError}</View>));
  });

  it('keeps the notes and the alert together above an open display', async () => {
    streets.mockReturnValue({ streets: undefined, neighborhoods: undefined, failed: true });
    pins.mockReturnValue({ data: undefined, isError: true, refetch: refetchPins });
    await open({ d: 'candy-lane' });
    expect(mark('sheet-header')!.innerHTML).toBe(
      await html(
        <View style={{ gap: 8 }}>
          <Text style={s.dim}>Could not load the glowing streets</Text>
          {loadError}
        </View>,
      ),
    );
  });
});
