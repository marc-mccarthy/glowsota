import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { Linking, Text, View } from 'react-native';

import { Alerts } from '@/components/Alerts';
import { useAnnounce } from '@/lib/announce';
import { loadPush, PushRefused, savePush } from '@/lib/push';
import { pushDevice } from '@/lib/pushDevice';
import { reportError } from '@/lib/telemetry';
import { s } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/telemetry', () => ({ reportError: jest.fn() }));
jest.mock('@/lib/announce', () => ({ useAnnounce: jest.fn() }));
jest.mock('@/lib/pushDevice', () => ({ pushDevice: { platform: 'test', token: jest.fn() } }));
jest.mock('@/lib/push', () => ({ ...jest.requireActual('@/lib/push'), loadPush: jest.fn(), savePush: jest.fn() }));

const load = loadPush as jest.Mock;
const save = savePush as jest.Mock;
const report = reportError as jest.Mock;
const announce = useAnnounce as jest.Mock;

const FOLLOWS = 'A display I follow lights up';
const TOURS = 'Lights come on along a tour I saved or starred';
const REFUSED = 'Alerts are turned off for Lit & Found in this phone’s settings.';
const FAILED = 'Could not change your alerts. Check your connection and try again.';
const GLOW = 'rgb(255, 209, 102)';
const LINE = 'rgb(39, 48, 79)';

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object, As: typeof Text | typeof View = Text) {
  const { container } = await render(<As style={style} />);
  return sheet(container.firstElementChild!);
}

type Fiber = { memoizedProps: unknown; child: Fiber | null; sibling: Fiber | null };

/** Each value of a prop the component gave a Pressable or View, top to bottom: the web drops the ones only the apps read. */
function given(prop: string) {
  const key = Object.keys(container).find((name) => name.startsWith('__reactContainer$'))!;
  const found: unknown[] = [];
  const walk = (first: Fiber | null) => {
    for (let fiber = first; fiber; fiber = fiber.sibling) {
      const props = fiber.memoizedProps;
      if (props && typeof props === 'object' && prop in props) found.push((props as Record<string, unknown>)[prop]);
      else walk(fiber.child);
    }
  };
  walk((container as unknown as Record<string, { stateNode: { current: Fiber } }>)[key].stateNode.current);
  return found;
}

const on = (follows: boolean, tours: boolean, busy?: 'follows' | 'tours') => [
  { checked: follows, busy: busy === 'follows' },
  { checked: tours, busy: busy === 'tours' },
];

let container: Element;

const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const out = await render(<QueryClientProvider client={client}><Alerts userId="u-1" /></QueryClientProvider>);
  container = out.container;
  await tick();
  const root = out.container.querySelector('[data-testid="alerts"]')!;
  const rows = () => [...root.querySelectorAll<HTMLElement>('[role="switch"][aria-label]')];
  const row = (label: string) => rows().find((el) => el.getAttribute('aria-label') === label)!;
  const status = () => root.querySelector('[role="status"]')!;
  const alerts = () => [...root.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
  const named = (name: string) => [...root.querySelectorAll('[role="button"]')].find((b) => b.textContent === name)!;
  return { ...out, client, root, rows, row, status, alerts, named };
}

const rowStyle = (opacity: string) => `min-height: 44px; flex-direction: row; align-items: center; gap: 12px; opacity: ${opacity};`;

beforeEach(() => {
  jest.clearAllMocks();
  load.mockResolvedValue({ follows: false, tours: true });
  save.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  delete (Linking as { openSettings?: unknown }).openSettings;
});

