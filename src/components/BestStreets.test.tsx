import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { Text, View } from 'react-native';

import { BestStreets, useMapStreets } from '@/components/BestStreets';
import type { Box } from '@/lib/mapView';
import type { NearStreet } from '@/lib/streets';
import { supabase } from '@/lib/supabase';
import { s } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

let mockConfigured = true;
jest.mock('@/lib/supabase', () => ({
  get configured() {
    return mockConfigured;
  },
  supabase: { rpc: jest.fn() },
}));

const rpc = supabase.rpc as jest.Mock;

const BOX: Box = { minLng: -94, minLat: 44, maxLng: -93, maxLat: 45 };
const BOX_ARGS = { min_lng: -94, min_lat: 44, max_lng: -93, max_lat: 45 };
const STREETS = [{ id: 1, name: 'Candy Lane' }];
const HALOS = [{ id: 'n-1', street: 'Candy Lane' }];
const ROWS: NearStreet[] = [
  { id: 7, name: 'Candy Lane', city: 'Edina', display_count: 5, lit_tonight: 2, glow_score: 9, lng: -93.3, lat: 44.9, meters: 2000 },
  { id: 8, name: null, city: 'Hopkins', display_count: 3, lit_tonight: 0, glow_score: 4, lng: -93.4, lat: 44.9, meters: 800 },
];
const FIVE_MINUTES = 5 * 60_000;
const CARD = 'rgb(20, 27, 51)';
const CLEAR = 'rgba(0, 0, 0, 0)';

let answers: Record<string, unknown>;

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object, As: typeof Text | typeof View = Text) {
  const { container } = await render(<As style={style} />);
  return sheet(container.firstElementChild!);
}

const wait = (ms = 0) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const calls = (name: string) => rpc.mock.calls.filter(([fn]) => fn === name);

async function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const out = await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  await wait();
  const keys = () => client.getQueryCache().getAll().map((query) => query.queryKey);
  return { ...out, client, keys, show: (next: ReactElement) => out.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>) };
}

function MapStreets({ box, zoom }: { box: Box | null; zoom: number }) {
  return <Text>{JSON.stringify(useMapStreets(box, zoom, 'halloween'))}</Text>;
}

const told = (container: Element) => JSON.parse(container.textContent!);

const box = (fill: string, line: string) =>
  `flex-direction: row; gap: 12px; align-items: center; padding: 8px 8px 8px 8px; min-height: 56px; border-top-left-radius: 12px; border-top-right-radius: 12px; border-bottom-right-radius: 12px; border-bottom-left-radius: 12px; background-color: ${fill}; border-top-width: 1px; border-right-width: 1px; border-bottom-width: 1px; border-left-width: 1px; border-top-color: ${line}; border-right-color: ${line}; border-bottom-color: ${line}; border-left-color: ${line};`;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockConfigured = true;
  answers = {
    hot_streets_in_bbox: { data: STREETS, error: null },
    light_neighborhoods_in_bbox: { data: HALOS, error: null },
    hot_streets_near: { data: ROWS, error: null },
  };
  rpc.mockImplementation(async (name: string) => answers[name]);
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

