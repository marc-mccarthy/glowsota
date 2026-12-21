import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { Text, View } from 'react-native';

import { DisplayRow, MyLists } from '@/components/MyLists';
import { setBlocked } from '@/lib/social';
import { supabase, useSession } from '@/lib/supabase';
import { s } from '@/lib/theme';
import type { MySocial } from '@/lib/types';
import { cleanup, press, render } from '@/testing/web';

jest.mock('@/lib/supabase', () => ({
  configured: true,
  supabase: { rpc: jest.fn() },
  useSession: jest.fn(),
  photoUrl: (path: string) => `https://cdn.test/${path}`,
}));
jest.mock('@/lib/social', () => ({ ...jest.requireActual('@/lib/social'), setBlocked: jest.fn() }));

const rpc = supabase.rpc as jest.Mock;
const block = setBlocked as jest.Mock;

const SOCIAL: MySocial = {
  saved: [
    { slug: 'candy-lane', title: 'Candy Lane', city: 'Edina', thumb: 'a.jpg', lit_state: 'lit' },
    { slug: 'dark-house', title: 'Dark House', city: 'Hopkins', thumb: null, lit_state: 'dark' },
  ],
  following: [{ slug: 'quiet-one', title: 'Quiet One', city: 'Eagan', thumb: null, lit_state: 'unknown' }],
  people: [{ id: 'p-1', handle: 'snow fam' }, { id: 'p-2', handle: 'user_0123456789ab' }],
  blocked: [{ id: 'b-1', handle: 'grinch' }, { id: 'b-2', handle: 'user_ba9876543210' }],
};
const NOTHING: MySocial = { saved: [], following: [], people: [], blocked: [] };

let answers: Record<string, unknown>;

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object, As: typeof Text | typeof View = Text) {
  const { container } = await render(<As style={style} />);
  return sheet(container.firstElementChild!);
}

