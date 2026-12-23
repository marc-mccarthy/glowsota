import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { cleanup, press, render } from '@/testing/web';
import { type Filters, NO_FILTERS } from '@/lib/filters';
import type { Located } from '@/lib/location';
import type { NearRow } from '@/lib/near';
import { supabase } from '@/lib/supabase';
import { c, s } from '@/lib/theme';

import { NearList, RemoveHome, useHome } from './NearList';

let mockConfigured = true;
// Lets one test switch Supabase off between the lists and the trending block, which render in that order.
let mockOffAfterRows = false;
jest.mock('@/lib/supabase', () => ({
  get configured() {
    return mockConfigured;
  },
  supabase: { rpc: jest.fn() },
}));

type MockChipProps = { label: string; a11y: string; on: boolean; onPress: () => void; ref: unknown };
type MockChipRowProps = { label: string; name: string; testID: string; children: ReactNode };
type MockLinkProps = { href: string; style: object; children: ReactNode };
type MockRowProps = { row: NearRow; testID: string; hovered: boolean; onHover: (id: string | null) => void; onOpen: (row: NearRow) => void };
const mockRows: Record<string, MockRowProps> = {};
jest.mock('@/components/DisplayRow', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    DisplayRow: (props: MockRowProps) => {
      mockRows[props.testID] = props;
      if (mockOffAfterRows) mockConfigured = false;
      return createElement('div', { 'data-testid': props.testID, 'data-hovered': String(props.hovered) }, props.row.title);
    },
  };
});

type MockStreetProps = { point: unknown; miles: number; season: string; near: string; onOpen: unknown };
let mockStreets: MockStreetProps | null = null;
jest.mock('@/components/BestStreets', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    BestStreets: (props: MockStreetProps) => {
      mockStreets = props;
      if (mockOffAfterRows) mockConfigured = true;
      return createElement('div', { 'data-testid': 'best-streets' });
    },
  };
});

jest.mock('@/components/Chip', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    Chip: ({ label, a11y, on, onPress, ref }: MockChipProps) =>
      createElement('button', { ref, 'data-chip': label, 'aria-label': a11y, 'aria-pressed': on, onClick: onPress }, label),
  };
});

jest.mock('@/components/ChipRow', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    ChipRow: ({ label, name, testID, children }: MockChipRowProps) =>
      createElement('div', { 'data-testid': testID, 'data-name': name, 'aria-label': label }, children),
  };
});

jest.mock('expo-router', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    Link: ({ href, style, children }: MockLinkProps) => createElement('a', { 'data-href': href, 'data-style': JSON.stringify(style) }, children),
  };
});

const rpc = supabase.rpc as jest.Mock;

const HERE = { lng: -93.26512, lat: 44.97781 };
const ORIGIN = { from: 'me' as const, point: HERE };
const ON: Located = { state: 'on', point: HERE };
const OFF: Located = { state: 'off', point: null };
const REFUSED: Located = { state: 'refused', point: null };
const ASKING: Located = { state: 'asking', point: null };

const row = (id: string): NearRow => ({ id, slug: `slug-${id}`, title: `Display ${id}`, lng: -93, lat: 45, lit_state: 'unknown', confirmed: true, like_count: 0, thumb: null, meters: 100 });
const rows = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => row(`${prefix}${i + 1}`));

type Answer = unknown[] | Error | Promise<never>;
let lit: Answer;
let all: Answer;
let trend: Answer;
let home: unknown[];
let rpcError: Record<string, Error>;

const forever = () => new Promise<never>(() => {});

function answers() {
  rpc.mockImplementation(async (name: string, args?: { p_limit: number }) => {
    if (rpcError[name]) return { data: null, error: rpcError[name] };
    if (name === 'my_home') return { data: home, error: null };
    if (name === 'nearby_displays' || name === 'trending_near') {
      const answer = name === 'trending_near' ? trend : args!.p_limit === 10 ? lit : all;
      if (answer instanceof Error) return { data: null, error: answer };
      return { data: await answer, error: null };
    }
    return { data: null, error: null };
  });
}

function props(over: Partial<Parameters<typeof NearList>[0]> = {}): Parameters<typeof NearList>[0] {
  return {
    origin: ORIGIN,
    chosen: null,
    onChoose: jest.fn(),
    miles: 5,
    onMiles: jest.fn(),
    located: ON,
    onAskLocation: jest.fn(),
    center: null,
    place: null,
    signedIn: true,
    home: null,
    homeFailed: false,
    homeLoading: false,
    onRetryHome: jest.fn(),
    returnTo: '/near',
    hoveredId: null,
    onHover: jest.fn(),
    onOpen: jest.fn(),
    onOpenStreet: jest.fn(),
    filters: NO_FILTERS,
    onClearFilters: jest.fn(),
    ...over,
  };
}

/** Lets the queries answer and the screen catch up. */
async function wait() {
  for (let i = 0; i < 3; i += 1) await act(async () => void (await new Promise((done) => setTimeout(done, 0))));
}

