import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { type StyleProp, Text, type TextStyle, View, type ViewStyle } from 'react-native';

import { Button } from '@/components/Button';
import { useStartDrive } from '@/components/DriveMode';
import { usePlan } from '@/components/RoutePlanner';
import { TonightCard, TonightHidden, useTonightHidden } from '@/components/TonightCard';
import { useAnnounce } from '@/lib/announce';
import type { PlannedRoute } from '@/lib/route';
import { c, s } from '@/lib/theme';
import { nightOf, tonightRequest } from '@/lib/tonight';
import { weather } from '@/lib/weather';
import { cleanup, press, render } from '@/testing/web';

const mockNow = new Date(2026, 11, 21, 19, 23);
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() } }));
jest.mock('@/components/RoutePlanner', () => ({ usePlan: jest.fn() }));
jest.mock('@/components/DriveMode', () => ({ useStartDrive: jest.fn() }));
jest.mock('@/lib/weather', () => ({ weather: { windChill: jest.fn() } }));
jest.mock('@/lib/clock', () => ({ useNow: () => mockNow }));
jest.mock('@/lib/announce', () => ({ useAnnounce: jest.fn() }));

const plan = usePlan as jest.Mock;
const announce = useAnnounce as jest.Mock;
const windChill = weather.windChill as jest.Mock;
const storage = AsyncStorage as unknown as { getItem: jest.Mock; setItem: jest.Mock; removeItem: jest.Mock };
const startDrive = jest.fn();

const START = { lng: -93.26512, lat: 44.97781 };
const ROUNDED = { lng: -93.265, lat: 44.978 };
const STOPS = [{ id: 'a', title: 'Candy Lane' }, { id: 'b', title: 'Glow House' }] as unknown as PlannedRoute['stops'];
const ROUTE = { stops: STOPS, seconds: 3120, meters: 20000, displays: 28, lit: 20, estimated: false } as PlannedRoute;
const NO_STOPS = { ...ROUTE, stops: [], displays: 0 } as PlannedRoute;
const LINE = '52-minute drive · 28 displays · home by 8:15 pm';
const EMPTY = 'Nothing confirmed lit near you yet tonight.';
const SMALL_TARGET = 'min-height: 44px; min-width: 44px; justify-content: center; align-items: flex-end;';

const answer = (over: object = {}) => ({ isError: false, isFetching: false, data: undefined, refetch: jest.fn(), ...over });
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

// React Query hands its answers over on a timer, so a resolved promise alone is not enough.
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));

const look = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-')).sort();

/** Whether the element is drawn exactly as a plain element with this style would be. */
async function expectStyle(el: Element, style: StyleProp<ViewStyle & TextStyle>, text = false) {
  const { container } = await render(text ? <Text style={style}>x</Text> : <View style={style} />);
  const probe = container.firstElementChild!;
  expect(look(el)).toEqual(look(probe));
  expect(el.getAttribute('style')).toBe(probe.getAttribute('style'));
}

async function expectButton(el: Element, same: ReactElement) {
  const { container } = await render(same);
  expect(el.outerHTML).toBe(container.innerHTML);
}

type CardProps = Partial<Parameters<typeof TonightCard>[0]>;

async function card(props: CardProps = {}, client = newClient()) {
  const onOpen = jest.fn();
  const onHide = jest.fn();
  const ui = (more: CardProps = {}) => (
    <QueryClientProvider client={client}>
      <TonightCard start={START} located season="christmas" onOpen={onOpen} onHide={onHide} {...props} {...more} />
    </QueryClientProvider>
  );
  const view = await render(ui());
  await settle();
  const root = view.container.querySelector('[data-testid="tonight-card"]') as HTMLElement;
  const find = (selector: string) => root.querySelector(selector) as HTMLElement | null;
  return { ...view, root, find, onOpen, onHide, client, again: (more: CardProps = {}) => view.rerender(ui(more)), status: () => find('[role="status"]')! };
}

