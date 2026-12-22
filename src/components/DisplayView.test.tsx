import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { act, type ReactElement, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';

import { cleanup, press, render } from '@/testing/web';
import { sendCheckIn } from '@/lib/checkin';
import { shareLink, shareNav, siteOrigin, toggleSave } from '@/lib/display';
import { reportItem, toggleFollowDisplay } from '@/lib/social';
import { toggleStar, visitorSession } from '@/lib/stars';
import { supabase, useSession } from '@/lib/supabase';
import { track } from '@/lib/telemetry';
import { c, s } from '@/lib/theme';
import type { DisplayDetail } from '@/lib/types';
import { uploadPhoto } from '@/lib/upload';

import type { Note } from './ActionNote';
import { DisplayView, useDisplay } from './DisplayView';

type MockSession = { user: { id: string; is_anonymous: boolean } } | null | undefined;
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: jest.fn() },
  useSession: jest.fn(),
  hasEmail: (session: MockSession) => !!session && !session.user.is_anonymous,
  photoUrl: (path: string) => `photos/${path}`,
}));
jest.mock('@/lib/telemetry', () => ({ track: jest.fn() }));
jest.mock('@/lib/checkin', () => ({ sendCheckIn: jest.fn() }));
jest.mock('@/lib/upload', () => ({ uploadPhoto: jest.fn() }));
jest.mock('@/lib/stars', () => ({ ...jest.requireActual('../lib/stars'), visitorSession: jest.fn(), toggleStar: jest.fn() }));
jest.mock('@/lib/display', () => ({ ...jest.requireActual('../lib/display'), toggleSave: jest.fn(), shareLink: jest.fn(), shareNav: jest.fn(), siteOrigin: jest.fn() }));
jest.mock('@/lib/social', () => ({ ...jest.requireActual('../lib/social'), reportItem: jest.fn(), toggleFollowDisplay: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));

type MockLinkProps = { href: string; style: object; testID?: string; children: ReactNode };
jest.mock('expo-router', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    Link: ({ href, style, testID, children }: MockLinkProps) =>
      createElement('a', { 'data-href': href, 'data-style': JSON.stringify(style), 'data-testid': testID }, children),
    router: { push: jest.fn(), replace: jest.fn() },
  };
});

type MockImageProps = { source: { uri: string }; placeholder: { uri: string }; contentFit: string; style: object; accessibilityLabel: string };
jest.mock('expo-image', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    Image: ({ source, placeholder, contentFit, style, accessibilityLabel }: MockImageProps) =>
      createElement('img', { 'data-source': source.uri, 'data-placeholder': placeholder.uri, 'data-fit': contentFit, 'data-style': JSON.stringify(style), alt: accessibilityLabel }),
  };
});

type MockNoteProps = { note: object | null; spot: string };
jest.mock('@/components/ActionNote', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return { ActionNote: ({ note, spot }: MockNoteProps) => createElement('div', { 'data-note': spot }, note ? JSON.stringify(note) : '') };
});

type MockButtonProps = { title: string; onPress: () => void; label?: string };
jest.mock('@/components/Button', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    Button: ({ onPress, ...shown }: MockButtonProps) =>
      createElement('button', { 'data-button': shown.title, 'data-props': JSON.stringify(shown), onClick: onPress }, shown.title),
  };
});

type MockRun = (name: string, fn: () => Promise<string | void>) => Promise<void>;
type MockChildProps = {
  display: object;
  run: MockRun;
  needEmail: () => boolean;
  busy: string | null;
  note: object | null;
  displayId: string;
  returnTo: string;
  photos: object[];
  title: string;
  index: number | null;
  onIndex: (index: number | null) => void;
  onReport: (photo: { id: string }, reason: string) => void;
};
const mockSeen: Record<string, MockChildProps> = {};
function mockChild(name: string) {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return (props: MockChildProps) => {
    mockSeen[name] = props;
    return createElement('div', { 'data-testid': name }, `[${name}]`);
  };
}
jest.mock('@/components/AddToTour', () => ({ AddToTour: mockChild('AddToTour') }));
jest.mock('@/components/ClaimListing', () => ({ ClaimListing: mockChild('ClaimListing') }));
jest.mock('@/components/Comments', () => ({ Comments: mockChild('Comments') }));
jest.mock('@/components/OwnerPanel', () => ({ OwnerPanel: mockChild('OwnerPanel') }));
jest.mock('@/components/PhotoViewer', () => ({ PhotoViewer: mockChild('PhotoViewer') }));

const rpc = supabase.rpc as jest.Mock;
const session = useSession as jest.Mock;
const push = router.push as jest.Mock;
const replace = router.replace as jest.Mock;
const picker = ImagePicker.launchImageLibraryAsync as jest.Mock;
const mocked = <T,>(fn: T) => fn as unknown as jest.Mock;

const EMAIL = { user: { id: 'me', is_anonymous: false } };
const ANON = { user: { id: 'anon', is_anonymous: true } };
const RETURN = '/d/candy-lane?x=1';
const LOGIN = '/login?next=%2Fd%2Fcandy-lane%3Fx%3D1';
const REVIEW = 'Thanks: we review reports within 24 hours.';
const VISITING = 'Visiting? Stay on the street, keep driveways clear, and treat lights-off as closed.';
const WAITING = 'Waiting for review. Only you can see this until it is approved.';
const SAMPLE = 'Sample listing for testing the map. It is not a real display, so please do not visit.';
const HEAD = 'Candy Lane12 Elm St, Hudson, WI';
const UNSEEN = 'Not seen lit yet this season';
const VISITOR = 'Added by a Lit & Found visitor';

const BASE: DisplayDetail = {
  id: 'd1', slug: 'candy-lane', title: 'Candy Lane', description: null, address: '12 Elm St', city: 'Hudson, WI', zip: null, state: null, city_slug: null,
  on_city_page: false, tags: [], hours: null, lights_on: null, lights_off: null, fm_station: null, status: 'live', lng: -93.2, lat: 44.9, like_count: 3,
  comment_count: 0, owner_listed: false, claimable: false, is_demo: false, source: null, website: null, starts_on: null, ends_on: null, light_count: null,
  cost: null, mine: false, confirmed: false, lit_state: 'unknown', last_lit_at: null, liked: false, saved: false, following: false, owner: false, claim: null,
  poster: null, photos: [], comments: [],
};
const PHOTOS = [
  { id: 'p1', full: 'full1', thumb: 'thumb1', pending: false },
  { id: 'p2', full: 'full2', thumb: 'thumb2', pending: true },
];