async function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const view = await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  await wait();
  return { ...view, client, invalidate, rerender: (next: ReactElement) => view.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>) };
}

const list = (over: Partial<Parameters<typeof NearList>[0]> = {}) => {
  const given = props(over);
  return show(<NearList {...given} />).then((view) => ({ ...view, given }));
};

const look = (el: Element | null | undefined) => `${el!.className} | ${el!.getAttribute('style')}`;

/** How react-native-web draws the same element with the same style. */
async function probe(ui: ReactElement, pick: (root: Element) => Element | null = (root) => root.firstElementChild) {
  const { container } = await render(ui);
  return look(pick(container));
}

const button = (container: Element, text: string) =>
  [...container.querySelectorAll('[role="button"]')].find((el) => el.textContent === text) ?? null;
const chip = (container: Element, label: string) => container.querySelector(`[data-chip="${label}"]`)!;
const alertText = (container: Element) => [...container.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
const headings = (container: Element) => [...container.querySelectorAll('[role="heading"]')].map((el) => el.textContent);
const said = (container: Element) => container.querySelector('[data-testid="near-chips"]')!.nextElementSibling!;
const ghostButton = () => probe(<Pressable accessibilityRole="button" style={[s.btn, s.btnGhost]} />);
const ghostText = () => probe(<Text style={s.btnGhostText} />);
const errorRow = () => probe(<View style={[s.row, { justifyContent: 'space-between' }]} />);
const errorLine = () => probe(<Text style={s.error} role="alert" />);
const keys = (client: QueryClient) => client.getQueryCache().getAll().map((q) => q.queryKey);

beforeEach(() => {
  jest.clearAllMocks();
  mockConfigured = true;
  mockOffAfterRows = false;
  home = [];
  mockStreets = null;
  for (const key of Object.keys(mockRows)) delete mockRows[key];
  lit = [];
  all = [];
  trend = [];
  rpcError = {};
  answers();
});
afterEach(cleanup);

function Home({ userId }: { userId: string | null }) {
  const q = useHome(userId);
  return <Text testID="home">{JSON.stringify({ data: q.data === undefined ? 'none' : q.data, status: q.status, error: q.error?.message ?? null })}</Text>;
}
const homeSeen = (container: Element) => JSON.parse(container.querySelector('[data-testid="home"]')!.textContent!);

describe('useHome', () => {
  it('reads the first saved home, kept under the person it belongs to', async () => {
    home = [{ lng: -93.1, lat: 44.9 }, { lng: 1, lat: 2 }];
    const { container, client } = await show(<Home userId="u1" />);
    expect(homeSeen(container)).toEqual({ data: { lng: -93.1, lat: 44.9 }, status: 'success', error: null });
    expect(rpc.mock.calls).toEqual([['my_home']]);
    expect(keys(client)).toEqual([['home', 'u1']]);
  });

  it('gives null when the person has no home saved', async () => {
    const { container } = await show(<Home userId="u1" />);
    expect(homeSeen(container)).toEqual({ data: null, status: 'success', error: null });
  });

  it('fails with the database error', async () => {
    rpcError.my_home = new Error('home is down');
    const { container } = await show(<Home userId="u1" />);
    expect(homeSeen(container)).toEqual({ data: 'none', status: 'error', error: 'home is down' });
  });

  it('asks nothing for a signed-out visitor', async () => {
    const { container } = await show(<Home userId={null} />);
    expect(homeSeen(container)).toEqual({ data: 'none', status: 'pending', error: null });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('asks nothing when Supabase is not configured', async () => {
    mockConfigured = false;
    await show(<Home userId="u1" />);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('RemoveHome', () => {
  it('shows one underlined button in a row', async () => {
    const { container } = await show(<RemoveHome />);
    const remove = button(container, 'Remove my home')!;
    expect(look(container.firstElementChild)).toBe(await probe(<View style={s.row} />));
    expect(look(remove)).toBe(await probe(<Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }} />));
    expect(look(remove.firstElementChild)).toBe(await probe(<Text style={[s.dim, { textDecorationLine: 'underline' }]} />));
    expect(alertText(container)).toEqual([]);
  });

  it('clears the home and marks the saved home stale, with nobody to tell', async () => {
    const { container, invalidate } = await show(<RemoveHome />);
    await press(button(container, 'Remove my home')!);
    await wait();
    expect(rpc.mock.calls).toEqual([['clear_home']]);
    expect(invalidate.mock.calls).toEqual([[{ queryKey: ['home'] }]]);
    expect(alertText(container)).toEqual([]);
  });

  it('tells the caller once the home is gone', async () => {
    const onRemoved = jest.fn();
    const { container } = await show(<RemoveHome onRemoved={onRemoved} />);
    expect(onRemoved).not.toHaveBeenCalled();
    await press(button(container, 'Remove my home')!);
    await wait();
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });

  it('says so when the home could not be removed', async () => {
    rpcError.clear_home = new Error('nope');
    const onRemoved = jest.fn();
    const { container, invalidate } = await show(<RemoveHome onRemoved={onRemoved} />);
    await press(button(container, 'Remove my home')!);
    await wait();
    expect(alertText(container)).toEqual(['Could not remove it. Try again.']);
    expect(look(container.querySelector('[role="alert"]'))).toBe(await errorLine());
    expect(onRemoved).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe('NearList chips', () => {
  beforeEach(() => {
    mockConfigured = false;
  });

  it('offers the three starting points and the five distances in one labelled row', async () => {
    const { container } = await list();
    const chips = container.querySelector('[data-testid="near-chips"]')!;
    expect(chips.getAttribute('data-name')).toBe('distances');
    expect(chips.getAttribute('aria-label')).toBe('Distances from and distance');
    expect([...chips.querySelectorAll('button')].map((el) => [el.textContent, el.getAttribute('aria-label'), el.getAttribute('aria-pressed')])).toEqual([
      ['My location', 'From My location', 'true'],
      ['Home', 'From Home', 'false'],
      ['Map center', 'From Map center', 'false'],
      ['1 mile', 'Within 1 mile', 'false'],
      ['3 miles', 'Within 3 miles', 'false'],
      ['5 miles', 'Within 5 miles', 'true'],
      ['10 miles', 'Within 10 miles', 'false'],
      ['25 miles', 'Within 25 miles', 'false'],
    ]);
    expect(look(chips.children[3])).toBe(await probe(<View style={{ width: 1, alignSelf: 'stretch', backgroundColor: c.line }} />));
    expect(container.firstElementChild!.getAttribute('data-testid')).toBe('near-list');
    expect(look(container.firstElementChild)).toBe(await probe(<View style={{ gap: 8 }} />));
    expect(container.firstElementChild!.children).toHaveLength(1);
  });

  it('adds the searched place as a fourth starting point, named by its label', async () => {
    const { container } = await list({ place: { label: 'Edina' }, origin: { from: 'place', point: HERE }, miles: 25 });
    const chips = container.querySelector('[data-testid="near-chips"]')!;
    expect([...chips.querySelectorAll('button')].slice(0, 4).map((el) => [el.textContent, el.getAttribute('aria-label'), el.getAttribute('aria-pressed')])).toEqual([
      ['My location', 'From My location', 'false'],
      ['Home', 'From Home', 'false'],
      ['Map center', 'From Map center', 'false'],
      ['Edina', 'From Edina', 'true'],
    ]);
    expect(chip(container, '25 miles').getAttribute('aria-pressed')).toBe('true');
    expect(chip(container, '5 miles').getAttribute('aria-pressed')).toBe('false');
  });

  it('marks Home when it was picked but is not saved yet, though distances come from elsewhere', async () => {
    const { container } = await list({ chosen: 'home', home: null, homeLoading: true });
    expect(chip(container, 'Home').getAttribute('aria-pressed')).toBe('true');
    expect(chip(container, 'My location').getAttribute('aria-pressed')).toBe('false');
  });

  it('marks where distances really come from once the picked home is known', async () => {
    const { container } = await list({ chosen: 'home', home: HERE, origin: { from: 'center', point: HERE } });
    expect(chip(container, 'Home').getAttribute('aria-pressed')).toBe('false');
    expect(chip(container, 'Map center').getAttribute('aria-pressed')).toBe('true');
  });

  it('marks nothing while there is no starting point', async () => {
    const { container } = await list({ origin: null });
    expect([...container.querySelectorAll('[data-chip][aria-pressed="true"]')].map((el) => el.textContent)).toEqual(['5 miles']);
  });

  it('asks for the location again when My location is picked', async () => {
    const { container, given } = await list({ place: { label: 'Edina' } });
    await press(chip(container, 'My location'));
    expect(given.onAskLocation).toHaveBeenCalledTimes(1);
    expect((given.onChoose as jest.Mock).mock.calls).toEqual([['me']]);
  });

  it.each([['Home', 'home'], ['Map center', 'center'], ['Edina', 'place']])('picks %s without asking for the location', async (label, from) => {
    const { container, given } = await list({ place: { label: 'Edina' } });
    await press(chip(container, label));
    expect((given.onChoose as jest.Mock).mock.calls).toEqual([[from]]);
    expect(given.onAskLocation).not.toHaveBeenCalled();
  });

  it('picks a distance', async () => {
    const { container, given } = await list();
    await press(chip(container, '10 miles'));
    expect((given.onMiles as jest.Mock).mock.calls).toEqual([[10]]);
    expect(given.onChoose).not.toHaveBeenCalled();
  });

  it('keeps an empty status region under the chips', async () => {
    const { container } = await list();
    expect(said(container).getAttribute('role')).toBe('status');
    expect(said(container).children).toHaveLength(0);
    expect(said(container).textContent).toBe('');
  });
});

describe('NearList location note', () => {
  const CENTER = { from: 'center' as const, point: HERE };
  const FINDING = 'Finding your location…';
  const BLOCKED = 'Location is blocked for this site. Turn it on in your browser settings, then tap My location again.';
  const FROM_CENTER = 'Location is off, so distances are from the map center.';
  const notes = (container: Element) => [...container.firstElementChild!.children].slice(1);

  beforeEach(() => {
    mockConfigured = false;
  });

  it.each([
    ['no starting point yet', null, null, ASKING, null],
    ['no starting point and a refused location', null, 'me', REFUSED, null],
    ['the app still asking', CENTER, null, ASKING, FINDING],
    ['My location picked and still asking', CENTER, 'me', ASKING, FINDING],
    ['another point picked while asking', CENTER, 'home', ASKING, null],
    ['My location picked with location never asked', CENTER, 'me', OFF, null],
    ['My location picked and refused', CENTER, 'me', REFUSED, BLOCKED],
    ['My location picked and refused, measured from a place', { from: 'place' as const, point: HERE }, 'me', REFUSED, BLOCKED],
    ['a refused location measured from a searched place', { from: 'place' as const, point: HERE }, null, REFUSED, null],
    ['a refused location measured from the map center', CENTER, null, REFUSED, FROM_CENTER],
    ['another point picked and location refused', CENTER, 'home', REFUSED, null],
    ['the map center with location never asked', CENTER, null, OFF, null],
    ['the map center with location known', CENTER, null, ON, null],
  ] as const)('with %s', async (_name, origin, chosen, located, expected) => {
    const { container } = await list({ origin, chosen, located, home: HERE, signedIn: false });
    expect(notes(container).map((el) => el.textContent)).toEqual(expected ? [expected] : []);
  });

  it('is a dim status line', async () => {
    const { container } = await list({ origin: CENTER, located: ASKING });
    expect(notes(container)[0].getAttribute('role')).toBe('status');
    expect(look(notes(container)[0])).toBe(await probe(<Text style={s.dim} role="status" />));
  });

  it('points to the phone settings in the apps', async () => {
    const os = jest.replaceProperty(jest.requireActual('react-native-web/dist/exports/Platform').default, 'OS', 'ios');
    try {
      const { container } = await list({ origin: CENTER, chosen: 'me', located: REFUSED });
      expect(notes(container).map((el) => el.textContent)).toEqual(["Location is off for Lit & Found. Turn it on in your phone's Settings, then tap My location again."]);
    } finally {
      os.restore();
    }
  });
});

describe('NearList home', () => {
  const FAR = { lng: -93.123456789, lat: 44.987654321 };
  const MID = { lng: -92.000004, lat: 45.000006 };
  const blocks = (container: Element) => [...container.firstElementChild!.children].slice(1);

  beforeEach(() => {
    mockConfigured = false;
  });

  it('says the home could not load and offers another try', async () => {
    const { container, given } = await list({ chosen: 'home', homeFailed: true, homeLoading: true });
    expect(blocks(container)).toHaveLength(1);
    expect(look(blocks(container)[0])).toBe(await errorRow());
    expect(alertText(container)).toEqual(['Could not load your home.']);
    expect(look(container.querySelector('[role="alert"]'))).toBe(await errorLine());
    const again = button(container, 'Try again')!;
    expect(look(again)).toBe(await ghostButton());
    expect(look(again.firstElementChild)).toBe(await ghostText());
    expect(given.onRetryHome).not.toHaveBeenCalled();
    await press(again);
    expect(given.onRetryHome).toHaveBeenCalledTimes(1);
  });

  it('says the home could not load when distances already come from home', async () => {
    const { container } = await list({ origin: { from: 'home', point: HERE }, home: HERE, signedIn: false, homeFailed: true });
    expect(alertText(container)).toEqual(['Could not load your home.']);
  });

  it('says the home is loading', async () => {
    const { container } = await list({ chosen: 'home', homeLoading: true });
    expect(blocks(container).map((el) => el.textContent)).toEqual(['Loading your home…']);
    expect(blocks(container)[0].getAttribute('role')).toBe('status');
    expect(look(blocks(container)[0])).toBe(await probe(<Text style={s.dim} role="status" />));
  });

  it('shows nothing about home while another starting point is used', async () => {
    const { container } = await list({ homeFailed: true, homeLoading: true, home: null, center: HERE });
    expect(blocks(container)).toHaveLength(0);
    const loading = await list({ homeLoading: true, home: null });
    expect(blocks(loading.container)).toHaveLength(0);
    const saved = await list({ home: HERE, signedIn: true });
    expect(blocks(saved.container)).toHaveLength(0);
  });

  it('asks a signed-out visitor to sign in before saving a home', async () => {
    const { container } = await list({ chosen: 'home', signedIn: false, located: ON, center: HERE, returnTo: '/near?f=lit' });
    expect(blocks(container)).toHaveLength(1);
    const card = blocks(container)[0];
    expect(look(card)).toBe(await probe(<View style={s.card} />));
    expect(card.children).toHaveLength(2);
    expect(card.children[0].textContent).toBe('Sign in to save your home and find lights near it.');
    expect(look(card.children[0])).toBe(await probe(<Text style={s.text} />));
    const link = card.querySelector('a')!;
    expect(link.getAttribute('data-href')).toBe('/login?next=%2Fnear%3Ff%3Dlit');
    expect(link.textContent).toBe('Sign in');
    expect(link.getAttribute('data-style')).toBe(JSON.stringify([s.btn, s.btnGhost, s.btnGhostText]));
    expect(container.querySelectorAll('[role="button"]')).toHaveLength(0);
  });

  it('offers a signed-in person their location and the map center as home', async () => {
    const { container } = await list({ chosen: 'home', located: ON, center: MID });
    const card = blocks(container)[0];
    expect(blocks(container)).toHaveLength(1);
    expect(look(card)).toBe(await probe(<View style={s.card} />));
    expect([...card.children].map((el) => el.textContent)).toEqual([
      'Save your home to find lights near it. Only you can see it.',
      'Search your address first to move the map there, then use the map center.',
      'Use my locationUse the map center',
    ]);
    expect(look(card.children[0])).toBe(await probe(<Text style={s.text} />));
    expect(look(card.children[1])).toBe(await probe(<Text style={s.dim} />));
    expect(look(card.children[2])).toBe(await probe(<View style={s.row} />));
    for (const title of ['Use my location', 'Use the map center']) {
      expect(look(button(container, title))).toBe(await ghostButton());
      expect(look(button(container, title)!.firstElementChild)).toBe(await ghostText());
    }
    expect(alertText(container)).toEqual([]);
  });

  it('leaves out the choices it cannot offer', async () => {
    const none = await list({ chosen: 'home', located: REFUSED, center: null });
    expect(blocks(none.container)[0].children[2].children).toHaveLength(0);
    const centerOnly = await list({ chosen: 'home', located: ASKING, center: MID });
    expect(blocks(centerOnly.container)[0].children[2].textContent).toBe('Use the map center');
    const locationOnly = await list({ chosen: 'home', located: ON, center: null });
    expect(blocks(locationOnly.container)[0].children[2].textContent).toBe('Use my location');
  });

  it('hides the setup once a home is saved', async () => {
    const { container } = await list({ origin: { from: 'home', point: HERE }, home: HERE, signedIn: false });
    expect(blocks(container)).toHaveLength(0);
  });

  it('saves the location as home, rounded to about a metre, then says so and moves focus to the Home chip', async () => {
    const { container, invalidate } = await list({ chosen: 'home', located: { state: 'on', point: FAR }, center: MID });
    await press(button(container, 'Use my location')!);
    await wait();
    expect(rpc.mock.calls).toEqual([['set_home', { p_lng: -93.12346, p_lat: 44.98765 }]]);
    expect(invalidate.mock.calls).toEqual([[{ queryKey: ['home'] }]]);
    expect(said(container).textContent).toBe('Saved your home.');
    expect(look(said(container).firstElementChild)).toBe(await probe(<Text style={[s.dim, { marginTop: 8 }]} />));
    expect(document.activeElement).toBe(chip(container, 'Home'));
    expect(alertText(container)).toEqual([]);
  });

  it('saves the map center as home', async () => {
    const { container } = await list({ chosen: 'home', located: { state: 'on', point: FAR }, center: MID });
    await press(button(container, 'Use the map center')!);
    await wait();
    expect(rpc.mock.calls).toEqual([['set_home', { p_lng: -92, p_lat: 45.00001 }]]);
  });

  it('says so when the home could not be saved', async () => {
    rpcError.set_home = new Error('nope');
    const { container, invalidate } = await list({ chosen: 'home', located: ON });
    await press(button(container, 'Use my location')!);
    await wait();
    expect(alertText(container)).toEqual(['Could not save your home. Try again.']);
    expect(look(container.querySelector('[role="alert"]'))).toBe(await errorLine());
    expect(said(container).textContent).toBe('');
    expect(invalidate).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(chip(container, 'Home'));
  });

  it('lets a signed-in person remove the saved home, then says so and moves focus to the Home chip', async () => {
    const { container } = await list({ origin: { from: 'home', point: HERE }, home: HERE, signedIn: true });
    expect(blocks(container).map((el) => el.textContent)).toEqual(['Remove my home']);
    await press(button(container, 'Remove my home')!);
    await wait();
    expect(rpc.mock.calls).toEqual([['clear_home']]);
    expect(said(container).textContent).toBe('Removed your home.');
    expect(document.activeElement).toBe(chip(container, 'Home'));
  });

  it('offers no removal without a saved home, signed out, or away from home', async () => {
    const unsaved = await list({ chosen: 'home', home: null, signedIn: true });
    expect(button(unsaved.container, 'Remove my home')).toBeNull();
    const signedOut = await list({ origin: { from: 'home', point: HERE }, home: HERE, signedIn: false });
    expect(button(signedOut.container, 'Remove my home')).toBeNull();
    const away = await list({ origin: ORIGIN, home: HERE, signedIn: true });
    expect(button(away.container, 'Remove my home')).toBeNull();
  });
});

describe('NearList results', () => {
  const POINT = { lng: -93.265, lat: 44.978 };
  const results = (container: Element) => [...container.firstElementChild!.children].slice(1);
  const nearbyCalls = () => rpc.mock.calls.filter(([name]) => name === 'nearby_displays');
  const trendCalls = () => rpc.mock.calls.filter(([name]) => name === 'trending_near');
  const rowIds = (el: Element) => [...el.querySelectorAll('[data-testid*="-row-"]')].map((r) => r.getAttribute('data-testid'));

  it('shows no results and asks nothing when Supabase is not configured', async () => {
    mockConfigured = false;
    const { container } = await list();
    expect(results(container)).toHaveLength(0);
    const waiting = await list({ origin: null });
    expect(results(waiting.container)).toHaveLength(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('waits quietly for a starting point, asking nothing', async () => {
    const { container, client } = await list({ origin: null });
    expect(results(container).map((el) => el.textContent)).toEqual(['Finding displays near you…']);
    expect(results(container)[0].getAttribute('role')).toBeNull();
    expect(look(results(container)[0])).toBe(await probe(<Text style={s.dim} />));
    expect(rpc).not.toHaveBeenCalled();
    expect(client.getQueryCache().getAll().map((q) => [q.state.status, q.state.fetchStatus])).toEqual([['pending', 'idle'], ['pending', 'idle']]);
  });

  it('asks for the lit displays and for all displays near the rounded point, with the filters', async () => {
    const filters: Filters = { season: 'halloween', flags: ['photos', 'top'], tags: ['free'] };
    lit = rows('l', 1);
    const { client } = await list({ filters, miles: 3 });
    const shared = { p_season: 'halloween', p_tags: ['free'], p_photos: true, p_new: false, p_owner: false, p_lng: -93.265, p_lat: 44.978, p_miles: 3 };
    expect(nearbyCalls()).toEqual([
      ['nearby_displays', { ...shared, p_top: true, p_lit_only: true, p_limit: 10 }],
      ['nearby_displays', { ...shared, p_top: true, p_lit_only: false, p_limit: 30 }],
    ]);
    expect(trendCalls()).toEqual([['trending_near', { ...shared, p_lit_only: false, p_limit: 5 }]]);
    expect(keys(client)).toEqual([
      ['near', POINT, 3, filters, true],
      ['near', POINT, 3, filters, false],
      ['trending', POINT, 3, filters],
    ]);
    const every = (key: unknown[]) => (client.getQueryCache().find({ queryKey: key })!.observers[0].options as { refetchInterval: number }).refetchInterval;
    expect(every(['near', POINT, 3, filters, true])).toBe(60_000);
    expect(every(['near', POINT, 3, filters, false])).toBe(60_000);
    expect(every(['trending', POINT, 3, filters])).toBe(300_000);
  });

  it('asks only for lit displays in both lists when the Lit tonight filter is on', async () => {
    await list({ filters: { season: 'christmas', flags: ['lit'], tags: [] } });
    expect(nearbyCalls().map(([, args]) => [args.p_limit, args.p_lit_only])).toEqual([[10, true], [30, true]]);
  });

  it('says it is looking while either list loads', async () => {
    lit = forever();
    all = rows('a', 2);
    const { container } = await list();
    expect(results(container).map((el) => el.textContent)).toEqual(['Finding displays near you…']);
    expect(results(container)[0].getAttribute('role')).toBe('status');
    expect(look(results(container)[0])).toBe(await probe(<Text style={s.dim} role="status" />));
    lit = rows('l', 2);
    all = forever();
    const other = await list();
    expect(results(other.container).map((el) => el.textContent)).toEqual(['Finding displays near you…']);
  });

  it.each([['lit', 'all'], ['all', 'lit']])('says the displays could not load when the %s list fails, and tries both again', async (broken) => {
    if (broken === 'lit') lit = new Error('down');
    else all = new Error('down');
    if (broken === 'lit') all = forever();
    const { container } = await list();
    expect(results(container)).toHaveLength(1);
    expect(look(results(container)[0])).toBe(await errorRow());
    expect(alertText(container)).toEqual(['Could not load displays near you.']);
    expect(look(container.querySelector('[role="alert"]'))).toBe(await errorLine());
    const again = button(container, 'Try again')!;
    expect(look(again)).toBe(await ghostButton());
    expect(look(again.firstElementChild)).toBe(await ghostText());
    lit = rows('l', 1);
    all = rows('a', 1);
    const before = nearbyCalls().length;
    await press(again);
    await wait();
    expect(nearbyCalls().slice(before).map(([, args]) => args.p_limit).sort()).toEqual(broken === 'lit' ? [10] : [10, 30]);
  });

  it('tries both lists again after both failed', async () => {
    lit = new Error('down');
    all = new Error('down');
    const { container } = await list();
    lit = rows('l', 1);
    all = rows('a', 1);
    await press(button(container, 'Try again')!);
    await wait();
    expect(nearbyCalls().map(([, args]) => args.p_limit)).toEqual([10, 30, 10, 30]);
    expect(alertText(container)).toEqual([]);
    expect(headings(container)).toEqual(['Lit tonight near you', 'More displays near you']);
  });

  it('says nothing is within the distance yet and offers the next wider one', async () => {
    const { container, given } = await list();
    expect(results(container)).toHaveLength(1);
    const card = results(container)[0];
    expect(look(card)).toBe(await probe(<View style={s.card} />));
    expect([...card.children].map((el) => el.textContent)).toEqual(['No displays within 5 miles yet.', 'Look within 10 miles']);
    expect(look(card.children[0])).toBe(await probe(<Text style={s.text} />));
    const wider = button(container, 'Look within 10 miles')!;
    expect(look(wider)).toBe(await ghostButton());
    expect(look(wider.firstElementChild)).toBe(await ghostText());
    await press(wider);
    expect((given.onMiles as jest.Mock).mock.calls).toEqual([[10]]);
    expect(document.activeElement).toBe(chip(container, '10 miles'));
    expect(said(container).children).toHaveLength(0);
    expect(given.onClearFilters).not.toHaveBeenCalled();
  });

  it('names one mile in the singular and offers nothing wider than 25 miles', async () => {
    const one = await list({ miles: 1 });
    expect(results(one.container)[0].children[0].textContent).toBe('No displays within 1 mile yet.');
    expect(button(one.container, 'Look within 3 miles')).not.toBeNull();
    const widest = await list({ miles: 25 });
    expect([...results(widest.container)[0].children].map((el) => el.textContent)).toEqual(['No displays within 25 miles yet.']);
  });

  it.each<[string, Filters]>([
    ['a flag', { season: 'christmas', flags: ['photos'], tags: [] }],
    ['a tag', { season: 'christmas', flags: [], tags: ['free'] }],
    ['another season', { season: 'easter', flags: [], tags: [] }],
  ])('says nothing matches the filters with %s on, and clears them', async (_name, filters) => {
    const { container, given } = await list({ filters, miles: 3 });
    expect([...results(container)[0].children].map((el) => el.textContent)).toEqual(['No displays match your filters within 3 miles.', 'Clear filters', 'Look within 5 miles']);
    const clear = button(container, 'Clear filters')!;
    expect(look(clear)).toBe(await ghostButton());
    expect(look(clear.firstElementChild)).toBe(await ghostText());
    await press(clear);
    expect(given.onClearFilters).toHaveBeenCalledTimes(1);
    expect(given.onMiles).not.toHaveBeenCalled();
    expect(said(container).textContent).toBe('Filters cleared.');
    expect(document.activeElement).toBe(chip(container, '3 miles'));
  });

  it.each([['a starting point', 'Home'], ['a distance', '10 miles']])('clears the spoken message when %s is picked', async (_name, label) => {
    const { container } = await list({ filters: { season: 'easter', flags: [], tags: [] } });
    await press(button(container, 'Clear filters')!);
    expect(said(container).textContent).toBe('Filters cleared.');
    await press(chip(container, label));
    expect(said(container).children).toHaveLength(0);
  });

  it('lists lit displays, then the trending ones, the best streets and the rest', async () => {
    lit = rows('l', 2);
    all = [...rows('l', 2), ...rows('a', 3)];
    trend = rows('t', 2);
    const { container, given } = await list({ hoveredId: 'a2' });
    const [first, trending, streets, rest] = results(container);
    expect(results(container)).toHaveLength(4);
    expect(headings(container)).toEqual(['Lit tonight near you', 'Trending tonight near you', 'More displays near you']);
    expect(rowIds(first)).toEqual(['near-row-slug-l1', 'near-row-slug-l2']);
    expect(trending.getAttribute('data-testid')).toBe('trending');
    expect(rowIds(trending)).toEqual(['trend-row-slug-t1', 'trend-row-slug-t2']);
    expect(streets.getAttribute('data-testid')).toBe('best-streets');
    expect(rowIds(rest)).toEqual(['near-row-slug-a1', 'near-row-slug-a2', 'near-row-slug-a3']);
    expect(look(first)).toBe(await probe(<View style={{ gap: 2 }} />));
    const heading = first.firstElementChild!;
    expect(heading.getAttribute('aria-level')).toBe('3');
    expect(look(heading)).toBe(await probe(<Text role="heading" aria-level={3} style={[s.h2, { marginTop: 8 }]} />));
    expect([...container.querySelectorAll('[data-hovered="true"]')].map((el) => el.getAttribute('data-testid'))).toEqual(['near-row-slug-a2']);
    expect(mockRows['near-row-slug-a1'].row).toEqual(row('a1'));
    expect(mockRows['near-row-slug-a1'].onHover).toBe(given.onHover);
    expect(mockRows['near-row-slug-a1'].onOpen).toBe(given.onOpen);
    expect(mockRows['trend-row-slug-t1'].onOpen).toBe(given.onOpen);
    expect(mockStreets).toEqual({ point: HERE, miles: 5, season: 'christmas', near: 'near you', onOpen: given.onOpenStreet });
  });

  it('shows only the lit list when every display is lit', async () => {
    lit = rows('l', 2);
    all = rows('l', 2);
    const { container } = await list();
    expect(headings(container)).toEqual(['Lit tonight near you']);
    expect(results(container)).toHaveLength(2);
  });

  it('shows one lit and one other display as two lists', async () => {
    lit = rows('l', 1);
    all = rows('a', 1);
    const { container } = await list();
    expect(headings(container)).toEqual(['Lit tonight near you', 'More displays near you']);
  });

  it('says nobody has seen lights on when none are lit, and offers the next wider distance', async () => {
    all = rows('a', 25);
    const { container, given } = await list({ miles: 10, origin: { from: 'center', point: HERE } });
    const [none, streets, rest] = results(container);
    expect(results(container)).toHaveLength(3);
    expect(look(none)).toBe(await probe(<View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]} />));
    expect([...none.children].map((el) => el.textContent)).toEqual(['Nobody has seen lights on within 10 miles tonight yet.', 'Look within 25 miles']);
    expect(look(none.children[0])).toBe(await probe(<Text style={[s.dim, { flexShrink: 1 }]} />));
    expect(look(none.children[1])).toBe(await ghostButton());
    expect(look(none.children[1].firstElementChild)).toBe(await ghostText());
    expect(streets.getAttribute('data-testid')).toBe('best-streets');
    expect(headings(container)).toEqual(['Displays near the map center']);
    expect(rowIds(rest)).toEqual(rows('a', 20).map((r) => `near-row-slug-${r.id}`));
    await press(button(container, 'Look within 25 miles')!);
    expect((given.onMiles as jest.Mock).mock.calls).toEqual([[25]]);
    expect(document.activeElement).toBe(chip(container, '25 miles'));
    expect(said(container).children).toHaveLength(0);
  });

  it('offers nothing wider than 25 miles when none are lit', async () => {
    all = rows('a', 1);
    const { container } = await list({ miles: 25 });
    expect([...results(container)[0].children].map((el) => el.textContent)).toEqual(['Nobody has seen lights on within 25 miles tonight yet.']);
  });

  it.each([
    ['home', null, 'near your home'],
    ['place', { label: 'Edina' }, 'near Edina'],
    ['place', null, 'near you'],
  ] as const)('names the starting point %s in the titles', async (from, place, near) => {
    lit = rows('l', 1);
    all = rows('a', 1);
    trend = rows('t', 1);
    const { container } = await list({ origin: { from, point: HERE }, place, home: HERE, signedIn: false });
    expect(headings(container)).toEqual([`Lit tonight ${near}`, `Trending tonight ${near}`, `More displays ${near}`]);
    expect(mockStreets!.near).toBe(near);
  });

  it('hides the trending list while it loads and when nothing is trending', async () => {
    lit = rows('l', 1);
    const { container } = await list();
    expect(container.querySelector('[data-testid="trending"]')).toBeNull();
    expect(results(container)).toHaveLength(2);
    trend = forever();
    const loading = await list();
    expect(loading.container.querySelector('[data-testid="trending"]')).toBeNull();
    expect(results(loading.container)).toHaveLength(2);
  });

  it('says trending could not load and tries again', async () => {
    lit = rows('l', 1);
    trend = new Error('down');
    const { container } = await list();
    const failed = results(container)[1];
    expect(look(failed)).toBe(await errorRow());
    expect(alertText(container)).toEqual(['Could not load what is trending.']);
    expect(look(container.querySelector('[role="alert"]'))).toBe(await errorLine());
    const again = button(container, 'Try again')!;
    expect(look(again)).toBe(await ghostButton());
    expect(look(again.firstElementChild)).toBe(await ghostText());
    trend = rows('t', 1);
    await press(again);
    await wait();
    expect(trendCalls()).toHaveLength(2);
    expect(alertText(container)).toEqual([]);
    expect(rowIds(container.querySelector('[data-testid="trending"]')!)).toEqual(['trend-row-slug-t1']);
  });

  it('does not ask what is trending when Supabase stops being configured', async () => {
    lit = rows('l', 1);
    mockOffAfterRows = true;
    await list();
    expect(nearbyCalls()).toHaveLength(2);
    expect(trendCalls()).toHaveLength(0);
  });
});
