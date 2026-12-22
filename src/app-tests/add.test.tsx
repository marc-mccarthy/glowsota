import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { act, type ReactElement } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';

import Add from '@/app/add';
import { Button } from '@/components/Button';
import type { MapProps } from '@/components/Map.types';
import { type AddForm, postDisplay } from '@/lib/addDisplay';
import type { LngLat } from '@/lib/geocoder';
import type { Times } from '@/lib/nightly';
import type { Suggestion } from '@/lib/search';
import { supabase, useSession } from '@/lib/supabase';
import { useTabTitle } from '@/lib/tabTitle';
import { c, s } from '@/lib/theme';
import { uploadPhoto } from '@/lib/upload';
import { cleanup, press, render, settle, type } from '@/testing/web';

type SearchProps = { near: LngLat | null; onChoose: (p: Suggestion) => Promise<void>; listHeight: number; label: string; placeholder: string };
type TimesProps = { value: Times; onChange: (next: Times) => void };
type MapSeen = Omit<MapProps, 'onPick'> & { onPick: (lng: number, lat: number) => Promise<void> };
const mockSeen: { Map?: MapSeen; SearchBox?: SearchProps; LightsTimes?: TimesProps } = {};

// The stand-in passes every press on, disabled or not, so a test can reach the screen's own checks.
jest.mock('@/components/Button', () => {
  const { createElement } = jest.requireActual('react');
  return {
    Button: ({ onPress, ...props }: { onPress?: () => void; title: string }) =>
      createElement('button', { 'data-button': props.title, 'data-props': JSON.stringify(props), onClick: onPress }, props.title),
  };
});
jest.mock('@/components/Chip', () => {
  const { createElement } = jest.requireActual('react');
  return {
    Chip: ({ onPress, ...props }: { onPress: () => void; label: string }) =>
      createElement('button', { 'data-chip': props.label, 'data-props': JSON.stringify(props), onClick: onPress }, props.label),
  };
});
jest.mock('@/components/LightsTimes', () => {
  const { createElement } = jest.requireActual('react');
  return {
    LightsTimes: (props: TimesProps) => {
      mockSeen.LightsTimes = props;
      return createElement('div', { 'data-times': '' });
    },
  };
});
jest.mock('@/components/Map', () => {
  const { createElement } = jest.requireActual('react');
  return {
    __esModule: true,
    default: (props: MapSeen) => {
      mockSeen.Map = props;
      return createElement('div', { 'data-map': '' });
    },
  };
});
jest.mock('@/components/SearchBox', () => {
  const { createElement } = jest.requireActual('react');
  return {
    SearchBox: (props: SearchProps) => {
      mockSeen.SearchBox = props;
      return createElement('div', { 'data-search': '' });
    },
  };
});
jest.mock('expo-router', () => {
  const { createElement } = jest.requireActual('react');
  const sheet = jest.requireActual('react-native-web/dist/exports/StyleSheet').default;
  return {
    router: { push: jest.fn(), replace: jest.fn() },
    Link: ({ href, style, children }: { href: string; style: unknown; children: unknown }) =>
      createElement('a', { href, 'data-style': JSON.stringify(sheet.flatten(style)) }, children),
  };
});
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
}));
jest.mock('expo-location', () => ({
  Accuracy: { High: 'the high accuracy' },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: jest.fn() },
  useSession: jest.fn(),
  hasEmail: (session: { user: { is_anonymous?: boolean } } | null | undefined) => !!session && !session.user.is_anonymous,
}));
jest.mock('@/lib/addDisplay', () => ({ ...jest.requireActual('@/lib/addDisplay'), postDisplay: jest.fn() }));
jest.mock('@/lib/upload', () => ({ uploadPhoto: jest.fn() }));
jest.mock('@/lib/tabTitle', () => ({ useTabTitle: jest.fn() }));

const rpc = supabase.rpc as jest.Mock;
const session = useSession as jest.Mock;
const post = postDisplay as jest.Mock;
const upload = uploadPhoto as jest.Mock;
const library = ImagePicker.launchImageLibraryAsync as jest.Mock;
const camera = ImagePicker.launchCameraAsync as jest.Mock;
const cameraPermission = ImagePicker.requestCameraPermissionsAsync as jest.Mock;
const locationPermission = Location.requestForegroundPermissionsAsync as jest.Mock;
const position = Location.getCurrentPositionAsync as jest.Mock;
const push = router.push as jest.Mock;
const replace = router.replace as jest.Mock;
const alertBox = jest.fn();