describe('useMapStreets', () => {
  it('loads the hot streets and the neighborhoods in view for the season, where both are drawn', async () => {
    const { container, keys } = await show(<MapStreets box={BOX} zoom={13} />);
    expect(rpc.mock.calls).toEqual([
      ['hot_streets_in_bbox', { ...BOX_ARGS, p_season: 'halloween' }],
      ['light_neighborhoods_in_bbox', { ...BOX_ARGS, p_season: 'halloween' }],
    ]);
    expect(told(container)).toEqual({ streets: STREETS, neighborhoods: HALOS, failed: false });
    expect(keys()).toEqual([['hot-streets', BOX, 'halloween'], ['neighborhoods', BOX, 'halloween']]);
  });

  it.each([
    [9.9, [], 'neither'],
    [10, ['light_neighborhoods_in_bbox'], 'only the neighborhoods'],
    [12.9, ['light_neighborhoods_in_bbox'], 'only the neighborhoods'],
    [13.9, ['hot_streets_in_bbox', 'light_neighborhoods_in_bbox'], 'both'],
    [14, ['hot_streets_in_bbox'], 'only the streets'],
  ])('at zoom %s loads %s (%s)', async (zoom, loaded) => {
    await show(<MapStreets box={BOX} zoom={zoom} />);
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(loaded);
  });

  it('loads nothing before the map knows its box', async () => {
    const { container, keys } = await show(<MapStreets box={null} zoom={13} />);
    expect(rpc).not.toHaveBeenCalled();
    expect(told(container)).toEqual({ failed: false });
    expect(keys()).toEqual([['hot-streets', null, 'halloween'], ['neighborhoods', null, 'halloween']]);
  });

  it('loads nothing when the app has no database', async () => {
    mockConfigured = false;
    await show(<MapStreets box={BOX} zoom={13} />);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('says it failed when only the streets fail', async () => {
    answers.hot_streets_in_bbox = { data: null, error: new Error('down') };
    const { container } = await show(<MapStreets box={BOX} zoom={13} />);
    expect(told(container)).toEqual({ neighborhoods: HALOS, failed: true });
  });

  it('says it failed when only the neighborhoods fail', async () => {
    answers.light_neighborhoods_in_bbox = { data: null, error: new Error('down') };
    const { container } = await show(<MapStreets box={BOX} zoom={13} />);
    expect(told(container)).toEqual({ streets: STREETS, failed: true });
  });

  it('keeps showing the last streets and neighborhoods while a moved map loads', async () => {
    const { container, show: showNext } = await show(<MapStreets box={BOX} zoom={13} />);
    answers.hot_streets_in_bbox = new Promise(() => {});
    answers.light_neighborhoods_in_bbox = new Promise(() => {});
    await showNext(<MapStreets box={{ ...BOX, maxLat: 46 }} zoom={13} />);
    await wait();
    expect(rpc).toHaveBeenCalledTimes(4);
    expect(told(container)).toEqual({ streets: STREETS, neighborhoods: HALOS, failed: false });
  });

  it('loads both again every five minutes', async () => {
    await show(<MapStreets box={BOX} zoom={13} />);
    await wait(FIVE_MINUTES - 1);
    expect(rpc).toHaveBeenCalledTimes(2);
    await wait(1);
    expect(calls('hot_streets_in_bbox')).toHaveLength(2);
    expect(calls('light_neighborhoods_in_bbox')).toHaveLength(2);
  });
});

describe('BestStreets', () => {
  const view = (onOpen = jest.fn()) => <BestStreets point={{ lng: -93.26512, lat: 44.97781 }} miles={3} season="halloween" near="near your home" onOpen={onOpen} />;

  it('asks for the five brightest streets within the distance of a point rounded to about 100 m', async () => {
    const { keys } = await show(view());
    expect(rpc.mock.calls).toEqual([['hot_streets_near', { p_lng: -93.265, p_lat: 44.978, p_miles: 3, p_season: 'halloween', p_limit: 5 }]]);
    expect(keys()).toEqual([['best-streets', { lng: -93.265, lat: 44.978 }, 3, 'halloween']]);
  });

  it('loads the list again every five minutes', async () => {
    await show(view());
    await wait(FIVE_MINUTES - 1);
    expect(rpc).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('shows nothing while it loads', async () => {
    answers.hot_streets_near = new Promise(() => {});
    const { container } = await show(view());
    expect(container.innerHTML).toBe('');
  });

  it('shows nothing when no street nearby is bright enough', async () => {
    answers.hot_streets_near = { data: [], error: null };
    const { container } = await show(view());
    expect(container.innerHTML).toBe('');
  });

  it('shows nothing and asks for nothing when the app has no database', async () => {
    mockConfigured = false;
    const { container } = await show(view());
    expect(container.innerHTML).toBe('');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('lists each street under a heading that names the place, as a button that shows it on the map', async () => {
    const onOpen = jest.fn();
    const { container } = await show(view(onOpen));
    const list = container.querySelector('[data-testid="best-streets"]')!;
    expect(container.firstElementChild).toBe(list);
    expect(list.getAttribute('style')).toBe('gap: 2px;');
    expect(list.children).toHaveLength(3);
    const heading = list.firstElementChild!;
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.getAttribute('aria-level')).toBe('3');
    expect(heading.textContent).toBe('Best streets near your home');
    expect(heading.getAttribute('style')).toBe('margin-top: 8px;');
    expect(sheet(heading)).toEqual(await probe(s.h2));
    const rows = [...list.querySelectorAll('[role="button"]')];
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual(['street-row-7', 'street-row-8']);
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Candy Lane, Edina · 1.2 mi · 5 displays · 2 lit tonight. Show on the map',
      'A street in Hopkins, Hopkins · 0.5 mi · 3 displays. Show on the map',
    ]);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await press(rows[1]);
    expect(onOpen.mock.calls).toEqual([[ROWS[1]]]);
  });

  it('draws each row with a glowing stroke, a bold name, and a gold line only when lights are on there tonight', async () => {
    const { container } = await show(view());
    const [lit, quiet] = [...container.querySelectorAll('[role="button"]')];
    expect(lit.children).toHaveLength(2);
    const [stroke, words] = [...lit.children];
    expect(stroke.getAttribute('style')).toBe('width: 56px; height: 40px; align-items: center; justify-content: center;');
    expect(stroke.firstElementChild!.getAttribute('style')).toBe(
      'width: 40px; height: 6px; border-top-left-radius: 3px; border-top-right-radius: 3px; border-bottom-right-radius: 3px; border-bottom-left-radius: 3px; background-color: rgb(255, 209, 102); box-shadow: 0 0 10px 3px #ffd16699;',
    );
    expect(words.getAttribute('style')).toBe('flex: 1 1 0%; gap: 2px;');
    const [name, line] = [...words.children];
    expect(name.textContent).toBe('Candy Lane');
    expect(name.getAttribute('style')).toBe('font-weight: 600;');
    expect(sheet(name)).toEqual(expect.arrayContaining([...(await probe(s.text)), 'r-whiteSpace-3s2u2q']));
    expect(line.textContent).toBe('Edina · 1.2 mi · 5 displays · 2 lit tonight');
    expect(line.getAttribute('style')).toBe('color: rgb(255, 209, 102);');
    expect(sheet(line)).toEqual(await probe([s.dim, { color: '#ffd166' }]));
    const quietWords = [...quiet.lastElementChild!.children];
    expect(quietWords.map((el) => el.textContent)).toEqual(['A street in Hopkins', 'Hopkins · 0.5 mi · 3 displays']);
    expect(quietWords[1].getAttribute('style')).toBeNull();
    expect(sheet(quietWords[1])).toEqual(await probe(s.dim));
  });

  it('has a clear box until the pointer is on it, then a card with a line around it', async () => {
    const { container } = await show(view());
    const row = container.querySelector('[role="button"]')!;
    expect(row.getAttribute('style')).toBe(box(CLEAR, CLEAR));
    await act(async () => void row.dispatchEvent(new MouseEvent('mouseenter')));
    expect(row.getAttribute('style')).toBe(box(CARD, 'rgb(39, 48, 79)'));
  });

  it('says so when the streets cannot be loaded, and loads them on Try again', async () => {
    answers.hot_streets_near = { data: null, error: new Error('down') };
    const { container } = await show(view());
    const list = container.querySelector('[data-testid="best-streets"]')!;
    expect(list.children).toHaveLength(2);
    expect(list.firstElementChild!.textContent).toBe('Best streets near your home');
    const row = list.lastElementChild!;
    expect(sheet(row)).toEqual(await probe([s.row, { justifyContent: 'space-between' }], View));
    expect(row.getAttribute('style')).toBe('justify-content: space-between;');
    expect(row.children).toHaveLength(2);
    const alert = row.firstElementChild!;
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toBe('Could not load the best streets.');
    expect(sheet(alert)).toEqual(await probe(s.error));
    const again = row.lastElementChild!;
    expect(again.getAttribute('role')).toBe('button');
    expect(again.textContent).toBe('Try again');
    expect(sheet(again)).toEqual(expect.arrayContaining(await probe([s.btn, s.btnGhost], View)));
    expect(sheet(again.firstElementChild!)).toEqual(await probe(s.btnGhostText));
    answers.hot_streets_near = { data: ROWS, error: null };
    await press(again);
    await wait();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelectorAll('[role="button"]')).toHaveLength(2);
  });
});