beforeEach(() => {
  jest.clearAllMocks();
  plan.mockReturnValue(answer());
  windChill.mockResolvedValue(20);
  (useStartDrive as jest.Mock).mockReturnValue(startDrive);
  storage.getItem.mockResolvedValue(null);
  storage.setItem.mockResolvedValue(undefined);
  storage.removeItem.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('useTonightHidden', () => {
  let hook: ReturnType<typeof useTonightHidden>;
  function Probe() {
    hook = useTonightHidden();
    return null;
  }
  const tonight = nightOf(new Date());

  async function mount(client = newClient()) {
    await render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
    await settle();
    return client;
  }

  it('does not know yet while the device has not answered', async () => {
    storage.getItem.mockReturnValue(new Promise(() => {}));
    await mount();
    expect(hook.hidden).toBeUndefined();
    expect(hook.justHidden).toBe(false);
    expect(storage.getItem).toHaveBeenCalledWith('tonight-hidden');
  });

  it('is hidden when the card was hidden for this night', async () => {
    storage.getItem.mockResolvedValue(tonight);
    const client = await mount();
    expect(hook.hidden).toBe(true);
    expect(hook.justHidden).toBe(false);
    expect(client.getQueryData(['tonight-hidden'])).toBe(tonight);
  });

  it('shows the card again the night after it was hidden', async () => {
    storage.getItem.mockResolvedValue('2020-12-24');
    await mount();
    expect(hook.hidden).toBe(false);
  });

  it('shows the card when nothing was kept', async () => {
    await mount();
    expect(hook.hidden).toBe(false);
  });

  it('shows the card on a device that cannot answer', async () => {
    storage.getItem.mockRejectedValue(new Error('no storage'));
    await mount();
    expect(hook.hidden).toBe(false);
  });

  it('hides the card for tonight at once and keeps that on the device', async () => {
    const client = await mount();
    await act(async () => hook.hide());
    expect(hook.hidden).toBe(true);
    expect(hook.justHidden).toBe(true);
    expect(client.getQueryData(['tonight-hidden'])).toBe(tonight);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(storage.setItem).toHaveBeenCalledWith('tonight-hidden', tonight);
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it('shows the card again on undo and forgets the kept night', async () => {
    storage.getItem.mockResolvedValue(tonight);
    const client = await mount();
    await act(async () => hook.hide());
    await act(async () => hook.show());
    expect(hook.hidden).toBe(false);
    expect(hook.justHidden).toBe(false);
    expect(client.getQueryData(['tonight-hidden'])).toBeNull();
    expect(storage.removeItem).toHaveBeenCalledTimes(1);
    expect(storage.removeItem).toHaveBeenCalledWith('tonight-hidden');
  });

  it('still hides the card when the device cannot keep it, and logs why', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('disk full');
    storage.setItem.mockRejectedValue(failure);
    await mount();
    await act(async () => hook.hide());
    await settle();
    expect(hook.hidden).toBe(true);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('Could not keep the Tonight card hidden', failure);
  });

  it('still shows the card when the device cannot forget it, and logs why', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('disk gone');
    storage.removeItem.mockRejectedValue(failure);
    await mount();
    await act(async () => hook.show());
    await settle();
    expect(hook.hidden).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('Could not show the Tonight card again', failure);
  });
});

describe('TonightHidden', () => {
  it('says the card is hidden and puts focus on Undo', async () => {
    const onUndo = jest.fn();
    const { container } = await render(<TonightHidden onUndo={onUndo} />);
    const row = container.querySelector('[data-testid="tonight-hidden"]')!;
    expect(row).toBe(container.firstElementChild);
    expect(row.textContent).toBe('Hidden until tomorrow.Undo');
    const undo = row.querySelector('[role="button"]') as HTMLElement;
    expect(undo.getAttribute('aria-label')).toBe('Undo: show Tonight again');
    expect(undo.textContent).toBe('Undo');
    expect(document.activeElement).toBe(undo);
    expect(undo.getAttribute('style')).toBe(SMALL_TARGET);
    await expectStyle(row, [s.row, { flexWrap: 'nowrap', justifyContent: 'space-between' }]);
    await expectStyle(row.firstElementChild!, s.dim, true);
    await expectStyle(undo.firstElementChild!, [s.dim, { textDecorationLine: 'underline' }], true);
    await press(undo);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});

describe('TonightCard', () => {
  it('is a region named Tonight with a heading and a way to hide it', async () => {
    const { root, find, onHide } = await card();
    expect(root.getAttribute('role')).toBe('region');
    expect(root.getAttribute('aria-label')).toBe('Tonight');
    await expectStyle(root, [s.card, { gap: 8 }]);
    const header = root.firstElementChild!;
    await expectStyle(header, [s.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]);
    const heading = find('[role="heading"]')!;
    expect(heading.textContent).toBe('Tonight');
    expect(heading.parentElement).toBe(header);
    await expectStyle(heading, s.h2, true);
    const hide = find('[aria-label="Not tonight: hide this until tomorrow"]')!;
    expect(hide.getAttribute('role')).toBe('button');
    expect(hide.textContent).toBe('Not tonight');
    expect(hide.getAttribute('style')).toBe(SMALL_TARGET);
    await expectStyle(hide.firstElementChild!, [s.dim, { textDecorationLine: 'underline' }], true);
    await press(hide);
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('plans a 5-mile round trip from the rounded start for the map\'s season', async () => {
    await card({ season: 'halloween' });
    expect(plan).toHaveBeenLastCalledWith(tonightRequest(START, true, 5), 'halloween');
    expect(plan.mock.lastCall[0]).toMatchObject({ where: 'me', start: ROUNDED, finish: ROUNDED });
  });

  it('plans from the map center when location is refused', async () => {
    await card({ located: false });
    expect(plan).toHaveBeenLastCalledWith(tonightRequest(START, false, 5), 'christmas');
    expect(plan.mock.lastCall[0].where).toBe('place');
  });

  it('shows it is looking while the route is planned, and reads nothing out yet', async () => {
    const { root, status, find } = await card();
    expect(status().getAttribute('aria-live')).toBe('polite');
    expect(status().textContent).toBe("Finding tonight's lights…");
    const row = status().firstElementChild!;
    await expectStyle(row, s.row);
    const rings = [...row.querySelectorAll('[role="progressbar"] circle')] as unknown as HTMLElement[];
    expect(rings.map((ring) => ring.style.stroke)).toEqual([c.glow, c.glow]);
    await expectStyle(row.lastElementChild!, s.dim, true);
    expect(root.lastElementChild).toBe(status());
    expect(find('[data-testid="tonight-line"]')).toBeNull();
    expect(root.querySelectorAll('[role="button"]')).toHaveLength(1);
    expect(announce).toHaveBeenLastCalledWith(null, undefined);
  });

  it('shows the route in one line with Go and Change, and reads the line out', async () => {
    plan.mockReturnValue(answer({ data: ROUTE }));
    const { root, status, find } = await card();
    const line = find('[data-testid="tonight-line"]')!;
    expect(line.textContent).toBe(LINE);
    expect(status().textContent).toBe(LINE);
    expect(line.parentElement).toBe(status());
    await expectStyle(line, s.text, true);
    expect(announce).toHaveBeenLastCalledWith(LINE, ROUTE);
    const actions = root.lastElementChild!;
    await expectStyle(actions, [s.row, { flexWrap: 'nowrap' }]);
    expect(actions.children).toHaveLength(2);
    await expectButton(actions.children[0], <Button title="Go" label="Go: start tonight's drive" style={{ flex: 1 }} busy={false} />);
    await expectButton(actions.children[1], <Button title="Change" label="Change tonight's route" ghost style={{ flex: 1 }} />);
    expect(find('[role="alert"]')).toBeNull();
  });

  it('says "back by" when the route starts at the map center', async () => {
    plan.mockReturnValue(answer({ data: ROUTE }));
    const { find } = await card({ located: false });
    expect(find('[data-testid="tonight-line"]')!.textContent).toBe('52-minute drive · 28 displays · back by 8:15 pm');
  });

  it('starts the drive past the route\'s stops, back to the start, when Go is pressed', async () => {
    plan.mockReturnValue(answer({ data: ROUTE }));
    const { find } = await card();
    await press(find('[aria-label="Go: start tonight\'s drive"]')!);
    expect(startDrive).toHaveBeenCalledTimes(1);
    expect(startDrive).toHaveBeenCalledWith({ stops: STOPS, travel: 'drive', start: ROUNDED, finish: ROUNDED, at: 0, passenger: null });
  });

  it('holds Go while a changed route is still being planned', async () => {
    plan.mockReturnValue(answer({ data: ROUTE, isFetching: true }));
    const { find } = await card();
    const go = find('[aria-label="Go: start tonight\'s drive"]')!;
    expect(go.getAttribute('aria-busy')).toBe('true');
    await press(go);
    expect(startDrive).not.toHaveBeenCalled();
    expect(find('[aria-label="Change tonight\'s route"]')!.getAttribute('aria-busy')).toBeNull();
  });

  it('opens the planner with the card\'s settings when Change is pressed', async () => {
    plan.mockReturnValue(answer({ data: ROUTE }));
    const { find, onOpen } = await card();
    await press(find('[aria-label="Change tonight\'s route"]')!);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith({
      settings: { where: 'me', goal: 'lights', minutes: 60, travel: 'drive', miles: 5, detour: 1 },
      place: null,
      tonight: true,
      driveOnly: false,
    });
  });

  it('opens the planner at the map center, for driving only on a cold night, when location is refused', async () => {
    windChill.mockResolvedValue(-20);
    plan.mockReturnValue(answer({ data: ROUTE }));
    const { find, onOpen } = await card({ located: false });
    await press(find('[aria-label="Change tonight\'s route"]')!);
    expect(onOpen).toHaveBeenCalledWith({
      settings: { where: 'place', goal: 'lights', minutes: 60, travel: 'drive', miles: 5, detour: 1 },
      place: { ...ROUNDED, label: 'The map center' },
      tonight: true,
      driveOnly: true,
    });
  });

  it('says nothing is lit near and offers to look 10 miles out', async () => {
    plan.mockReturnValue(answer({ data: NO_STOPS }));
    const { root, status, find } = await card();
    expect(status().textContent).toBe(EMPTY);
    await expectStyle(status().firstElementChild!, s.text, true);
    expect(find('[data-testid="tonight-line"]')).toBeNull();
    expect(announce).toHaveBeenLastCalledWith(EMPTY, NO_STOPS);
    const wider = root.lastElementChild!;
    await expectButton(wider, <Button title="Look 10 miles out" ghost style={{ alignSelf: 'flex-start' }} busy={false} />);
    expect(root.querySelectorAll('[role="button"]')).toHaveLength(2);
  });

  it('plans 10 miles out when asked, and offers no wider search after that', async () => {
    plan.mockReturnValue(answer({ data: NO_STOPS }));
    const { root, status, find, onOpen, again } = await card();
    await press(root.lastElementChild!);
    expect(plan).toHaveBeenLastCalledWith(tonightRequest(START, true, 10), 'christmas');
    expect(plan.mock.lastCall[0].meters).toBeGreaterThan(16000);
    expect(status().textContent).toBe(EMPTY);
    expect(root.lastElementChild).toBe(status());
    expect(root.querySelectorAll('[role="button"]')).toHaveLength(1);

    plan.mockReturnValue(answer({ data: ROUTE }));
    await again();
    await press(find('[aria-label="Change tonight\'s route"]')!);
    expect(onOpen.mock.lastCall[0].settings.miles).toBe(10);
  });

  it('shows the wider search as busy while it is planned', async () => {
    plan.mockReturnValue(answer({ data: NO_STOPS, isFetching: true }));
    const { root } = await card();
    const wider = root.lastElementChild!;
    expect(wider.getAttribute('aria-busy')).toBe('true');
    expect(wider.getAttribute('aria-label')).toBe('Look 10 miles out');
    plan.mockClear();
    await press(wider);
    expect(plan).not.toHaveBeenCalled();
  });

  it('says the route could not be planned and tries again when asked', async () => {
    const refetch = jest.fn();
    plan.mockReturnValue(answer({ isError: true, refetch }));
    const { root, status, find } = await card();
    const alert = find('[role="alert"]')!;
    expect(alert.textContent).toBe("Could not plan tonight's route.");
    await expectStyle(alert, [s.error, { flexShrink: 1 }], true);
    expect(status().textContent).toBe('');
    const actions = root.lastElementChild!;
    expect(alert.parentElement).toBe(actions);
    await expectStyle(actions, [s.row, { flexWrap: 'nowrap' }]);
    await expectButton(actions.children[1], <Button title="Try again" ghost />);
    expect(announce).toHaveBeenLastCalledWith(null, null);
    await press(actions.children[1]);
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith();
  });

  it('shows only the failure when a newer plan failed over an older route', async () => {
    plan.mockReturnValue(answer({ isError: true, data: ROUTE }));
    const { status, find } = await card();
    expect(find('[role="alert"]')!.textContent).toBe("Could not plan tonight's route.");
    expect(status().textContent).toBe('');
    expect(find('[aria-label="Go: start tonight\'s drive"]')).toBeNull();
    expect(announce).toHaveBeenLastCalledWith(null, null);
  });

  it('asks for the wind chill at the rounded start and keeps it for half an hour', async () => {
    const client = newClient();
    const first = await card({}, client);
    expect(windChill).toHaveBeenCalledTimes(1);
    expect(windChill).toHaveBeenCalledWith(ROUNDED, expect.any(AbortSignal));
    expect(client.getQueryData(['wind-chill', ROUNDED])).toBe(20);
    first.unmount();
    await new Promise((done) => setTimeout(done, 5));
    await card({}, client);
    expect(windChill).toHaveBeenCalledTimes(1);
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 30 * 60_000 + 1000);
    cleanup();
    await card({}, client);
    expect(windChill).toHaveBeenCalledTimes(2);
  });

  it('says how cold it feels on a bitter night, above the route', async () => {
    windChill.mockResolvedValue(-14.4);
    plan.mockReturnValue(answer({ data: ROUTE }));
    const { root, status, find } = await card();
    const cold = find('[data-testid="tonight-cold"]')!;
    expect(cold.textContent).toBe('It feels like −14 °F out: a night to see the lights from the car.');
    await expectStyle(cold, s.dim, true);
    expect(cold.previousElementSibling).toBe(root.firstElementChild);
    expect(cold.nextElementSibling).toBe(status());
  });

  it('shows no weather line on a mild night', async () => {
    const { find } = await card();
    expect(find('[data-testid="tonight-cold"]')).toBeNull();
  });

  it('shows no weather line, and does not ask twice, when the weather call fails', async () => {
    windChill.mockRejectedValue(new Error('Weather failed (500)'));
    const { find, client } = await card();
    expect(find('[data-testid="tonight-cold"]')).toBeNull();
    expect(client.getQueryState(['wind-chill', ROUNDED])).toMatchObject({ status: 'error', fetchStatus: 'idle', fetchFailureCount: 1 });
    expect(windChill).toHaveBeenCalledTimes(1);
  });
});
