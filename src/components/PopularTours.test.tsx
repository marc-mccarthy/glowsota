import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { Text } from 'react-native';

import { PopularTours, useMyTours, YourTours } from '@/components/PopularTours';
import { supabase, useSession } from '@/lib/supabase';
import { s } from '@/lib/theme';
import { cleanup, render } from '@/testing/web';

let mockConfigured = true;
jest.mock('@/lib/supabase', () => ({
  get configured() {
    return mockConfigured;
  },
  supabase: { from: jest.fn(), rpc: jest.fn() },
  useSession: jest.fn(),
  hasEmail: (session: { user: { is_anonymous: boolean } } | null | undefined) => !!session && !session.user.is_anonymous,
}));

const session = useSession as jest.Mock;
const from = supabase.from as jest.Mock;
const rpc = supabase.rpc as jest.Mock;
const select = jest.fn();
const eq = jest.fn();
const order = jest.fn();
const limit = jest.fn();

const EMAIL = { user: { id: 'me', is_anonymous: false } };
const MINE = [
  { id: 't-1', name: 'Edina lights', stops: [1, 2, 3] },
  { id: 't-2', name: 'One house', stops: [1] },
];
const POPULAR = [
  { id: 'p-1', name: 'Candy Lane loop', stops: 3, star_count: 4, handle: 'snowfamily', meters: 2000, is_demo: true },
  { id: 'p-2', name: 'Short one', stops: 1, star_count: 0, handle: 'user_0123456789ab', meters: 800, is_demo: false },
];

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object) {
  const { container } = await render(<Text style={style} />);
  return sheet(container.firstElementChild!);
}

const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function show(ui: ReactElement, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const out = await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  await tick();
  await tick();
  const keys = () => client.getQueryCache().getAll().map((query) => query.queryKey);
  return { ...out, client, keys };
}

type Tours = ReturnType<typeof useMyTours>;

const told = (q: Tours) => <Text>{JSON.stringify({ data: q.data ?? null, error: q.error ? q.error.message : null, status: q.fetchStatus })}</Text>;

function Mine() {
  return told(useMyTours());
}

function Switched({ enabled }: { enabled: boolean }) {
  return told(useMyTours(enabled));
}

const state = (container: Element) => JSON.parse(container.textContent!);

beforeEach(() => {
  jest.clearAllMocks();
  mockConfigured = true;
  session.mockReturnValue(EMAIL);
  from.mockReturnValue({ select });
  select.mockReturnValue({ eq });
  eq.mockReturnValue({ order });
  order.mockReturnValue({ limit });
  limit.mockResolvedValue({ data: MINE, error: null });
  rpc.mockResolvedValue({ data: POPULAR, error: null });
});

afterEach(cleanup);

describe('useMyTours', () => {
  it('loads the signed-in person’s 20 newest tours, kept under their own id', async () => {
    const { container, keys } = await show(<Mine />);
    expect(state(container)).toEqual({ data: MINE, error: null, status: 'idle' });
    expect(from.mock.calls).toEqual([['tours']]);
    expect(select.mock.calls).toEqual([['id, name, stops']]);
    expect(eq.mock.calls).toEqual([['created_by', 'me']]);
    expect(order.mock.calls).toEqual([['created_at', { ascending: false }]]);
    expect(limit.mock.calls).toEqual([[20]]);
    expect(keys()).toEqual([['my-tours', 'me']]);
  });

  it('fails with the database’s error', async () => {
    limit.mockResolvedValue({ data: null, error: new Error('permission denied') });
    const { container } = await show(<Mine />);
    expect(state(container)).toEqual({ data: null, error: 'permission denied', status: 'idle' });
  });

  it.each([
    ['signed out', null],
    ['still loading', undefined],
    ['an anonymous visitor', { user: { id: 'anon', is_anonymous: true } }],
  ])('asks for nothing for someone %s', async (_who, who) => {
    session.mockReturnValue(who);
    const { container, keys } = await show(<Mine />);
    expect(state(container)).toEqual({ data: null, error: null, status: 'idle' });
    expect(from).not.toHaveBeenCalled();
    expect(keys()).toEqual([['my-tours', null]]);
  });

  it('asks for nothing until it is switched on', async () => {
    const { container, rerender, client } = await show(<Switched enabled={false} />);
    expect(from).not.toHaveBeenCalled();
    expect(state(container).data).toBeNull();
    await rerender(<QueryClientProvider client={client}><Switched enabled /></QueryClientProvider>);
    await tick();
    expect(state(container).data).toEqual(MINE);
  });

  it('asks for nothing when the app has no database', async () => {
    mockConfigured = false;
    const { container } = await show(<Mine />);
    expect(from).not.toHaveBeenCalled();
    expect(state(container)).toEqual({ data: null, error: null, status: 'idle' });
  });
});