const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const calls = (name: string) => rpc.mock.calls.filter(([fn]) => fn === name).length;

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const out = await render(<QueryClientProvider client={client}><MyLists userId="me" /></QueryClientProvider>);
  await tick();
  await tick();
  const root = () => out.container.firstElementChild!;
  const section = (title: string) => [...root().children].find((el) => el.firstElementChild?.textContent === title)!;
  const body = (title: string) => [...section(title).children].slice(1);
  const home = () => out.container.querySelector<HTMLElement>('[data-testid="my-home"]')!;
  const named = (name: string) => [...out.container.querySelectorAll('[role="button"]')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
  const alerts = () => [...out.container.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
  return { ...out, client, invalidate, root, section, body, home, named, alerts };
}

beforeEach(() => {
  jest.clearAllMocks();
  (useSession as jest.Mock).mockReturnValue({ user: { id: 'me', is_anonymous: false } });
  answers = { my_social: { data: SOCIAL, error: null }, my_home: { data: [], error: null }, clear_home: { error: null } };
  rpc.mockImplementation(async (name: string) => answers[name]);
  block.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe('DisplayRow in a profile list', () => {
  it('links to the display with its photo, title and line', async () => {
    const { container } = await render(<DisplayRow d={{ slug: 'candy lane/1', title: 'Candy Lane', thumb: 'a.jpg' }} line="Edina · Lit tonight" />);
    const link = container.querySelector('a')!;
    expect(container.firstElementChild).toBe(link);
    expect(link.getAttribute('href')).toBe('/d/candy%20lane%2F1');
    expect(link.getAttribute('style')).toBe('min-height: 44px; padding-top: 4px; padding-bottom: 4px;');
    const row = link.firstElementChild!;
    expect(sheet(row)).toEqual(expect.arrayContaining(await probe([s.row, { flexWrap: 'nowrap' }], View)));
    expect(row.getAttribute('style')).toBe('flex-wrap: nowrap;');
    const img = row.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://cdn.test/a.jpg');
    expect(img.getAttribute('alt')).toBe('Photo of Candy Lane');
    expect(row.firstElementChild!.getAttribute('style')).toBe(
      'overflow-x: hidden; overflow-y: hidden; width: 48px; height: 48px; border-top-left-radius: 8px; border-top-right-radius: 8px; border-bottom-right-radius: 8px; border-bottom-left-radius: 8px;',
    );
    const words = row.lastElementChild!;
    expect(row.children).toHaveLength(2);
    expect(words.getAttribute('style')).toBe('flex: 1 1 0%;');
    const [title, line] = [...words.children];
    expect(title.textContent).toBe('Candy Lane');
    expect(title.getAttribute('style')).toBe('font-weight: 600;');
    expect(sheet(title)).toEqual(expect.arrayContaining([...(await probe(s.text)), 'r-whiteSpace-3s2u2q']));
    expect(line.textContent).toBe('Edina · Lit tonight');
    expect(sheet(line)).toEqual(expect.arrayContaining([...(await probe(s.dim)), 'r-whiteSpace-3s2u2q']));
  });

  it('shows a plain tile when the display has no photo', async () => {
    const { container } = await render(<DisplayRow d={{ slug: 'x', title: 'X', thumb: null }} line="l" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a')!.firstElementChild!.firstElementChild!.getAttribute('style')).toBe(
      'width: 48px; height: 48px; border-top-left-radius: 8px; border-top-right-radius: 8px; border-bottom-right-radius: 8px; border-bottom-left-radius: 8px; background-color: rgb(39, 48, 79);',
    );
  });
});

describe('MyLists', () => {
  it('shows only a gold spinner while the lists load', async () => {
    answers.my_social = new Promise(() => {});
    const { container, client } = await show();
    expect(container.children).toHaveLength(1);
    expect(container.firstElementChild!.getAttribute('role')).toBe('progressbar');
    expect(container.querySelector('circle')!.getAttribute('style')).toContain('stroke: #ffd166');
    expect(rpc.mock.calls).toEqual(expect.arrayContaining([['my_social']]));
    expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual(expect.arrayContaining([['my-social', 'me'], ['home', 'me']]));
  });

  it('says so when the lists cannot be loaded, and loads them on Try again', async () => {
    answers.my_social = { data: null, error: new Error('down') };
    const { root, alerts, named, section } = await show();
    expect(root().getAttribute('style')).toBe('gap: 8px;');
    expect(root().children).toHaveLength(2);
    expect(alerts()).toEqual(['Could not load your saves and follows.']);
    expect(sheet(root().firstElementChild!)).toEqual(await probe(s.error));
    expect(sheet(named('Try again'))).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    answers.my_social = { data: SOCIAL, error: null };
    await press(named('Try again'));
    await tick();
    expect(calls('my_social')).toBe(2);
    expect(section('Saved')).toBeDefined();
    expect(alerts()).toEqual([]);
  });

  it('shows the same message when the database answers with nothing', async () => {
    answers.my_social = { data: null, error: null };
    const { alerts } = await show();
    expect(alerts()).toEqual(['Could not load your saves and follows.']);
  });

  it('shows the message, not old lists, when a later load fails', async () => {
    const { alerts, client, section } = await show();
    expect(section('Saved')).toBeDefined();
    answers.my_social = { data: null, error: new Error('down') };
    await act(async () => void (await client.refetchQueries({ queryKey: ['my-social'] })));
    await tick();
    expect(alerts()).toEqual(['Could not load your saves and follows.']);
  });

  it('shows five sections in order, each with a heading', async () => {
    const { root } = await show();
    expect(root().getAttribute('style')).toBe('gap: 20px;');
    expect([...root().children].map((el) => el.firstElementChild!.textContent)).toEqual(['Saved', 'Displays you follow', 'Neighbors you follow', 'Home', 'People you blocked']);
    expect([...root().children].map((el) => el.getAttribute('style'))).toEqual(Array(5).fill('gap: 6px;'));
    const heading = root().firstElementChild!.firstElementChild!;
    expect(heading.getAttribute('role')).toBe('heading');
    expect(sheet(heading)).toEqual(await probe(s.h2));
  });

  it('lists saved and followed displays with their city and tonight’s state', async () => {
    const { body } = await show();
    expect(body('Saved').map((a) => [a.getAttribute('href'), a.textContent])).toEqual([
      ['/d/candy-lane', 'Candy LaneEdina · Lit tonight'],
      ['/d/dark-house', 'Dark HouseHopkins · Reported dark tonight'],
    ]);
    expect(body('Displays you follow').map((a) => [a.getAttribute('href'), a.textContent])).toEqual([['/d/quiet-one', 'Quiet OneEagan · No check-in tonight']]);
  });

  it('links each followed neighbor to their profile, by the name they show', async () => {
    const { body } = await show();
    const links = body('Neighbors you follow');
    expect(links.map((a) => [a.getAttribute('href'), a.textContent])).toEqual([['/u/snow%20fam', 'snow fam'], ['/u/user_0123456789ab', 'A neighbor']]);
    expect(links[0].getAttribute('style')).toBe('font-weight: 600; min-height: 44px; padding-top: 10px; padding-bottom: 10px;');
    expect(sheet(links[0])).toEqual(expect.arrayContaining(await probe(s.text)));
  });

  it('says what belongs in each empty section', async () => {
    answers.my_social = { data: NOTHING, error: null };
    const { body, alerts } = await show();
    expect(body('Saved').map((el) => el.textContent)).toEqual(['Nothing saved yet. Tap Save on a display to keep it here.']);
    expect(body('Displays you follow').map((el) => el.textContent)).toEqual(['Follow a display to keep up with it here.']);
    expect(body('Neighbors you follow').map((el) => el.textContent)).toEqual(['Follow a neighbor from their profile to see their lights here.']);
    expect(body('People you blocked').map((el) => el.textContent)).toEqual(['You have not blocked anyone.']);
    expect(sheet(body('Saved')[0])).toEqual(await probe(s.dim));
    expect(alerts()).toEqual([]);
  });

  it('says no home is saved, with an empty status region', async () => {
    const { body, home } = await show();
    expect(body('Home')).toEqual([home()]);
    expect(home().getAttribute('tabindex')).toBe('-1');
    expect(home().getAttribute('style')).toBe('gap: 4px;');
    expect(home().children).toHaveLength(2);
    expect(home().firstElementChild!.textContent).toBe('No home saved. On the map, choose From: Home to save it.');
    expect(sheet(home().firstElementChild!)).toEqual(await probe(s.dim));
    expect(home().lastElementChild!.getAttribute('role')).toBe('status');
    expect(home().lastElementChild!.innerHTML).toBe('');
  });

  it('shows a gold spinner while the home loads', async () => {
    answers.my_home = new Promise(() => {});
    const { home } = await show();
    expect(home().children).toHaveLength(2);
    expect(home().firstElementChild!.getAttribute('role')).toBe('progressbar');
    expect(home().querySelector('circle')!.getAttribute('style')).toContain('stroke: #ffd166');
  });

  it('says so when the home cannot be loaded', async () => {
    answers.my_home = { data: null, error: new Error('down') };
    const { home, alerts } = await show();
    expect(alerts()).toEqual(['Could not load your home.']);
    expect(home().children).toHaveLength(2);
    expect(sheet(home().firstElementChild!)).toEqual(await probe(s.error));
  });

  it('says a saved home is private and offers to remove it', async () => {
    answers.my_home = { data: [{ lng: -93, lat: 45 }], error: null };
    const { home, named } = await show();
    const box = home().firstElementChild!;
    expect(box.getAttribute('style')).toBe('gap: 4px;');
    expect(box.children).toHaveLength(2);
    expect(box.firstElementChild!.textContent).toBe('Your home is saved. Only you can see it.');
    expect(sheet(box.firstElementChild!)).toEqual(await probe(s.text));
    expect(named('Remove my home')).toBeDefined();
    expect(home().lastElementChild!.innerHTML).toBe('');
  });

  it('removes the home, says so in the status region and moves focus there', async () => {
    answers.my_home = { data: [{ lng: -93, lat: 45 }], error: null };
    const { home, named, client } = await show();
    answers.my_home = { data: [], error: null };
    await press(named('Remove my home'));
    await tick();
    await tick();
    expect(calls('clear_home')).toBe(1);
    expect(home().firstElementChild!.textContent).toBe('No home saved. On the map, choose From: Home to save it.');
    const status = home().lastElementChild!;
    expect(status.textContent).toBe('Removed your home.');
    expect(sheet(status.firstElementChild!)).toEqual(await probe(s.dim));
    expect(document.activeElement).toBe(home());

    answers.my_home = { data: [{ lng: -93, lat: 45 }], error: null };
    await act(async () => void (await client.refetchQueries({ queryKey: ['home'] })));
    await tick();
    expect(home().lastElementChild!.innerHTML).toBe('');
  });

  it('lists blocked people by the name they show, each with its own Unblock button', async () => {
    const { body } = await show();
    const rows = body('People you blocked');
    expect(rows.map((row) => row.firstElementChild!.textContent)).toEqual(['grinch', 'A neighbor']);
    expect(rows.map((row) => row.lastElementChild!.getAttribute('aria-label'))).toEqual(['Unblock grinch', 'Unblock A neighbor']);
    expect(rows.map((row) => row.lastElementChild!.textContent)).toEqual(['Unblock', 'Unblock']);
    expect(rows.map((row) => row.lastElementChild!.getAttribute('aria-busy'))).toEqual(['false', 'false']);
    expect(sheet(rows[0])).toEqual(await probe([s.row, { justifyContent: 'space-between' }], View));
    expect(rows[0].getAttribute('style')).toBe('justify-content: space-between;');
    expect(sheet(rows[0].firstElementChild!)).toEqual(await probe(s.text));
    expect(sheet(rows[0].lastElementChild!)).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
  });

  it('unblocks a person, shows which button is busy, then loads everything again', async () => {
    let finish: () => void = () => {};
    block.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const { named, invalidate, alerts } = await show();
    await press(named('Unblock grinch'));
    expect(block.mock.calls).toEqual([['b-1', 'me', false]]);
    expect(named('Unblock grinch').getAttribute('aria-busy')).toBe('true');
    expect(named('Unblock A neighbor').getAttribute('aria-busy')).toBe('false');
    expect(invalidate).not.toHaveBeenCalled();
    finish();
    await tick();
    await tick();
    expect(invalidate.mock.calls).toEqual([[]]);
    expect(calls('my_social')).toBe(2);
    expect(named('Unblock grinch').getAttribute('aria-busy')).toBe('false');
    expect(alerts()).toEqual([]);
  });

  it('says who could not be unblocked, last on the page, and clears it on the next try', async () => {
    block.mockRejectedValue(new Error('down'));
    const { named, alerts, root, invalidate } = await show();
    await press(named('Unblock A neighbor'));
    expect(alerts()).toEqual(['Could not unblock A neighbor. Try again.']);
    expect(root().lastElementChild!.getAttribute('role')).toBe('alert');
    expect(sheet(root().lastElementChild!)).toEqual(await probe(s.error));
    expect(root().children).toHaveLength(6);
    expect(named('Unblock A neighbor').getAttribute('aria-busy')).toBe('false');
    expect(invalidate).not.toHaveBeenCalled();

    block.mockReturnValue(new Promise(() => {}));
    await press(named('Unblock grinch'));
    expect(alerts()).toEqual([]);
  });
});