const EMAIL = { user: { id: 'me', is_anonymous: false } };
const START: AddForm = { spot: null, title: '', description: '', address: '', city: '', zip: '', source: 'pin', tags: ['drive_by', 'free'], hours: '', times: { on: null, off: null }, typed: false };
const SPOT = { lng: -93.1, lat: 44.9 };
const HOUSE = { full_address: '12 Elm St', city: 'Edina', zip: '55401', lng: -93.1001, lat: 44.9001, meters: 12 };
const LOOKUP_FAILED = 'The address could not be looked up. Type it in below.';
const photo = (name: string) => ({ uri: `file:///${name}.jpg`, width: 10, height: 10 }) as ImagePicker.ImagePickerAsset;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const button = (root: Element, title: string) => root.querySelector(`[data-button="${title}"]`)!;
const buttons = (root: Element, title: string) => root.querySelectorAll(`[data-button="${title}"]`);
const chip = (root: Element, label: string) => root.querySelector(`[data-chip="${label}"]`)!;
const field = (root: Element, label: string) => root.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
const props = (el: Element) => JSON.parse(el.getAttribute('data-props')!);
const leaf = (root: Element, words: string) => [...root.querySelectorAll('div')].find((el) => el.children.length === 0 && el.textContent === words);
const alerts = (root: Element) => [...root.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
const status = (root: Element) => root.querySelector('[role="status"]')!;
const shell = (el: Element) => (el.cloneNode(false) as Element).outerHTML;
const comesBefore = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

async function probe(ui: ReactElement) {
  return (await render(ui)).container.firstElementChild!;
}

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const view = await render(<QueryClientProvider client={client}><Add /></QueryClientProvider>);
  return { ...view, invalidate };
}

async function open(kind: 'My house' | 'A place I saw' = 'My house') {
  const view = await mount();
  await press(button(view.container, kind));
  return view;
}

// Not awaited inside: a test may hold the lookup open to see the screen in between.
async function pick(lng: number, lat: number) {
  await act(async () => void mockSeen.Map!.onPick(lng, lat));
  await settle();
}
async function choose(p: Suggestion) {
  await act(async () => void mockSeen.SearchBox!.onChoose(p));
  await settle();
}

/** A form that can be posted: a pin with no address near it, and a typed name, address and city. */
async function fill(root: Element) {
  await pick(SPOT.lng, SPOT.lat);
  await type(field(root, 'Name'), 'Elm Lights');
  await type(field(root, 'Street address'), '9 Oak Ave');
  await type(field(root, 'City'), 'Edina');
}
const FILLED: AddForm = { ...START, spot: SPOT, title: 'Elm Lights', address: '9 Oak Ave', city: 'Edina', typed: true };

beforeEach(() => {
  jest.clearAllMocks();
  mockSeen.Map = undefined;
  mockSeen.SearchBox = undefined;
  mockSeen.LightsTimes = undefined;
  session.mockReturnValue(EMAIL);
  rpc.mockResolvedValue({ data: null, error: null });
  post.mockResolvedValue({ id: 'new-id', slug: 'elm-lights', status: 'pending' });
  upload.mockResolvedValue(undefined);
  window.alert = alertBox;
});

afterEach(cleanup);

describe('before the form', () => {
  it('names the browser tab "Add a display"', async () => {
    await open();
    expect(useTabTitle).toHaveBeenCalledWith('Add a display');
  });

  it('shows only a spinner named "Loading" while the session is not known yet', async () => {
    session.mockReturnValue(undefined);
    const { container } = await mount();
    const expected = await probe(<View style={[s.screen, s.pad]}><ActivityIndicator color={c.glow} accessibilityLabel="Loading" /></View>);
    expect(container.innerHTML).toBe(expected.outerHTML);
    expect(container.querySelector('[aria-label="Loading"]')).not.toBeNull();
  });

  it.each([
    ['a signed-out visitor', null],
    ['a guest account without an email', { user: { id: 'guest', is_anonymous: true } }],
  ])('asks %s to sign in, and returns to this form after', async (_who, who) => {
    session.mockReturnValue(who);
    const { container } = await mount();
    const expected = await probe(
      <View style={[s.screen, s.pad]}>
        <Text style={s.text}>Sign in to add a display.</Text>
        <Button title="Sign in" />
      </View>,
    );
    expect(container.innerHTML).toBe(expected.outerHTML);
    expect(push).not.toHaveBeenCalled();
    await press(button(container, 'Sign in'));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/login?next=%2Fadd');
  });

  it('first asks what is being added, with the house as the main choice', async () => {
    const { container } = await mount();
    const expected = await probe(
      <View style={[s.screen, s.pad]}>
        <Text style={s.h2}>What are you adding?</Text>
        <Button title="My house" />
        <Button title="A place I saw" ghost />
        <Text style={s.dim}>Share only what anyone can see from the street.</Text>
      </View>,
    );
    expect(container.innerHTML).toBe(expected.outerHTML);
  });

  it.each([
    ['My house', 'Adding: My house'],
    ['A place I saw', 'Adding: A place I saw'],
  ] as const)('opens the form for "%s" and can go back to the question', async (kind, line) => {
    const { container } = await open(kind);
    const said = leaf(container, line)!;
    expect(said.outerHTML).toBe((await probe(<Text style={s.dim}>{line}</Text>)).outerHTML);
    const change = chip(container, 'Change');
    expect(props(change)).toEqual({ label: 'Change', a11y: 'Change what you are adding' });
    expect(shell(change.parentElement!)).toBe(shell(await probe(<View style={s.row} />)));
    expect(change.parentElement!.firstElementChild).toBe(said);
    await press(change);
    expect(leaf(container, 'What are you adding?')).toBeDefined();
    expect(leaf(container, line)).toBeUndefined();
  });
});