type Answer = { data: unknown; error: unknown } | Promise<never>;
let detail: Answer;
let reported: Answer;
const forever = () => new Promise<never>(() => {});
const found = (over: Partial<DisplayDetail> = {}): Answer => ({ data: { ...BASE, ...over }, error: null });

/** Lets the queries answer and the screen catch up. */
async function wait() {
  for (let i = 0; i < 3; i += 1) await act(async () => void (await new Promise((done) => setTimeout(done, 0))));
}

async function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const wrap = (node: ReactElement) => <QueryClientProvider client={client}>{node}</QueryClientProvider>;
  const view = await render(wrap(ui));
  await wait();
  return { ...view, client, invalidate, rerender: async (next: ReactElement) => {
    await view.rerender(wrap(next));
    await wait();
  } };
}

/** The display page for a display, after it loaded. */
async function open(over: Partial<DisplayDetail> = {}, onClose?: () => void) {
  detail = found(over);
  return show(<DisplayView slug="candy-lane" returnTo={RETURN} onClose={onClose} />);
}

const look = (el: Element | null | undefined) => `${el!.className} | ${el!.getAttribute('style')}`;

/** How react-native-web draws the same element with the same style. */
async function probe(ui: ReactElement, pick: (root: Element) => Element | null = (root) => root.firstElementChild) {
  const { container } = await render(ui);
  return look(pick(container));
}
const nested = (root: Element) => root.firstElementChild!.firstElementChild;

const column = (container: Element) => container.firstElementChild!.children[1];
const outline = (container: Element) => [...column(container).children].map((el) => el.textContent);
const block = (container: Element, text: string) => [...column(container).children].find((el) => el.textContent === text)!;
const btn = (container: Element, title: string) => container.querySelector(`[data-button="${title}"]`)!;
const buttonProps = (container: Element, title: string) => JSON.parse(btn(container, title).getAttribute('data-props')!);
const busyButtons = (container: Element) =>
  [...container.querySelectorAll('[data-button]')].filter((el) => JSON.parse(el.getAttribute('data-props')!).busy).map((el) => el.getAttribute('data-button'));
const noteSpots = (container: Element) => [...container.querySelectorAll('[data-note]')].map((el) => el.getAttribute('data-note'));
/** The note handed to every message spot on the page; the first spot, at the top, never gets one. */
function noteShown(container: Element): Note | null {
  const [top, ...rest] = [...container.querySelectorAll('[data-note]')].map((el) => el.textContent);
  expect(top).toBe('');
  expect(new Set(rest).size).toBe(1);
  return rest[0] ? JSON.parse(rest[0]) : null;
}
const reportToggle = (container: Element) => [...container.querySelectorAll('[role="button"]')].find((el) => el.textContent === 'Report this listing') ?? null;
const detailCalls = () => rpc.mock.calls.filter(([name]) => name === 'display_detail');
const say = (spot: string, text: string, error = false) => ({ text, spot, error });
const tap = async (el: Element) => {
  await press(el);
  await wait();
};
/** Runs an action the way a child component would, through the `run` it was given. */
const runAs = async (name: string, fn: () => Promise<string | void>) => {
  await act(async () => void mockSeen.Comments.run(name, fn));
  await wait();
};