describe('Alerts', () => {
  it('shows its heading and a gold spinner while this phone’s switches load', async () => {
    load.mockReturnValue(new Promise(() => {}));
    const { root, rows, status, client } = await show();
    expect(container.firstElementChild).toBe(root);
    expect(root.getAttribute('style')).toBe('gap: 6px;');
    expect(root.children).toHaveLength(3);
    const heading = root.firstElementChild!;
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.textContent).toBe('Alerts on this phone');
    expect(sheet(heading)).toEqual(await probe(s.h2));
    expect(root.children[1].getAttribute('role')).toBe('progressbar');
    expect(root.querySelector('circle')!.getAttribute('style')).toContain('stroke: #ffd166');
    expect(rows()).toEqual([]);
    expect(status().getAttribute('aria-live')).toBe('polite');
    expect(status().innerHTML).toBe('');
    expect(load.mock.calls).toEqual([[pushDevice]]);
    expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([['push', 'u-1']]);
    expect(announce).toHaveBeenLastCalledWith(null);
  });

  it('says so when the switches cannot be loaded, and loads them on Try again', async () => {
    load.mockRejectedValue(new Error('down'));
    const { root, rows, alerts, named } = await show();
    expect(alerts()).toEqual(['Could not load your alerts. Check your connection.']);
    expect(root.children).toHaveLength(4);
    expect(sheet(root.children[1])).toEqual(await probe(s.error));
    expect(sheet(named('Try again'))).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(rows()).toEqual([]);
    load.mockResolvedValue({ follows: true, tours: false });
    await press(named('Try again'));
    await tick();
    expect(load).toHaveBeenCalledTimes(2);
    expect(given('accessibilityState')).toEqual(on(true, false));
    expect(alerts()).toEqual([]);
  });

  it('shows one switch row for each kind of alert, with its saved state and the nightly limit', async () => {
    const { root, rows, status, alerts } = await show();
    expect(root.querySelector('[role="progressbar"]')).toBeNull();
    expect(alerts()).toEqual([]);
    expect(rows().map((el) => el.getAttribute('aria-label'))).toEqual([FOLLOWS, TOURS]);
    expect(given('accessibilityState')).toEqual(on(false, true));
    expect(rows().map((el) => el.getAttribute('style'))).toEqual([rowStyle('1'), rowStyle('1')]);
    expect(rows().map((el) => el.firstElementChild!.textContent)).toEqual([FOLLOWS, TOURS]);
    expect(rows()[0].firstElementChild!.getAttribute('style')).toBe('flex: 1 1 0%;');
    expect(sheet(rows()[0].firstElementChild!)).toEqual(await probe(s.text));
    expect(root.children).toHaveLength(5);
    expect(root.children[3].textContent).toBe('At most one alert a night for each display or tour.');
    expect(sheet(root.children[3])).toEqual(await probe(s.dim));
    expect(root.lastElementChild).toBe(status());
    expect(status().innerHTML).toBe('');
  });

  it('draws each row’s switch as a picture of its state that takes no taps and is hidden from screen readers in the apps', async () => {
    const { rows } = await show();
    const [off, lit] = rows().map((el) => el.lastElementChild!);
    expect(given('importantForAccessibility')).toEqual(['no-hide-descendants', 'no-hide-descendants']);
    expect(given('accessibilityElementsHidden')).toEqual([true, true]);
    expect(sheet(off)).toEqual(['r-pointerEvents-633pao']);
    expect(off.querySelector('input')!.checked).toBe(false);
    expect(lit.querySelector('input')!.checked).toBe(true);
    const [offTrack, offThumb] = [...off.firstElementChild!.children] as HTMLElement[];
    expect(offTrack.style.backgroundColor).toBe(LINE);
    expect(offThumb.style.backgroundColor).toBe('rgb(238, 242, 255)');
    expect((lit.firstElementChild!.firstElementChild as HTMLElement).style.backgroundColor).toBe(GLOW);
  });

  it('saves a switch turned on, dims its row while saving and ignores more taps until it is done', async () => {
    let finish: () => void = () => {};
    save.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const { rows, row } = await show();
    await press(row(FOLLOWS));
    expect(save.mock.calls).toEqual([[{ follows: true, tours: true }, pushDevice]]);
    expect(given('accessibilityState')).toEqual(on(false, true, 'follows'));
    expect(rows().map((el) => el.getAttribute('style'))).toEqual([rowStyle('0.5'), rowStyle('1')]);
    await press(row(FOLLOWS));
    await press(row(TOURS));
    expect(save).toHaveBeenCalledTimes(1);
    finish();
    await tick();
    expect(given('accessibilityState')).toEqual(on(true, true));
    expect(rows().map((el) => el.getAttribute('style'))).toEqual([rowStyle('1'), rowStyle('1')]);
    expect(rows()[0].querySelector('input')!.checked).toBe(true);
    expect(report).not.toHaveBeenCalled();
  });

  it('saves a switch turned off and leaves the other as it was', async () => {
    const { row, status } = await show();
    await press(row(TOURS));
    await tick();
    expect(save.mock.calls).toEqual([[{ follows: false, tours: false }, pushDevice]]);
    expect(given('accessibilityState')).toEqual(on(false, false));
    expect(status().innerHTML).toBe('');
    expect(announce).toHaveBeenLastCalledWith(null);
  });

  it('explains when the phone refuses alerts, offers its settings and reports no error', async () => {
    save.mockRejectedValue(new PushRefused());
    const openSettings = jest.fn();
    (Linking as { openSettings?: unknown }).openSettings = openSettings;
    const { row, status, alerts, named } = await show();
    await press(row(FOLLOWS));
    await tick();
    expect(status().children).toHaveLength(1);
    const card = status().firstElementChild!;
    expect(sheet(card)).toEqual(await probe(s.card, View));
    expect(card.children).toHaveLength(2);
    expect(card.firstElementChild!.textContent).toBe(REFUSED);
    expect(sheet(card.firstElementChild!)).toEqual(await probe(s.text));
    expect(sheet(named('Open settings'))).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(alerts()).toEqual([]);
    expect(announce).toHaveBeenLastCalledWith(REFUSED);
    expect(report).not.toHaveBeenCalled();
    expect(given('accessibilityState')).toEqual(on(false, true));
    await press(named('Open settings'));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('reports any other failure, says the change did not save and clears that on the next try', async () => {
    const down = new Error('down');
    save.mockRejectedValue(down);
    const { row, status, alerts } = await show();
    await press(row(TOURS));
    await tick();
    expect(report.mock.calls).toEqual([[down]]);
    expect(alerts()).toEqual([FAILED]);
    expect(status().children).toHaveLength(1);
    expect(sheet(status().firstElementChild!)).toEqual(await probe(s.error));
    expect(announce).toHaveBeenLastCalledWith(FAILED);
    expect(given('accessibilityState')).toEqual(on(false, true));

    save.mockReturnValue(new Promise(() => {}));
    await press(row(TOURS));
    expect(status().innerHTML).toBe('');
    expect(announce).toHaveBeenLastCalledWith(null);
  });
});