describe('the form as it opens', () => {
  it('scrolls as a screen with the padded column inside', async () => {
    const { container } = await open();
    const expected = await probe(<ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled" />);
    expect(shell(container.firstElementChild!)).toBe(shell(expected));
    expect(shell(container.firstElementChild!.firstElementChild!)).toBe(shell(expected.firstElementChild!));
  });

  it('shows the three steps and the guidance lines in their text styles', async () => {
    const { container } = await open('A place I saw');
    for (const heading of ['1. Where is it?', '2. What is it?', '3. Photos']) {
      expect(leaf(container, heading)!.outerHTML).toBe((await probe(<Text style={s.h2}>{heading}</Text>)).outerHTML);
    }
    for (const line of [
      'Then tap the map or drag the pin onto the house.',
      'Lights only, please: no people, license plates or house interiors.',
      'Your first posts are reviewed before they show on the map.',
    ]) {
      expect(leaf(container, line)!.outerHTML).toBe((await probe(<Text style={s.dim}>{line}</Text>)).outerHTML);
    }
  });

  it('tells only a homeowner how to claim the nightly switch', async () => {
    const claim = 'Once it is on the map, claim it from its page with a code photo to get the nightly on and off switch.';
    const mine = await open('My house');
    expect(leaf(mine.container, claim)!.outerHTML).toBe((await probe(<Text style={s.dim}>{claim}</Text>)).outerHTML);
    expect(mine.container.lastElementChild!.firstElementChild!.lastElementChild).toBe(leaf(mine.container, claim));
    cleanup();
    const seen = await open('A place I saw');
    expect(leaf(seen.container, claim)).toBeUndefined();
    expect(seen.container.lastElementChild!.firstElementChild!.lastElementChild!.textContent).toBe('Your first posts are reviewed before they show on the map.');
  });

  it('searches near the middle of the metro until the map moves or a pin is placed', async () => {
    const { container } = await open();
    expect(mockSeen.SearchBox).toEqual({ near: { lng: -93.2, lat: 44.97 }, onChoose: expect.any(Function), listHeight: 240, label: 'Search the address', placeholder: 'Find the address' });
    await act(async () => mockSeen.Map!.onMoveEnd!({ lng: -93.4, lat: 45.1, zoom: 12 }, { minLng: 0, minLat: 0, maxLng: 1, maxLat: 1 }));
    expect(mockSeen.SearchBox!.near).toStrictEqual({ lng: -93.4, lat: 45.1 });
    await pick(SPOT.lng, SPOT.lat);
    expect(mockSeen.SearchBox!.near).toStrictEqual(SPOT);
    expect(container.querySelectorAll('[data-search]')).toHaveLength(1);
  });

  it('draws a pick map at zoom 10 in a rounded 320-pixel frame, with no pin and no place to fly to', async () => {
    const { container } = await open();
    expect(mockSeen.Map).toEqual({ onPick: expect.any(Function), onMoveEnd: expect.any(Function), picked: null, focus: null, zoom: 10 });
    const frame = container.querySelector('[data-map]')!.parentElement!;
    expect(shell(frame)).toBe(shell(await probe(<View style={{ height: 320, borderRadius: 12, overflow: 'hidden' }} />)));
  });

  it('offers "Use my location" above the map for a homeowner and below it for a place seen', async () => {
    const mine = await open('My house');
    expect(buttons(mine.container, 'Use my location')).toHaveLength(1);
    expect(props(button(mine.container, 'Use my location'))).toEqual({ title: 'Use my location', ghost: true });
    expect(comesBefore(button(mine.container, 'Use my location'), mine.container.querySelector('[data-map]')!)).toBe(true);
    cleanup();
    const seen = await open('A place I saw');
    expect(buttons(seen.container, 'Use my location')).toHaveLength(1);
    expect(props(button(seen.container, 'Use my location'))).toEqual({ title: 'Use my location', ghost: true });
    expect(comesBefore(seen.container.querySelector('[data-map]')!, button(seen.container, 'Use my location'))).toBe(true);
  });

  it('names each text field above its box and on the box itself, with its hint and length limit', async () => {
    const { container } = await open();
    const fields: [string, TextInputProps][] = [
      ['Name', { placeholder: 'Name, for example: The Johnson Family Light Show', maxLength: 80 }],
      ['Street address', { placeholder: 'For example: 123 Main St', maxLength: 200 }],
      ['City', { placeholder: 'For example: Minneapolis' }],
      ['ZIP', { placeholder: '55401', keyboardType: 'number-pad', maxLength: 5 }],
      ['Description', { multiline: true, placeholder: 'Tell visitors about your lights: radio station, best side of the street', maxLength: 2000 }],
      ['Hours', { placeholder: 'Hours, for example: 5 to 10 pm nightly', maxLength: 100 }],
    ];
    for (const [label, hint] of fields) {
      const box = field(container, label);
      const expected = await probe(
        <View style={[{ gap: 4 }, label === 'City' && { flex: 2, minWidth: 160 }, label === 'ZIP' && { flex: 1, minWidth: 100 }]}>
          <Text aria-hidden style={[s.text, { fontWeight: '600' }]}>{label}</Text>
          <TextInput {...hint} accessibilityLabel={label} placeholderTextColor={c.dim} style={[s.input, label === 'Description' && { minHeight: 90 }]} value="" onChangeText={() => {}} />
        </View>,
      );
      expect(box.parentElement!.outerHTML).toBe(expected.outerHTML);
      expect(box.value).toBe('');
    }
    expect(field(container, 'Description').tagName).toBe('TEXTAREA');
    const row = field(container, 'City').parentElement!.parentElement!;
    expect(row).toBe(field(container, 'ZIP').parentElement!.parentElement);
    expect(shell(row)).toBe(shell(await probe(<View style={[s.row, { alignItems: 'flex-end' }]} />)));
  });

  it('words the description hint for a place someone else owns', async () => {
    const { container } = await open('A place I saw');
    expect(field(container, 'Description').getAttribute('placeholder')).toBe('What should people know? Radio station, best side of the street');
  });

  it('offers every tag but the city contest, with drive-by and free already on', async () => {
    const { container } = await open();
    const chips = [...container.querySelectorAll('[data-chip]')].filter((el) => el.getAttribute('data-chip') !== 'Change');
    expect(chips.map(props)).toEqual([
      { label: 'Drive-by', on: true },
      { label: 'Walk-through', on: false },
      { label: 'Synced to music', on: false },
      { label: 'Photo spot', on: false },
      { label: 'Free', on: true },
      { label: 'Ticketed', on: false },
      { label: 'Accessible', on: false },
    ]);
    expect(shell(chips[0].parentElement!)).toBe(shell(await probe(<View style={s.row} />)));
    expect(chips.every((el) => el.parentElement === chips[0].parentElement)).toBe(true);
  });

  it('starts with no photos: two ways to add them and nothing to remove', async () => {
    const { container } = await open();
    const row = leaf(container, '3. Photos')!.nextElementSibling!;
    expect(shell(row)).toBe(shell(await probe(<View style={s.row} />)));
    expect([...row.children].map(props)).toEqual([{ title: 'Take a photo', ghost: true }, { title: 'Choose up to 6 photos', ghost: true }]);
    expect(row.nextElementSibling!.textContent).toBe('Lights only, please: no people, license plates or house interiors.');
    expect(leaf(container, 'Tap a photo to remove it.')).toBeUndefined();
    expect(container.querySelector('[aria-label^="Remove photo"]')).toBeNull();
  });

  it('shows no warning, no missing-part line and an empty status, with Post switched off', async () => {
    const { container } = await open();
    expect(alerts(container)).toEqual([]);
    expect(container.querySelector('a')).toBeNull();
    const lights = leaf(container, 'Lights only, please: no people, license plates or house interiors.')!;
    const wrap = lights.nextElementSibling!;
    expect(shell(wrap)).toBe(shell(await probe(<View />)));
    expect(wrap.firstElementChild).toBe(status(container));
    expect(shell(status(container))).toBe(shell(await probe(<View role="status" />)));
    expect(status(container).innerHTML).toBe('');
    expect(wrap.lastElementChild).toBe(button(container, 'Post display'));
    expect(props(button(container, 'Post display'))).toEqual({ title: 'Post display', busy: false, disabled: true });
  });

  it('does not post while something is still missing, even if the press gets through', async () => {
    const { container } = await open();
    await press(button(container, 'Post display'));
    expect(post).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('what is still missing', () => {
  it('says nothing until a pin or a name is there, then names the first missing part', async () => {
    const { container } = await open();
    const pin = 'Place the pin on the house.';
    expect(leaf(container, pin)).toBeUndefined();
    await type(field(container, 'Name'), 'El');
    expect(leaf(container, pin)!.outerHTML).toBe((await probe(<Text style={s.dim}>{pin}</Text>)).outerHTML);
    expect(leaf(container, pin)!.nextElementSibling).toBe(status(container).parentElement);
    await type(field(container, 'Name'), '');
    expect(leaf(container, pin)).toBeUndefined();
    await pick(SPOT.lng, SPOT.lat);
    expect(leaf(container, 'Give it a name of at least 3 letters.')).toBeDefined();
    expect(props(button(container, 'Post display')).disabled).toBe(true);
  });

  it('shows no missing-part line and switches Post on once the form is complete', async () => {
    const { container } = await open();
    await fill(container);
    const lights = leaf(container, 'Lights only, please: no people, license plates or house interiors.')!;
    expect(lights.nextElementSibling).toBe(status(container).parentElement);
    expect(props(button(container, 'Post display'))).toEqual({ title: 'Post display', busy: false, disabled: false });
  });
});

describe('placing the pin', () => {
  it('shows the tapped spot at once and asks for the nearest address there', async () => {
    const answer = deferred<{ data: unknown; error: null }>();
    rpc.mockReturnValue(answer.promise);
    await open();
    await pick(SPOT.lng, SPOT.lat);
    expect(mockSeen.Map!.picked).toStrictEqual(SPOT);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('nearest_address', { p_lng: -93.1, p_lat: 44.9 });
    await act(async () => answer.resolve({ data: null, error: null }));
  });

  it('fills the address from a house within reach but leaves a tapped pin where it was put', async () => {
    rpc.mockResolvedValue({ data: [HOUSE, { ...HOUSE, full_address: 'second' }], error: null });
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    expect(field(container, 'Street address').value).toBe('12 Elm St');
    expect(field(container, 'City').value).toBe('Edina');
    expect(field(container, 'ZIP').value).toBe('55401');
    expect(mockSeen.Map!.picked).toStrictEqual(SPOT);
    await type(field(container, 'Name'), 'Elm Lights');
    await press(button(container, 'Post display'));
    expect(post).toHaveBeenCalledWith(supabase, { ...START, spot: SPOT, title: 'Elm Lights', address: '12 Elm St', city: 'Edina', zip: '55401', source: 'metrogis', addressAt: { lng: -93.1001, lat: 44.9001 } }, true);
  });

  it('keeps the pin and shows no warning when no address is known anywhere near', async () => {
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    expect(alerts(container)).toEqual([]);
    expect(mockSeen.Map!.picked).toStrictEqual(SPOT);
    expect(field(container, 'Street address').value).toBe('');
  });

  it('asks for the address to be typed when the lookup fails, and marks the address as coming from the pin', async () => {
    rpc.mockResolvedValueOnce({ data: [HOUSE], error: null });
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    rpc.mockResolvedValueOnce({ data: [HOUSE], error: { message: 'down' } });
    await pick(-93.3, 44.8);
    expect(alerts(container)).toEqual([LOOKUP_FAILED]);
    const warning = container.querySelector('[role="alert"]')!;
    expect(warning.outerHTML).toBe((await probe(<Text style={s.error} role="alert">{LOOKUP_FAILED}</Text>)).outerHTML);
    await type(field(container, 'Name'), 'Elm Lights');
    await press(button(container, 'Post display'));
    expect(post).toHaveBeenCalledWith(supabase, expect.objectContaining({ spot: { lng: -93.3, lat: 44.8 }, address: '12 Elm St', source: 'pin' }), true);
  });

  it('clears the warning once a later lookup works', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    expect(alerts(container)).toEqual([LOOKUP_FAILED]);
    await pick(SPOT.lng, SPOT.lat);
    expect(alerts(container)).toEqual([]);
  });

  it('ignores the answer for an earlier spot once the pin has moved on', async () => {
    const first = deferred<{ data: unknown; error: null }>();
    rpc.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ data: null, error: null });
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    await pick(-93.3, 44.8);
    await act(async () => first.resolve({ data: [HOUSE], error: null }));
    expect(field(container, 'Street address').value).toBe('');
    expect(mockSeen.Map!.picked).toStrictEqual({ lng: -93.3, lat: 44.8 });
  });

  it('ignores a failed lookup for an earlier spot once the pin has moved on', async () => {
    const first = deferred<{ data: unknown; error: { message: string } | null }>();
    rpc.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ data: null, error: null });
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    await pick(-93.3, 44.8);
    await act(async () => first.resolve({ data: null, error: { message: 'down' } }));
    expect(alerts(container)).toEqual([]);
  });
});