describe('YourTours', () => {
  it('lists each tour as a link to its page, with its stops', async () => {
    const { container } = await show(<YourTours />);
    const box = container.querySelector('[data-testid="your-tours"]')!;
    expect(container.firstElementChild).toBe(box);
    expect(box.getAttribute('style')).toBe('gap: 6px;');
    expect(box.children).toHaveLength(3);
    const heading = box.firstElementChild!;
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.textContent).toBe('Your tours');
    expect(heading.getAttribute('style')).toBe('font-weight: 700;');
    expect(sheet(heading)).toEqual(await probe(s.text));
    const links = [...box.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/tour/t-1', '/tour/t-2']);
    expect(links.map((a) => a.textContent)).toEqual(['Edina lights · 3 stops', 'One house · 1 stop']);
    expect(links[0].getAttribute('style')).toBe('min-height: 44px; padding-top: 6px; padding-bottom: 6px;');
    const [name, stops] = [...links[0].children];
    expect(name.textContent).toBe('Edina lights');
    expect(name.getAttribute('style')).toBe('font-weight: 600;');
    expect(sheet(name)).toEqual(expect.arrayContaining([...(await probe(s.text)), 'r-whiteSpace-3s2u2q']));
    expect(stops.textContent).toBe(' · 3 stops');
    expect(sheet(stops)).toEqual(expect.arrayContaining(await probe(s.dim)));
  });

  it('says so when the tours cannot be loaded', async () => {
    limit.mockResolvedValue({ data: null, error: new Error('down') });
    const { container } = await show(<YourTours />);
    expect(container.children).toHaveLength(1);
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Could not load your tours.');
    expect(sheet(alert)).toEqual(await probe(s.error));
  });

  it('shows nothing when the person has no tours', async () => {
    limit.mockResolvedValue({ data: [], error: null });
    const { container } = await show(<YourTours />);
    expect(container.innerHTML).toBe('');
  });

  it('shows nothing to someone signed out', async () => {
    session.mockReturnValue(null);
    const { container } = await show(<YourTours />);
    expect(container.innerHTML).toBe('');
    expect(from).not.toHaveBeenCalled();
  });
});

describe('PopularTours', () => {
  const NEAR = { lng: -93.26512, lat: 44.97781 };

  it('asks for the five most starred tours near a point rounded to about 100 m', async () => {
    const { keys } = await show(<PopularTours near={NEAR} season="halloween" />);
    expect(rpc.mock.calls).toEqual([['popular_tours', { p_lng: -93.265, p_lat: 44.978, p_season: 'halloween', p_limit: 5 }]]);
    expect(keys()).toEqual([['popular-tours', { lng: -93.265, lat: 44.978 }, 'halloween']]);
  });

  it('lists each tour as a link with its stops, stars, maker, distance and a sample mark', async () => {
    const { container } = await show(<PopularTours near={NEAR} season="christmas" />);
    const box = container.querySelector('[data-testid="popular-tours"]')!;
    expect(container.firstElementChild).toBe(box);
    expect(box.getAttribute('style')).toBe('gap: 6px;');
    const heading = box.firstElementChild!;
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.textContent).toBe('Or take a popular tour');
    expect(heading.getAttribute('style')).toBe('font-weight: 700;');
    expect(sheet(heading)).toEqual(await probe(s.text));
    const links = [...box.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/tour/p-1', '/tour/p-2']);
    expect(links[0].getAttribute('style')).toBe('min-height: 52px; padding-top: 6px; padding-bottom: 6px;');
    expect(links[0].firstElementChild!.getAttribute('style')).toBe('gap: 2px;');
    const [name, line] = [...links[0].firstElementChild!.children];
    expect(name.textContent).toBe('Candy Lane loop');
    expect(name.getAttribute('style')).toBe('font-weight: 600;');
    expect(sheet(name)).toEqual(expect.arrayContaining([...(await probe(s.text)), 'r-whiteSpace-3s2u2q']));
    expect(line.textContent).toBe('3 stops · ★ 4 · by snowfamily · 1.2 mi away · sample');
    expect(sheet(line)).toEqual(expect.arrayContaining(await probe(s.dim)));
    expect(links[1].textContent).toBe('Short one1 stop · ★ 0 · 0.5 mi away');
  });

  it('says so when the tours cannot be loaded', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('down') });
    const { container } = await show(<PopularTours near={NEAR} season="christmas" />);
    expect(container.children).toHaveLength(1);
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Could not load popular tours nearby.');
    expect(sheet(alert)).toEqual(await probe(s.error));
  });

  it('shows nothing until there are tours nearby', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { container } = await show(<PopularTours near={NEAR} season="christmas" />);
    expect(container.innerHTML).toBe('');
  });

  it('asks for nothing without a point to measure from', async () => {
    const { container, keys } = await show(<PopularTours near={null} season="christmas" />);
    expect(rpc).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe('');
    expect(keys()).toEqual([['popular-tours', null, 'christmas']]);
  });

  it('asks for nothing when the app has no database', async () => {
    mockConfigured = false;
    const { container } = await show(<PopularTours near={NEAR} season="christmas" />);
    expect(rpc).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe('');
  });

  it('keeps a loaded list for five minutes before asking again', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const first = await show(<PopularTours near={NEAR} season="christmas" />);
    first.unmount();
    now.mockReturnValue(1_000_000 + 5 * 60_000 - 1);
    const second = await show(<PopularTours near={NEAR} season="christmas" />, first.client);
    expect(rpc).toHaveBeenCalledTimes(1);
    second.unmount();
    now.mockReturnValue(1_000_000 + 5 * 60_000);
    await show(<PopularTours near={NEAR} season="christmas" />, first.client);
    expect(rpc).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });
});