beforeEach(() => {
  jest.clearAllMocks();
  for (const key of Object.keys(mockSeen)) delete mockSeen[key];
  session.mockReturnValue(EMAIL);
  detail = found();
  reported = { data: false, error: null };
  rpc.mockImplementation(async (name: string) => (name === 'report' ? reported : detail));
  mocked(visitorSession).mockResolvedValue({ user: { id: 'v1' } });
  mocked(toggleStar).mockResolvedValue(undefined);
  mocked(toggleSave).mockResolvedValue(undefined);
  mocked(toggleFollowDisplay).mockResolvedValue(undefined);
  mocked(reportItem).mockResolvedValue(undefined);
  mocked(uploadPhoto).mockResolvedValue(undefined);
  mocked(sendCheckIn).mockResolvedValue('Thanks: marked lit tonight.');
  mocked(siteOrigin).mockReturnValue('https://site.test');
  mocked(shareNav).mockReturnValue({ nav: 'this one' });
  mocked(shareLink).mockResolvedValue('shared');
  picker.mockResolvedValue({ canceled: true, assets: null });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('useDisplay', () => {
  function Probe({ slug }: { slug: string | undefined }) {
    const q = useDisplay(slug);
    return <Text testID="probe">{JSON.stringify({ title: q.data?.title ?? null, status: q.status, fetching: q.fetchStatus })}</Text>;
  }
  const seen = (container: Element) => JSON.parse(container.querySelector('[data-testid="probe"]')!.textContent!);

  it('asks for the display by its slug, kept under the slug and the signed-in person', async () => {
    const { container, client } = await show(<Probe slug="candy-lane" />);
    expect(seen(container)).toEqual({ title: 'Candy Lane', status: 'success', fetching: 'idle' });
    expect(rpc.mock.calls).toEqual([['display_detail', { p_slug: 'candy-lane' }]]);
    expect(client.getQueryCache().getAll().map((q) => q.queryKey)).toEqual([['display', 'candy-lane', 'me']]);
  });

  it('keeps a signed-out visitor\'s display under no person', async () => {
    session.mockReturnValue(null);
    const { client } = await show(<Probe slug="candy-lane" />);
    expect(client.getQueryCache().getAll().map((q) => q.queryKey)).toEqual([['display', 'candy-lane', null]]);
  });

  it('gives null for a display that is gone', async () => {
    detail = { data: null, error: null };
    const { container } = await show(<Probe slug="candy-lane" />);
    expect(seen(container)).toEqual({ title: null, status: 'success', fetching: 'idle' });
  });

  it('fails with the database error', async () => {
    detail = { data: null, error: new Error('down') };
    const { container } = await show(<Probe slug="candy-lane" />);
    expect(seen(container)).toEqual({ title: null, status: 'error', fetching: 'idle' });
  });

  it('asks nothing without a slug', async () => {
    const { container } = await show(<Probe slug={undefined} />);
    expect(seen(container)).toEqual({ title: null, status: 'pending', fetching: 'idle' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('keeps showing the same display while a first star signs the visitor in', async () => {
    session.mockReturnValue(null);
    const { container, rerender } = await show(<Probe slug="candy-lane" />);
    detail = forever();
    session.mockReturnValue(ANON);
    await rerender(<Probe slug="candy-lane" />);
    expect(seen(container)).toEqual({ title: 'Candy Lane', status: 'success', fetching: 'fetching' });
  });

  it('never shows the previous display under another slug', async () => {
    const { container, rerender } = await show(<Probe slug="candy-lane" />);
    detail = forever();
    await rerender(<Probe slug="other-house" />);
    expect(seen(container)).toEqual({ title: null, status: 'pending', fetching: 'fetching' });
  });
});

describe('DisplayView before the display shows', () => {
  it('says it is loading', async () => {
    detail = forever();
    const { container } = await show(<DisplayView slug="candy-lane" returnTo={RETURN} />);
    expect(container.textContent).toBe('Loading');
    expect(container.children).toHaveLength(1);
    expect(look(container.firstElementChild)).toBe(await probe(<Text style={s.dim} />));
  });

  it('says the display could not load and tries again', async () => {
    detail = { data: null, error: new Error('down') };
    const { container } = await show(<DisplayView slug="candy-lane" returnTo={RETURN} />);
    const root = container.firstElementChild!;
    expect(look(root)).toBe(await probe(<View style={{ gap: 12 }} />));
    expect([...root.children].map((el) => el.textContent)).toEqual(['Could not load this display.', 'Try again']);
    expect(root.children[0].getAttribute('role')).toBe('alert');
    expect(look(root.children[0])).toBe(await probe(<Text style={s.error} role="alert" />));
    expect(buttonProps(container, 'Try again')).toEqual({ title: 'Try again' });
    detail = found();
    await tap(btn(container, 'Try again'));
    expect(detailCalls()).toHaveLength(2);
    expect(container.querySelector('[role="heading"]')!.textContent).toBe('Candy Lane');
  });

  it('says a missing display is not available and goes back to the map', async () => {
    detail = { data: null, error: null };
    const { container } = await show(<DisplayView slug="candy-lane" returnTo={RETURN} />);
    const root = container.firstElementChild!;
    expect(root.children).toHaveLength(2);
    expect(root.children[0].getAttribute('data-note')).toBe('actions');
    expect(root.children[0].textContent).toBe('');
    expect(look(root.children[1])).toBe(await probe(<View style={{ gap: 12, marginTop: 12 }} />));
    expect([...root.children[1].children].map((el) => el.textContent)).toEqual(['This display is not available.', 'Back to the map']);
    expect(look(root.children[1].children[0])).toBe(await probe(<Text style={s.text} />));
    expect(buttonProps(container, 'Back to the map')).toEqual({ title: 'Back to the map' });
    await tap(btn(container, 'Back to the map'));
    expect(replace.mock.calls).toEqual([['/']]);
  });

  it('leaves a missing display the way its opener asks', async () => {
    const onClose = jest.fn();
    detail = { data: null, error: null };
    const { container } = await show(<DisplayView slug="candy-lane" returnTo={RETURN} onClose={onClose} />);
    await tap(btn(container, 'Back to the map'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('shows no display without a slug', async () => {
    const { container } = await show(<DisplayView slug="" returnTo={RETURN} />);
    expect(container.textContent).toBe('This display is not available.Back to the map');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('counts the display as opened once per slug', async () => {
    const { rerender } = await open();
    expect(mocked(track).mock.calls).toEqual([['display_opened']]);
    await rerender(<DisplayView slug="candy-lane" returnTo="/elsewhere" />);
    expect(track).toHaveBeenCalledTimes(1);
    await rerender(<DisplayView slug="other-house" returnTo="/elsewhere" />);
    expect(mocked(track).mock.calls).toEqual([['display_opened'], ['display_opened']]);
  });
});

describe('DisplayView page', () => {
  const LIVE = [HEAD, UNSEEN, 'Directions', '★ 3SaveShare', '[PhotoViewer]', "Are you there now?Lit tonightIt's dark", 'Add photos', '[AddToTour]', 'Follow', VISITOR, VISITING, '[Comments]', '[ClaimListing]', 'Report this listing'];

  it('shows a live display to a visitor: title, state, actions, check-in, photos, tour, follow, source, comments, claim and report', async () => {
    const { container } = await open();
    const root = container.firstElementChild!;
    expect(root.children).toHaveLength(2);
    expect(root.children[0].getAttribute('data-note')).toBe('actions');
    expect(look(column(container))).toBe(await probe(<View style={{ gap: 12 }} />));
    expect(outline(container)).toEqual(LIVE);
    expect(noteSpots(container)).toEqual(['actions', 'actions', 'checkin', 'photo', 'follow', 'report']);
    expect(noteShown(container)).toBeNull();
    expect(busyButtons(container)).toEqual([]);
  });

  it('heads the page with the title and the address', async () => {
    const { container } = await open();
    const head = block(container, HEAD);
    expect(look(head)).toBe(await probe(<View style={{ gap: 4 }} />));
    expect(head.children).toHaveLength(2);
    expect(head.children[0].getAttribute('role')).toBe('heading');
    expect(head.children[0].textContent).toBe('Candy Lane');
    expect(look(head.children[0])).toBe(await probe(<Text role="heading" style={s.h1} />));
    expect(head.children[1].textContent).toBe('12 Elm St, Hudson, WI');
    expect(look(head.children[1])).toBe(await probe(<Text style={s.text} />));
    expect(container.querySelector('a')).toBeNull();
  });

  it('links to the city page and to the poster', async () => {
    const { container } = await open({ on_city_page: true, state: 'WI', city_slug: 'hudson', poster: 'lights_fan' });
    const links = column(container).children[0].children[2];
    expect(look(links)).toBe(await probe(<View style={[s.row, { columnGap: 16, rowGap: 0 }]} />));
    const linkStyle = JSON.stringify([s.dim, { paddingVertical: 14, lineHeight: 16 }]);
    expect([...links.children].map((el) => [el.getAttribute('data-href'), el.textContent, el.getAttribute('data-testid'), el.getAttribute('data-style')])).toEqual([
      ['/wi/hudson', 'More lights in Hudson', 'city-link', linkStyle],
      ['/u/lights_fan', 'Posted by lights_fan', null, linkStyle],
    ]);
    for (const link of links.children) expect(look(link.firstElementChild)).toBe(await probe(<Text style={s.link} />));
  });

  it('links only to the city page for an imported place', async () => {
    const { container } = await open({ on_city_page: true, state: 'WI', city_slug: 'hudson' });
    expect([...container.querySelectorAll('a')].map((el) => el.textContent)).toEqual(['More lights in Hudson']);
  });

  it('links only to the poster when the city page does not list the display', async () => {
    const { container } = await open({ on_city_page: false, state: 'WI', city_slug: 'hudson', poster: 'user_0123456789ab' });
    expect([...container.querySelectorAll('a')].map((el) => [el.getAttribute('data-href'), el.textContent])).toEqual([['/u/user_0123456789ab', 'Posted by A neighbor']]);
  });

  it('names the poster "you" on their own display', async () => {
    const { container } = await open({ poster: 'lights_fan', mine: true });
    expect([...container.querySelectorAll('a')].map((el) => el.textContent)).toEqual(['Posted by you']);
  });

  it('leaves out the city link when the display has no city page address', async () => {
    const { container } = await open({ on_city_page: true, state: null, city_slug: 'hudson' });
    expect(container.querySelector('a')).toBeNull();
    expect(column(container).children[0].children).toHaveLength(2);
  });

  it.each([
    ['never seen lit', { lit_state: 'unknown', confirmed: false }, UNSEEN, [s.chip, s.dim]],
    ['no check-in tonight', { lit_state: 'unknown', confirmed: true, last_lit_at: '2020-12-05T02:00:00Z' }, 'No check-in tonight · last seen lit Dec 4, 2020', [s.chip, s.dim]],
    ['lit', { lit_state: 'lit' }, 'Lit tonight', [s.chip, s.dim, { color: c.glow, borderColor: c.glow }]],
    ['dark', { lit_state: 'dark' }, 'Reported dark tonight', [s.chip, s.dim, { color: c.text, borderColor: c.danger }]],
  ] as const)('shows the %s state as a chip', async (_name, over, text, style) => {
    const { container } = await open(over);
    const row = column(container).children[1];
    expect(look(row)).toBe(await probe(<View style={s.row} />));
    expect(row.children).toHaveLength(1);
    expect(row.children[0].textContent).toBe(text);
    expect(look(row.children[0])).toBe(await probe(<Text style={[...style]} />));
  });

  it('marks a display listed by its owner', async () => {
    const { container } = await open({ owner_listed: true });
    const row = column(container).children[1];
    expect([...row.children].map((el) => el.textContent)).toEqual([UNSEEN, 'Listed by the owner']);
    expect(look(row.children[1])).toBe(await probe(<Text style={[s.chip, { color: c.text, fontSize: 13, fontWeight: '600' }]} />));
    expect(outline(container)).toContain('Added by the owner');
  });

  it('opens directions to the display', async () => {
    const { container } = await open();
    expect(buttonProps(container, 'Directions')).toEqual({ title: 'Directions', icon: 'directions' });
    await tap(btn(container, 'Directions'));
    expect(mocked(Linking.openURL).mock.calls).toEqual([['https://www.google.com/maps/dir/?api=1&destination=44.9%2C-93.2']]);
  });

  it('offers star, save and share in one row that never wraps', async () => {
    const { container } = await open();
    const actions = block(container, '★ 3SaveShare');
    expect(actions.children).toHaveLength(2);
    expect(look(actions.children[0])).toBe(await probe(<View style={[s.row, { flexWrap: 'nowrap' }]} />));
    expect(actions.children[1].getAttribute('data-note')).toBe('actions');
    expect(buttonProps(container, '★ 3')).toEqual({ title: '★ 3', label: 'Star, 3 stars', pressed: false, ghost: true, style: { flex: 1 }, busy: false });
    expect(buttonProps(container, 'Save')).toEqual({ title: 'Save', icon: 'save', pressed: false, ghost: true, style: { flex: 1 }, busy: false });
    expect(buttonProps(container, 'Share')).toEqual({ title: 'Share', icon: 'share', ghost: true, style: { flex: 1 } });
    expect(buttonProps(container, 'Follow')).toEqual({ title: 'Follow', label: 'Follow this display', pressed: false, ghost: true, busy: false });
    expect(block(container, 'Follow').children[1].getAttribute('data-note')).toBe('follow');
  });

  it('shows what the person already starred, saved and follows', async () => {
    const { container } = await open({ liked: true, saved: true, following: true, like_count: 1 });
    expect(buttonProps(container, '★ 1')).toEqual({ title: '★ 1', label: 'Star, 1 star', pressed: true, ghost: true, style: { flex: 1 }, busy: false });
    expect(buttonProps(container, 'Saved')).toEqual({ title: 'Saved', icon: 'save', pressed: true, ghost: true, style: { flex: 1 }, busy: false });
    expect(buttonProps(container, 'Following')).toEqual({ title: 'Following', label: 'Following this display. Tap to stop.', pressed: true, ghost: true, busy: false });
  });

  it('asks whether the visitor is there now', async () => {
    const { container } = await open();
    const checkin = block(container, "Are you there now?Lit tonightIt's dark");
    expect(checkin.children).toHaveLength(2);
    const card = checkin.children[0];
    expect(look(card)).toBe(await probe(<View style={s.card} />));
    expect(look(card.children[0])).toBe(await probe(<Text style={s.h2} />));
    expect(look(card.children[1])).toBe(await probe(<View style={s.row} />));
    expect(checkin.children[1].getAttribute('data-note')).toBe('checkin');
    expect(buttonProps(container, 'Lit tonight')).toEqual({ title: 'Lit tonight', ghost: true, busy: false });
    expect(buttonProps(container, "It's dark")).toEqual({ title: "It's dark", ghost: true, busy: false });
    expect(buttonProps(container, 'Add photos')).toEqual({ title: 'Add photos', ghost: true, style: { alignSelf: 'flex-start' }, busy: false });
    expect(block(container, 'Add photos').children[1].getAttribute('data-note')).toBe('photo');
  });

  it('hands the display to the tour, comments, claim and photo viewer blocks', async () => {
    const { container } = await open();
    expect(container.querySelector('[data-testid="OwnerPanel"]')).toBeNull();
    expect(mockSeen.AddToTour).toEqual({ displayId: 'd1', returnTo: RETURN });
    for (const name of ['Comments', 'ClaimListing']) {
      expect(mockSeen[name]).toEqual({ display: BASE, needEmail: expect.any(Function), run: expect.any(Function), busy: null, note: null });
    }
    expect(mockSeen.PhotoViewer).toEqual({ photos: [], title: 'Candy Lane', index: null, onIndex: expect.any(Function), onReport: expect.any(Function) });
  });

  it('shows a display waiting for review without the public actions', async () => {
    const { container } = await open({ status: 'pending' });
    expect(outline(container)).toEqual([WAITING, HEAD, UNSEEN, 'Directions', '[PhotoViewer]', 'Add photos', VISITOR, VISITING, '[Comments]', '[ClaimListing]', 'Report this listing']);
    expect(look(column(container).children[0])).toBe(await probe(<Text style={[s.card, s.text]} />));
  });

  it('offers no report on the poster\'s own display that is waiting for review', async () => {
    const { container } = await open({ status: 'pending', mine: true });
    expect(outline(container).slice(-2)).toEqual(['[ClaimListing]', '']);
    expect(reportToggle(container)).toBeNull();
    expect(noteSpots(container)).toEqual(['actions', 'photo', 'report']);
  });

  it.each([['live', LIVE.length], ['hidden', 11]] as const)('still offers a report on the poster\'s own %s display', async (status, blocks) => {
    const { container } = await open({ status, mine: true });
    expect(outline(container)).toHaveLength(blocks);
    expect(reportToggle(container)).not.toBeNull();
  });

  it('marks a sample listing and says nothing about its source', async () => {
    const { container } = await open({ is_demo: true });
    expect(outline(container)).toEqual([SAMPLE, ...LIVE.filter((text) => text !== VISITOR)]);
    expect(look(column(container).children[0])).toBe(await probe(<Text style={[s.card, s.text]} />));
  });

  it('gives the owner their panel in place of the check-in', async () => {
    const { container } = await open({ owner: true });
    expect(outline(container)).toEqual([HEAD, UNSEEN, 'Directions', '★ 3SaveShare', '[OwnerPanel]', '[PhotoViewer]', 'Add photos', '[AddToTour]', 'Follow', VISITOR, VISITING, '[Comments]', '[ClaimListing]', 'Report this listing']);
    const panel = block(container, '[OwnerPanel]');
    expect(panel.children).toHaveLength(2);
    expect(panel.children[1].getAttribute('data-note')).toBe('owner');
    expect(mockSeen.OwnerPanel).toEqual({ display: { ...BASE, owner: true }, run: expect.any(Function), busy: null, note: null });
    expect(noteShown(container)).toBeNull();
  });

  it('gives the owner their panel while the display waits for review', async () => {
    const { container } = await open({ owner: true, status: 'pending' });
    expect(outline(container)).toEqual([WAITING, HEAD, UNSEEN, 'Directions', '[OwnerPanel]', '[PhotoViewer]', 'Add photos', VISITOR, VISITING, '[Comments]', '[ClaimListing]', 'Report this listing']);
  });

  it('shows the photos in a sideways strip, dimming one that waits for review', async () => {
    const { container } = await open({ photos: PHOTOS });
    const strip = column(container).children[4];
    expect(outline(container)).toHaveLength(LIVE.length + 1);
    expect(look(strip)).toBe(await probe(<ScrollView horizontal contentContainerStyle={{ gap: 8 }} />));
    expect(look(strip.firstElementChild)).toBe(await probe(<ScrollView horizontal contentContainerStyle={{ gap: 8 }} />, nested));
    const opens = [...strip.querySelectorAll('[role="button"]')];
    expect(opens.map((el) => el.getAttribute('aria-label'))).toEqual(['Open photo 1 of 2 full screen', 'Open photo 2 of 2 full screen']);
    expect(look(opens[0])).toBe(await probe(<Pressable accessibilityRole="button" />));
    expect([...strip.querySelectorAll('img')].map((el) => [el.getAttribute('data-source'), el.getAttribute('data-placeholder'), el.getAttribute('data-fit'), el.getAttribute('alt'), JSON.parse(el.getAttribute('data-style')!)])).toEqual([
      ['photos/full1', 'photos/thumb1', 'cover', 'Photo of Candy Lane', { width: 240, height: 160, borderRadius: 8, opacity: 1 }],
      ['photos/full2', 'photos/thumb2', 'cover', 'Photo of Candy Lane', { width: 240, height: 160, borderRadius: 8, opacity: 0.6 }],
    ]);
    expect(mockSeen.PhotoViewer.photos).toEqual(PHOTOS);
  });

  it('opens a photo full screen and follows the viewer to another photo', async () => {
    const { container } = await open({ photos: PHOTOS });
    await tap(container.querySelector('[aria-label="Open photo 2 of 2 full screen"]')!);
    expect(mockSeen.PhotoViewer.index).toBe(1);
    await tap(container.querySelector('[aria-label="Open photo 1 of 2 full screen"]')!);
    expect(mockSeen.PhotoViewer.index).toBe(0);
    await act(async () => mockSeen.PhotoViewer.onIndex(1));
    expect(mockSeen.PhotoViewer.index).toBe(1);
    await act(async () => mockSeen.PhotoViewer.onIndex(null));
    expect(mockSeen.PhotoViewer.index).toBeNull();
  });

  it.each([
    ['the season', { starts_on: '2026-11-27', ends_on: '2027-01-02' }, 'Season  Nov 27 to Jan 2', 'Season  '],
    ['the hours', { hours: 'Dusk to 10' }, 'Hours  Dusk to 10', 'Hours  '],
    ['the nightly times', { lights_on: '17:30', lights_off: '00:00' }, 'Lights on  5:30 pm to midnight', 'Lights on  '],
    ['the cost', { cost: '$5 a car' }, 'Cost  $5 a car', 'Cost  '],
    ['the light count', { light_count: 12000 }, '12,000 lights', null],
    ['the radio station', { fm_station: '88.1 FM' }, 'Tune to 88.1 FM', null],
    ['the website', { website: 'https://lights.example' }, 'Website', null],
  ] as const)('shows %s alone in the details', async (_name, over, text, label) => {
    const { container } = await open(over);
    expect(outline(container)).toEqual([...LIVE.slice(0, 9), text, ...LIVE.slice(9)]);
    const details = column(container).children[9];
    expect(look(details)).toBe(await probe(<View style={{ gap: 4 }} />));
    expect(details.children).toHaveLength(1);
    if ('website' in over) return;
    expect(look(details.children[0])).toBe(await probe(<Text style={s.text} />));
    expect(details.children[0].children).toHaveLength(label ? 1 : 0);
    if (!label) return;
    expect(details.children[0].firstElementChild!.textContent).toBe(label);
    expect(look(details.children[0].firstElementChild)).toBe(await probe(<Text style={s.text}><Text style={s.dim} /></Text>, nested));
  });

  it('lists every detail in a fixed order and opens the website', async () => {
    const { container } = await open({ starts_on: '2026-11-27', hours: 'Dusk to 10', lights_off: '22:00', cost: 'Free', light_count: 500, fm_station: '99.9', website: 'https://lights.example' });
    const details = column(container).children[9];
    expect([...details.children].map((el) => el.textContent)).toEqual(['Season  From Nov 27', 'Hours  Dusk to 10', 'Lights on  Dusk to 10 pm', 'Cost  Free', '500 lights', 'Tune to 99.9 FM', 'Website']);
    const site = details.children[6];
    expect(site.getAttribute('role')).toBe('link');
    expect(look(site)).toBe(await probe(<Text role="link" style={[s.text, s.link]} onPress={() => {}} />));
    await tap(site);
    expect(mocked(Linking.openURL).mock.calls).toEqual([['https://lights.example']]);
  });

  it('credits the guide a display came from and opens the guide', async () => {
    const { container } = await open({ source: 'givemethemike-2026' });
    const origin = column(container).children[9];
    expect(origin.textContent).toBe("From GiveMeTheMike's 2026 Minnesota Holiday Lights Guide  Visit the guide");
    expect(look(origin)).toBe(await probe(<Text style={s.dim} />));
    const guide = origin.firstElementChild!;
    expect(guide.textContent).toBe('  Visit the guide');
    expect(guide.getAttribute('role')).toBe('link');
    expect(look(guide)).toBe(await probe(<Text style={s.dim}><Text role="link" style={s.link} onPress={() => {}} /></Text>, nested));
    await tap(guide);
    expect(mocked(Linking.openURL).mock.calls).toEqual([['https://givemethemike.com/']]);
  });

  it('credits an unnamed guide without a link', async () => {
    const { container } = await open({ source: 'some-other-guide' });
    const origin = column(container).children[9];
    expect(origin.textContent).toBe('From a public holiday lights guide');
    expect(origin.children).toHaveLength(0);
  });

  it('shows the tags by their names, the visiting rule and the description', async () => {
    const { container } = await open({ tags: ['free', 'music_sync', 'brand_new_tag'], description: 'Forty thousand lights.' });
    expect(outline(container)).toEqual([...LIVE.slice(0, 10), 'FreeSynced to musicbrand_new_tag', VISITING, 'Forty thousand lights.', ...LIVE.slice(11)]);
    const tags = column(container).children[10];
    expect(look(tags)).toBe(await probe(<View style={s.row} />));
    expect([...tags.children].map((el) => el.textContent)).toEqual(['Free', 'Synced to music', 'brand_new_tag']);
    for (const tag of tags.children) expect(look(tag)).toBe(await probe(<Text style={[s.chip, s.dim]} />));
    expect(look(column(container).children[11])).toBe(await probe(<Text style={s.dim} />));
    expect(look(column(container).children[12])).toBe(await probe(<Text style={s.text} />));
  });
});

describe('DisplayView actions', () => {
  it('shows an action as busy, then its message at the spot of the action, and refreshes the display and the lists', async () => {
    const { container, invalidate } = await open();
    let finish = (_: string) => {};
    await runAs('comment', () => new Promise<string>((done) => (finish = done)));
    expect(mockSeen.Comments.busy).toBe('comment');
    expect(mockSeen.ClaimListing.busy).toBe('comment');
    expect(busyButtons(container)).toEqual([]);
    expect(detailCalls()).toHaveLength(1);
    await act(async () => finish('Posted.'));
    await wait();
    expect(noteShown(container)).toEqual(say('comment', 'Posted.'));
    expect(mockSeen.Comments.note).toEqual(say('comment', 'Posted.'));
    expect(mockSeen.ClaimListing.note).toEqual(say('comment', 'Posted.'));
    expect(mockSeen.Comments.busy).toBeNull();
    expect(detailCalls()).toHaveLength(2);
    expect(invalidate.mock.calls).toEqual([[{ queryKey: ['pins'] }], [{ queryKey: ['near'] }], [{ queryKey: ['my-social'] }]]);
  });

  it('clears the last message when the next action starts, and shows none for an action without one', async () => {
    const { container } = await open();
    await runAs('comment', async () => 'Posted.');
    await runAs('claim', forever);
    expect(noteShown(container)).toBeNull();
    const again = await open();
    await runAs('comment', async () => 'Posted.');
    await runAs('claim', async () => {});
    expect(noteShown(again.container)).toBeNull();
    expect(mockSeen.Comments.busy).toBeNull();
  });

  it('shows a failed action as an error in plain words and does not refresh', async () => {
    const { container, invalidate } = await open({ owner: true });
    await runAs('remove', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(noteShown(container)).toEqual(say('owner', 'No signal here, so that did not send. Try again in a moment.', true));
    expect(mockSeen.OwnerPanel.note).toEqual(say('owner', 'No signal here, so that did not send. Try again in a moment.', true));
    expect(mockSeen.Comments.busy).toBeNull();
    expect(detailCalls()).toHaveLength(1);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it.each([
    ['star', ['★ 3']],
    ['save', ['Save']],
    ['lit', ['Lit tonight']],
    ['dark', ["It's dark"]],
    ['photo', ['Add photos']],
    ['follow', ['Follow']],
    ['comment', []],
  ])('marks only the button of the %s action as busy', async (name, titles) => {
    const { container } = await open();
    await runAs(name, forever);
    expect(busyButtons(container)).toEqual(titles);
  });

  it.each([
    ['★ 3', toggleStar],
    ['Save', toggleSave],
    ['Follow', toggleFollowDisplay],
  ])('shows %s busy while its tap is sent, and ready again once it is done', async (title, send) => {
    let done = () => {};
    mocked(send).mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    const { container } = await open();
    await tap(btn(container, title));
    expect(busyButtons(container)).toEqual([title]);
    await act(async () => done());
    await wait();
    expect(busyButtons(container)).toEqual([]);
  });

  it('marks every report reason as busy while a report is sent', async () => {
    const { container } = await open();
    await tap(reportToggle(container)!);
    expect(busyButtons(container)).toEqual([]);
    await runAs('report', forever);
    expect(busyButtons(container)).toEqual(['This is my home, remove it', 'Not there any more', 'Wrong address', 'Offensive', 'Spam', 'Safety concern']);
  });

  it('lets a person with an email account post, and sends others to sign in', async () => {
    await open();
    expect(mockSeen.Comments.needEmail()).toBe(false);
    expect(mockSeen.ClaimListing.needEmail()).toBe(false);
    expect(push).not.toHaveBeenCalled();
    session.mockReturnValue(ANON);
    await open();
    expect(mockSeen.Comments.needEmail()).toBe(true);
    expect(push.mock.calls).toEqual([[LOGIN]]);
    session.mockReturnValue(null);
    await open();
    expect(mockSeen.ClaimListing.needEmail()).toBe(true);
    expect(push.mock.calls).toEqual([[LOGIN], [LOGIN]]);
  });

  it('stars the display as the visitor and refreshes', async () => {
    const { container } = await open();
    await tap(btn(container, '★ 3'));
    expect(mocked(toggleStar).mock.calls).toEqual([['d1', 'v1', false]]);
    expect(noteShown(container)).toBeNull();
    expect(detailCalls()).toHaveLength(2);
    expect(push).not.toHaveBeenCalled();
  });

  it('takes a star back', async () => {
    const { container } = await open({ liked: true });
    await tap(btn(container, '★ 3'));
    expect(mocked(toggleStar).mock.calls).toEqual([['d1', 'v1', true]]);
  });

  it('sends a visitor who cannot be signed in anonymously to sign in before a star', async () => {
    mocked(visitorSession).mockResolvedValue(null);
    const { container } = await open();
    await tap(btn(container, '★ 3'));
    expect(push.mock.calls).toEqual([[LOGIN]]);
    expect(toggleStar).not.toHaveBeenCalled();
    expect(noteShown(container)).toBeNull();
  });

  it('shows why a star failed, next to the actions', async () => {
    mocked(toggleStar).mockRejectedValue(new Error('Too many tries'));
    const { container } = await open();
    await tap(btn(container, '★ 3'));
    expect(noteShown(container)).toEqual(say('actions', 'Too many tries', true));
  });

  it.each([[false], [true]])('saves the display for an email account (already saved: %s)', async (saved) => {
    const { container } = await open({ saved });
    await tap(btn(container, saved ? 'Saved' : 'Save'));
    expect(mocked(toggleSave).mock.calls).toEqual([['d1', 'me', saved]]);
    expect(push).not.toHaveBeenCalled();
    expect(noteShown(container)).toBeNull();
  });

  it('sends an anonymous visitor to sign in before saving', async () => {
    session.mockReturnValue(ANON);
    const { container } = await open();
    await tap(btn(container, 'Save'));
    expect(push.mock.calls).toEqual([[LOGIN]]);
    expect(toggleSave).not.toHaveBeenCalled();
    expect(noteShown(container)).toBeNull();
  });

  it.each([[false], [true]])('follows the display for an email account (already following: %s)', async (following) => {
    const { container } = await open({ following });
    await tap(btn(container, following ? 'Following' : 'Follow'));
    expect(mocked(toggleFollowDisplay).mock.calls).toEqual([['d1', 'me', following]]);
    expect(push).not.toHaveBeenCalled();
  });

  it('sends an anonymous visitor to sign in before following', async () => {
    session.mockReturnValue(ANON);
    const { container } = await open();
    await tap(btn(container, 'Follow'));
    expect(push.mock.calls).toEqual([[LOGIN]]);
    expect(toggleFollowDisplay).not.toHaveBeenCalled();
  });

  it('shares the display by its link on this site', async () => {
    const { container } = await open({ slug: 'candy lane' });
    await tap(btn(container, 'Share'));
    expect(mocked(shareLink).mock.calls).toEqual([[{ title: 'Candy Lane', url: 'https://site.test/d/candy%20lane' }, { nav: 'this one' }]]);
    expect(noteShown(container)).toBeNull();
    expect(detailCalls()).toHaveLength(1);
  });

  it('says the link was copied where there is no share sheet', async () => {
    mocked(shareLink).mockResolvedValue('copied');
    const { container } = await open();
    await tap(btn(container, 'Share'));
    expect(noteShown(container)).toEqual(say('actions', 'Link copied. Paste it anywhere to share these lights.'));
  });

  it('shows the link when sharing fails', async () => {
    mocked(shareLink).mockRejectedValue(new Error('Could not share. The link is https://site.test/d/candy-lane'));
    const { container } = await open();
    await tap(btn(container, 'Share'));
    expect(noteShown(container)).toEqual(say('actions', 'Could not share. The link is https://site.test/d/candy-lane', true));
  });

  it('clears the last message when sharing starts', async () => {
    const { container } = await open();
    await runAs('comment', async () => 'Posted.');
    expect(noteShown(container)).toEqual(say('comment', 'Posted.'));
    await tap(btn(container, 'Share'));
    expect(noteShown(container)).toBeNull();
  });

  it.each([['Lit tonight', 'lit'], ["It's dark", 'dark']])('checks in with "%s" and thanks the visitor next to the check-in', async (title, state) => {
    mocked(sendCheckIn).mockResolvedValue(`Thanks for ${state}.`);
    const { container } = await open();
    await tap(btn(container, title));
    expect(mocked(sendCheckIn).mock.calls).toEqual([['d1', state]]);
    expect(noteShown(container)).toEqual(say('checkin', `Thanks for ${state}.`));
    expect(push).not.toHaveBeenCalled();
  });

  it('sends a visitor who cannot be signed in anonymously to sign in before a check-in', async () => {
    mocked(visitorSession).mockResolvedValue(null);
    const { container } = await open();
    await tap(btn(container, 'Lit tonight'));
    expect(push.mock.calls).toEqual([[LOGIN]]);
    expect(sendCheckIn).not.toHaveBeenCalled();
    expect(noteShown(container)).toBeNull();
  });

  it('adds the picked photos, up to six at full quality, and says they are reviewed', async () => {
    const assets = [{ uri: 'one.jpg' }, { uri: 'two.jpg' }];
    picker.mockResolvedValue({ canceled: false, assets });
    const { container } = await open();
    await tap(btn(container, 'Add photos'));
    expect(picker.mock.calls).toEqual([[{ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 6, quality: 1 }]]);
    expect(mocked(uploadPhoto).mock.calls).toEqual([['d1', assets[0]], ['d1', assets[1]]]);
    expect(noteShown(container)).toEqual(say('photo', 'Photos added. New accounts are reviewed before photos show to everyone.'));
  });

  it('adds nothing when the picker is closed', async () => {
    const { container } = await open();
    await tap(btn(container, 'Add photos'));
    expect(picker).toHaveBeenCalledTimes(1);
    expect(uploadPhoto).not.toHaveBeenCalled();
    expect(noteShown(container)).toBeNull();
  });

  it('sends an anonymous visitor to sign in before adding photos', async () => {
    session.mockReturnValue(ANON);
    const { container } = await open();
    await tap(btn(container, 'Add photos'));
    expect(push.mock.calls).toEqual([[LOGIN]]);
    expect(picker).not.toHaveBeenCalled();
  });

  it('closes the viewer, reports the photo and thanks the person next to the photos', async () => {
    const { container } = await open({ photos: PHOTOS });
    await tap(container.querySelector('[aria-label="Open photo 2 of 2 full screen"]')!);
    let finish = () => {};
    mocked(reportItem).mockReturnValue(new Promise<void>((done) => (finish = done)));
    await act(async () => mockSeen.PhotoViewer.onReport({ id: 'p2' }, 'spam'));
    expect(mockSeen.PhotoViewer.index).toBeNull();
    expect(mockSeen.Comments.busy).toBe('photo-report');
    await act(async () => finish());
    await wait();
    expect(mocked(reportItem).mock.calls).toEqual([['photo', 'p2', 'spam']]);
    expect(noteShown(container)).toEqual(say('photo', REVIEW));
  });

  it('closes the viewer and sends an anonymous visitor to sign in before a photo report', async () => {
    session.mockReturnValue(ANON);
    const { container } = await open({ photos: PHOTOS });
    await tap(container.querySelector('[aria-label="Open photo 1 of 2 full screen"]')!);
    await act(async () => mockSeen.PhotoViewer.onReport({ id: 'p1' }, 'spam'));
    await wait();
    expect(mockSeen.PhotoViewer.index).toBeNull();
    expect(push.mock.calls).toEqual([[LOGIN]]);
    expect(reportItem).not.toHaveBeenCalled();
    expect(noteShown(container)).toBeNull();
  });
});

describe('DisplayView report', () => {
  const REASONS = [
    ['my_home_remove', 'This is my home, remove it'],
    ['not_lit_up', 'Not there any more'],
    ['wrong_address', 'Wrong address'],
    ['offensive', 'Offensive'],
    ['spam', 'Spam'],
    ['safety', 'Safety concern'],
  ];
  const reportCalls = () => rpc.mock.calls.filter(([name]) => name === 'report');

  it('keeps the reasons closed behind an underlined button', async () => {
    const { container } = await open();
    const toggle = reportToggle(container)!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(look(toggle)).toBe(await probe(<Pressable accessibilityRole="button" aria-expanded={false} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }} />));
    expect(look(toggle.firstElementChild)).toBe(await probe(<Text style={[s.dim, { textDecorationLine: 'underline' }]} />));
    const report = column(container).lastElementChild!;
    expect(report.children).toHaveLength(2);
    expect(report.children[1].getAttribute('data-note')).toBe('report');
  });

  it('opens and closes the reasons for an email account', async () => {
    const { container } = await open();
    await tap(reportToggle(container)!);
    expect(reportToggle(container)!.getAttribute('aria-expanded')).toBe('true');
    const report = column(container).lastElementChild!;
    expect(report.children).toHaveLength(3);
    expect(look(report.children[1])).toBe(await probe(<View style={[s.card, { marginTop: 12 }]} />));
    expect([...report.children[1].children].map((el) => JSON.parse(el.getAttribute('data-props')!))).toEqual(REASONS.map(([, title]) => ({ title, ghost: true, busy: false })));
    expect(push).not.toHaveBeenCalled();
    await tap(reportToggle(container)!);
    expect(reportToggle(container)!.getAttribute('aria-expanded')).toBe('false');
    expect(report.children).toHaveLength(2);
  });

  it('sends an anonymous visitor to sign in before reporting', async () => {
    session.mockReturnValue(ANON);
    const { container } = await open();
    await tap(reportToggle(container)!);
    expect(push.mock.calls).toEqual([[LOGIN]]);
    expect(reportToggle(container)!.getAttribute('aria-expanded')).toBe('false');
    expect(column(container).lastElementChild!.children).toHaveLength(2);
  });

  it.each(REASONS)('reports the display as %s, closes the reasons and thanks the person', async (key, title) => {
    const { container } = await open();
    await tap(reportToggle(container)!);
    await tap(btn(container, title));
    expect(reportCalls()).toEqual([['report', { p_target_type: 'display', p_target_id: 'd1', p_reason: key }]]);
    expect(noteShown(container)).toEqual(say('report', REVIEW));
    expect(reportToggle(container)!.getAttribute('aria-expanded')).toBe('false');
    expect(column(container).lastElementChild!.children).toHaveLength(2);
  });

  it('says the listing is hidden when the report hid it, on the page that replaces it', async () => {
    const { container } = await open();
    await tap(reportToggle(container)!);
    reported = { data: true, error: null };
    detail = { data: null, error: null };
    await tap(btn(container, 'This is my home, remove it'));
    const root = container.firstElementChild!;
    expect(root.children[0].getAttribute('data-note')).toBe('report');
    expect(JSON.parse(root.children[0].textContent!)).toEqual(say('report', 'Done: the listing is hidden now.'));
    expect(root.children[1].textContent).toBe('This display is not available.Back to the map');
  });

  it('shows why a report failed and keeps the reasons open', async () => {
    const { container } = await open();
    await tap(reportToggle(container)!);
    reported = { data: null, error: { message: 'report limit reached' } };
    await tap(btn(container, 'Spam'));
    expect(noteShown(container)).toEqual(say('report', 'report limit reached', true));
    expect(reportToggle(container)!.getAttribute('aria-expanded')).toBe('true');
    expect(detailCalls()).toHaveLength(1);
  });
});