describe('use my location', () => {
  const HERE = { coords: { longitude: -93.25, latitude: 44.95 } };

  it('clears an old warning, then says so when location permission is refused', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    const asked = deferred<{ granted: boolean }>();
    locationPermission.mockReturnValue(asked.promise);
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    expect(alerts(container)).toEqual([LOOKUP_FAILED]);
    await press(button(container, 'Use my location'));
    expect(alerts(container)).toEqual([]);
    await act(async () => asked.resolve({ granted: false }));
    expect(alerts(container)).toEqual(['Location permission was not given. Search the address or tap the map instead.']);
    expect(position).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('says so when the position cannot be found', async () => {
    locationPermission.mockResolvedValue({ granted: true });
    position.mockRejectedValue(new Error('no fix'));
    const { container } = await open();
    await press(button(container, 'Use my location'));
    expect(position).toHaveBeenCalledWith({ accuracy: 'the high accuracy' });
    expect(alerts(container)).toEqual(['Your location could not be found. Search the address or tap the map instead.']);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('snaps a homeowner onto the address they stand at', async () => {
    locationPermission.mockResolvedValue({ granted: true });
    position.mockResolvedValue(HERE);
    rpc.mockResolvedValue({ data: [HOUSE], error: null });
    const { container } = await open('My house');
    await press(button(container, 'Use my location'));
    expect(rpc).toHaveBeenCalledWith('nearest_address', { p_lng: -93.25, p_lat: 44.95 });
    expect(mockSeen.Map!.picked).toStrictEqual({ lng: -93.1001, lat: 44.9001 });
    expect(field(container, 'Street address').value).toBe('12 Elm St');
    expect(alerts(container)).toEqual([]);
  });

  it('keeps the pin where the person stands for a place they saw', async () => {
    locationPermission.mockResolvedValue({ granted: true });
    position.mockResolvedValue(HERE);
    rpc.mockResolvedValue({ data: [HOUSE], error: null });
    const { container } = await open('A place I saw');
    await press(button(container, 'Use my location'));
    expect(mockSeen.Map!.picked).toStrictEqual({ lng: -93.25, lat: 44.95 });
    expect(field(container, 'Street address').value).toBe('12 Elm St');
  });
});

describe('choosing a search result', () => {
  it('only moves the map for a street, city, place or display', async () => {
    const { container } = await open();
    await choose({ kind: 'place', id: 'p', label: 'Edina', detail: 'City', lng: -93.35, lat: 44.89, zoom: 13 });
    expect(mockSeen.Map!.focus).toStrictEqual({ lng: -93.35, lat: 44.89, zoom: 13 });
    expect(mockSeen.Map!.picked).toBeNull();
    expect(field(container, 'Street address').value).toBe('');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('fills the form from a house and puts the pin on it', async () => {
    const answer = deferred<{ data: unknown; error: null }>();
    rpc.mockReturnValue(answer.promise);
    const { container } = await open();
    await choose({ kind: 'address', id: 'a', label: '40 Pine Rd', detail: 'Edina', lng: -93.36, lat: 44.88, zoom: 17, city: 'Edina', zip: '55424' });
    expect(field(container, 'Street address').value).toBe('40 Pine Rd');
    expect(field(container, 'City').value).toBe('Edina');
    expect(field(container, 'ZIP').value).toBe('55424');
    expect(mockSeen.Map!.picked).toStrictEqual({ lng: -93.36, lat: 44.88 });
    expect(mockSeen.Map!.focus).toBeNull();
    expect(rpc).toHaveBeenCalledWith('nearest_address', { p_lng: -93.36, p_lat: 44.88 });
    await act(async () => answer.resolve({ data: null, error: null }));
    await type(field(container, 'Name'), 'Pine Lights');
    await press(button(container, 'Post display'));
    expect(post).toHaveBeenCalledWith(supabase, { ...START, spot: { lng: -93.36, lat: 44.88 }, title: 'Pine Lights', address: '40 Pine Rd', city: 'Edina', zip: '55424', addressAt: { lng: -93.36, lat: 44.88 } }, true);
  });

  it('moves the pin onto the known address point of a searched house', async () => {
    rpc.mockResolvedValue({ data: [HOUSE], error: null });
    await open('A place I saw');
    await choose({ kind: 'address', id: 'a', label: '40 Pine Rd', detail: 'Edina', lng: -93.36, lat: 44.88, zoom: 17, city: 'Edina', zip: '55424' });
    expect(mockSeen.Map!.picked).toStrictEqual({ lng: -93.1001, lat: 44.9001 });
  });
});

describe('typing the details', () => {
  it('posts each field, the tags and the lights times exactly as entered', async () => {
    const { container } = await open('A place I saw');
    await fill(container);
    await type(field(container, 'ZIP'), '55410');
    await type(field(container, 'Description'), 'Tune to 99.1');
    await type(field(container, 'Hours'), '5 to 10 pm');
    expect(field(container, 'Name').value).toBe('Elm Lights');
    expect(field(container, 'ZIP').value).toBe('55410');
    expect(field(container, 'Description').value).toBe('Tune to 99.1');
    expect(field(container, 'Hours').value).toBe('5 to 10 pm');
    await press(chip(container, 'Free'));
    expect(props(chip(container, 'Free')).on).toBe(false);
    await press(chip(container, 'Walk-through'));
    expect(props(chip(container, 'Walk-through')).on).toBe(true);
    expect(mockSeen.LightsTimes!.value).toStrictEqual({ on: null, off: null });
    await act(async () => mockSeen.LightsTimes!.onChange({ on: '17:00', off: '22:00' }));
    expect(mockSeen.LightsTimes!.value).toStrictEqual({ on: '17:00', off: '22:00' });
    await press(button(container, 'Post display'));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(supabase, { ...FILLED, zip: '55410', description: 'Tune to 99.1', hours: '5 to 10 pm', tags: ['walk_through'], times: { on: '17:00', off: '22:00' } }, false);
  });

  it('posts an untouched form with the starting values', async () => {
    const { container } = await open();
    await fill(container);
    await press(button(container, 'Post display'));
    expect(post).toHaveBeenCalledWith(supabase, FILLED, true);
  });

  it('treats a typed address as the person\'s own, so a later tap near a known house does not replace it', async () => {
    rpc.mockResolvedValue({ data: [HOUSE], error: null });
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    await type(field(container, 'Street address'), '9 Oak Ave');
    await pick(-93.3, 44.8);
    expect(field(container, 'Street address').value).toBe('9 Oak Ave');
    await type(field(container, 'Name'), 'Elm Lights');
    await press(button(container, 'Post display'));
    expect(post).toHaveBeenCalledWith(supabase, expect.objectContaining({ address: '9 Oak Ave', source: 'pin', typed: true }), true);
  });

  it('marks the address as coming from the pin as soon as it is edited', async () => {
    rpc.mockResolvedValue({ data: [HOUSE], error: null });
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    await type(field(container, 'Street address'), '12 Elm Street');
    await type(field(container, 'Name'), 'Elm Lights');
    await press(button(container, 'Post display'));
    expect(post).toHaveBeenCalledWith(supabase, expect.objectContaining({ address: '12 Elm Street', source: 'pin', typed: true }), true);
  });

  it('does not count an address of only spaces as typed, so a tap can still fill it', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValue({ data: [HOUSE], error: null });
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    await type(field(container, 'Street address'), '  ');
    await pick(SPOT.lng, SPOT.lat);
    expect(field(container, 'Street address').value).toBe('12 Elm St');
  });
});

describe('photos', () => {
  const picked = (...names: string[]) => ({ canceled: false, assets: names.map(photo) });

  it('opens the library for up to six images at full quality and shows what was chosen', async () => {
    library.mockResolvedValue(picked('a', 'b'));
    const { container } = await open();
    await press(button(container, 'Choose up to 6 photos'));
    expect(library).toHaveBeenCalledTimes(1);
    expect(library).toHaveBeenCalledWith({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 6, quality: 1 });
    const row = leaf(container, '3. Photos')!.nextElementSibling!;
    expect(shell(row)).toBe(shell(await probe(<View style={s.row} />)));
    expect(row.children).toHaveLength(2);
    const expected = await probe(
      <Pressable accessibilityRole="button" accessibilityLabel="Remove photo 2" onPress={() => {}} style={{ minWidth: 44, minHeight: 44 }}>
        <Image source={{ uri: 'file:///b.jpg' }} style={{ width: 72, height: 72, borderRadius: 8 }} />
      </Pressable>,
    );
    expect(row.children[1].outerHTML).toBe(expected.outerHTML);
    expect(row.children[0].getAttribute('aria-label')).toBe('Remove photo 1');
    expect(row.children[0].querySelector('img')!.getAttribute('src')).toBe('file:///a.jpg');
    const hint = row.nextElementSibling!;
    expect(hint.outerHTML).toBe((await probe(<Text style={s.dim}>Tap a photo to remove it.</Text>)).outerHTML);
    expect([...hint.nextElementSibling!.children].map(props)).toEqual([{ title: 'Take a photo', ghost: true }, { title: 'Add more photos', ghost: true }]);
  });

  it('asks the library only for the room that is left, and keeps the first six', async () => {
    library.mockResolvedValueOnce(picked('a', 'b')).mockResolvedValueOnce(picked('c', 'd', 'e', 'f', 'g'));
    const { container } = await open();
    await press(button(container, 'Choose up to 6 photos'));
    await press(button(container, 'Add more photos'));
    expect(library).toHaveBeenLastCalledWith({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 4, quality: 1 });
    const kept = [...container.querySelectorAll('[aria-label^="Remove photo"] img')].map((img) => img.getAttribute('src'));
    expect(kept).toEqual(['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `file:///${name}.jpg`));
    expect(container.querySelector('[data-button="Take a photo"]')).toBeNull();
    expect(container.querySelector('[data-button="Add more photos"]')).toBeNull();
    expect(leaf(container, 'Tap a photo to remove it.')!.nextElementSibling!.textContent).toBe('Lights only, please: no people, license plates or house interiors.');
  });

  it('still offers more photos at five', async () => {
    library.mockResolvedValue(picked('a', 'b', 'c', 'd', 'e'));
    const { container } = await open();
    await press(button(container, 'Choose up to 6 photos'));
    expect(container.querySelector('[data-button="Add more photos"]')).not.toBeNull();
  });

  it('removes the photo that is tapped and renumbers the rest', async () => {
    library.mockResolvedValue(picked('a', 'b', 'c'));
    const { container } = await open();
    await press(button(container, 'Choose up to 6 photos'));
    await press(container.querySelector('[aria-label="Remove photo 2"]')!);
    const kept = [...container.querySelectorAll('[aria-label^="Remove photo"]')].map((el) => [el.getAttribute('aria-label'), el.querySelector('img')!.getAttribute('src')]);
    expect(kept).toEqual([['Remove photo 1', 'file:///a.jpg'], ['Remove photo 2', 'file:///c.jpg']]);
  });

  it('goes back to the empty state when the last photo is removed', async () => {
    library.mockResolvedValue(picked('a'));
    const { container } = await open();
    await press(button(container, 'Choose up to 6 photos'));
    await press(container.querySelector('[aria-label="Remove photo 1"]')!);
    expect(leaf(container, 'Tap a photo to remove it.')).toBeUndefined();
    expect(leaf(container, '3. Photos')!.nextElementSibling!.firstElementChild).toBe(button(container, 'Take a photo'));
    expect(container.querySelector('[data-button="Choose up to 6 photos"]')).not.toBeNull();
  });

  it('changes nothing and warns of nothing when the library is closed without a choice', async () => {
    library.mockResolvedValue({ canceled: true, assets: null });
    const { container } = await open();
    await press(button(container, 'Choose up to 6 photos'));
    expect(alerts(container)).toEqual([]);
    expect(container.querySelector('[aria-label^="Remove photo"]')).toBeNull();
  });

  it('clears an old warning, then says so when the library cannot be opened', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    const opened = deferred<never>();
    library.mockReturnValue(opened.promise);
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    await press(button(container, 'Choose up to 6 photos'));
    expect(alerts(container)).toEqual([]);
    await act(async () => opened.reject(new Error('no library')));
    expect(alerts(container)).toEqual(['Your photos could not be opened. Try again, or take a photo instead.']);
  });

  it('takes a photo with the camera at full quality once permission is given', async () => {
    cameraPermission.mockResolvedValue({ granted: true });
    camera.mockResolvedValue(picked('shot'));
    const { container } = await open();
    await press(button(container, 'Take a photo'));
    expect(camera).toHaveBeenCalledTimes(1);
    expect(camera).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 1 });
    expect(container.querySelector('[aria-label="Remove photo 1"] img')!.getAttribute('src')).toBe('file:///shot.jpg');
    expect(alerts(container)).toEqual([]);
  });

  it('clears an old warning, then says so when camera permission is refused', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    const asked = deferred<{ granted: boolean }>();
    cameraPermission.mockReturnValue(asked.promise);
    const { container } = await open();
    await pick(SPOT.lng, SPOT.lat);
    await press(button(container, 'Take a photo'));
    expect(alerts(container)).toEqual([]);
    await act(async () => asked.resolve({ granted: false }));
    expect(alerts(container)).toEqual(['Camera permission was not given. Choose photos from your library instead.']);
    expect(camera).not.toHaveBeenCalled();
  });

  it.each([
    ['the permission question fails', () => cameraPermission.mockRejectedValue(new Error('no camera'))],
    ['the camera fails to open', () => {
      cameraPermission.mockResolvedValue({ granted: true });
      camera.mockRejectedValue(new Error('no camera'));
    }],
  ])('says the camera could not be opened when %s', async (_case, arrange) => {
    arrange();
    const { container } = await open();
    await press(button(container, 'Take a photo'));
    expect(alerts(container)).toEqual(['The camera could not be opened. Choose photos from your library instead.']);
  });
});

describe('posting', () => {
  it('shows each step while it runs, uploads every photo, refreshes the pins and opens the new display', async () => {
    const saved = deferred<{ id: string; slug: string }>();
    const first = deferred<void>();
    const second = deferred<void>();
    post.mockReturnValue(saved.promise);
    upload.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    library.mockResolvedValue({ canceled: false, assets: [photo('a'), photo('b')] });
    const { container, invalidate } = await open();
    await fill(container);
    await press(button(container, 'Choose up to 6 photos'));
    await press(button(container, 'Post display'));

    expect(props(button(container, 'Post display'))).toEqual({ title: 'Post display', busy: true, disabled: false });
    expect(status(container).innerHTML).toBe((await probe(<Text style={[s.dim, { marginBottom: 12 }]}>Saving the display</Text>)).outerHTML);
    expect(upload).not.toHaveBeenCalled();

    await act(async () => saved.resolve({ id: 'new-id', slug: 'elm-lights' }));
    expect(status(container).textContent).toBe('Uploading photo 1 of 2');
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenLastCalledWith('new-id', photo('a'));

    await act(async () => first.resolve());
    expect(status(container).textContent).toBe('Uploading photo 2 of 2');
    expect(upload).toHaveBeenLastCalledWith('new-id', photo('b'));
    expect(invalidate).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();

    await act(async () => second.resolve());
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['pins'] });
    expect(alertBox).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('/d/elm-lights');
    expect(props(button(container, 'Post display')).busy).toBe(false);
    expect(status(container).innerHTML).toBe('');
    expect(alerts(container)).toEqual([]);
  });

  it('still opens the display when photos fail, and says how many did not upload', async () => {
    upload.mockRejectedValueOnce(new Error('too big')).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
    library.mockResolvedValue({ canceled: false, assets: [photo('a'), photo('b'), photo('c')] });
    const { container } = await open();
    await fill(container);
    await press(button(container, 'Choose up to 6 photos'));
    await press(button(container, 'Post display'));
    expect(upload).toHaveBeenCalledTimes(3);
    expect(alertBox).toHaveBeenCalledTimes(1);
    expect(alertBox).toHaveBeenCalledWith('2 photo(s) did not upload. You can add them from the display page.');
    expect(replace).toHaveBeenCalledWith('/d/elm-lights');
    expect(alerts(container)).toEqual([]);
  });

  it('shows the database\'s refusal, stops being busy and stays on the form', async () => {
    post.mockRejectedValue({ message: 'You can post 5 displays a day. Try again tomorrow.' });
    const { container, invalidate } = await open();
    await fill(container);
    await press(button(container, 'Post display'));
    expect(alerts(container)).toEqual(['You can post 5 displays a day. Try again tomorrow.']);
    expect(props(button(container, 'Post display'))).toEqual({ title: 'Post display', busy: false, disabled: false });
    expect(status(container).innerHTML).toBe('');
    expect(replace).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(container.querySelector('a')).toBeNull();
  });

  it('shows a failure that has no message as it is', async () => {
    post.mockRejectedValue('the network is down');
    const { container } = await open();
    await fill(container);
    await press(button(container, 'Post display'));
    expect(alerts(container)).toEqual(['the network is down']);
  });

  it('points at the display already on the map when it is a duplicate', async () => {
    post.mockRejectedValue({ message: 'This display is already on the map.', duplicate: 'elm-house' });
    const { container } = await open();
    await fill(container);
    await press(button(container, 'Post display'));
    const card = container.querySelector('[role="alert"]')!;
    expect(shell(card)).toBe(shell(await probe(<View style={s.card} role="alert" />)));
    expect(card.firstElementChild!.outerHTML).toBe((await probe(<Text style={s.text}>This display is already on the map.</Text>)).outerHTML);
    const link = card.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/d/elm-house');
    expect(link.textContent).toBe('Open it to add your photos');
    expect(JSON.parse(link.getAttribute('data-style')!)).toEqual(StyleSheet.flatten([s.text, { textDecorationLine: 'underline' }]));
    expect(card.children).toHaveLength(2);
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });

  it('clears the last refusal and the duplicate note as soon as posting starts again', async () => {
    post.mockRejectedValueOnce({ message: 'dup', duplicate: 'elm-house' }).mockRejectedValueOnce({ message: 'refused' });
    const { container } = await open();
    await fill(container);
    await press(button(container, 'Post display'));
    expect(container.querySelector('a')).not.toBeNull();
    await press(button(container, 'Post display'));
    expect(container.querySelector('a')).toBeNull();
    expect(alerts(container)).toEqual(['refused']);
    const again = deferred<never>();
    post.mockReturnValue(again.promise);
    await press(button(container, 'Post display'));
    expect(alerts(container)).toEqual([]);
    await act(async () => again.reject({ message: 'refused again' }));
    await settle();
    expect(alerts(container)).toEqual(['refused again']);
  });
});
