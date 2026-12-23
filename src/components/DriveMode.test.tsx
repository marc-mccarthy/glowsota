import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { act, StrictMode, useLayoutEffect } from 'react';
import { Linking } from 'react-native';

import { sendCheckIn } from '@/lib/checkin';
import { navApps, thisDevice, type Trip } from '@/lib/drive';
import type { RouteStop } from '@/lib/route';
import { visitorSession } from '@/lib/stars';
import { supabase } from '@/lib/supabase';
import { useTabTitle } from '@/lib/tabTitle';
import { track } from '@/lib/telemetry';
import { cleanup, press, render } from '@/testing/web';

import { DriveMode, useStartDrive } from './DriveMode';

let mockConfigured = true;
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock('expo-location', () => ({ requestForegroundPermissionsAsync: jest.fn(), watchPositionAsync: jest.fn(), Accuracy: { High: 4 } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 10, bottom: 20, left: 0, right: 0 }) }));
jest.mock('expo-keep-awake', () => ({ isAvailableAsync: jest.fn(), activateKeepAwakeAsync: jest.fn(), deactivateKeepAwake: jest.fn() }));
jest.mock('@/lib/tabTitle', () => ({ useTabTitle: jest.fn() }));
jest.mock('@/lib/checkin', () => ({ sendCheckIn: jest.fn() }));
jest.mock('@/lib/stars', () => ({ visitorSession: jest.fn() }));
jest.mock('@/lib/telemetry', () => ({ track: jest.fn() }));
jest.mock('@/lib/supabase', () => ({
  get configured() {
    return mockConfigured;
  },
  supabase: { from: jest.fn() },
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const removeItem = AsyncStorage.removeItem as jest.Mock;
const askPermission = Location.requestForegroundPermissionsAsync as jest.Mock;
const watch = Location.watchPositionAsync as jest.Mock;
const nav = router as unknown as { push: jest.Mock; back: jest.Mock; replace: jest.Mock; canGoBack: jest.Mock };
const keepAwake = jest.requireMock('expo-keep-awake') as { isAvailableAsync: jest.Mock; activateKeepAwakeAsync: jest.Mock; deactivateKeepAwake: jest.Mock };
const checkIn = sendCheckIn as jest.Mock;
const session = visitorSession as jest.Mock;
const from = supabase.from as jest.Mock;
const select = jest.fn();
const inIds = jest.fn();
let openURL: jest.SpiedFunction<typeof Linking.openURL>;

const KEY = 'drive-trip';
const A: RouteStop = { kind: 'display', id: 'a', slug: 'a', title: 'Candy Lane', city: 'Edina', lng: -93, lat: 45, displays: 1, lit: 1, popular: 1, lights: 1 };
const B: RouteStop = { ...A, id: 'b', slug: 'b', title: 'Elm House', lat: 45.01, lit: 0 };
const C: RouteStop = { ...A, id: 'c', slug: 'c', title: 'Glow Corner', city: null, lat: 45.02, lit: 0 };
const STREET: RouteStop = { ...A, kind: 'street', id: 's', slug: null, title: 'Star Street', lat: 45.03, displays: 4, lit: 0 };
const HOME = { lng: -93, lat: 44.99 };

const trip = (over: Partial<Trip> = {}): Trip => ({ stops: [A, B, C], travel: 'drive', start: null, finish: null, at: 0, passenger: null, stations: {}, ...over });

const DIM = 'color: rgb(139, 150, 176); font-size: 15px;';
const TEXT = 'color: rgb(207, 214, 230); font-size: 17px; line-height: 24px;';
const BIG = 'color: rgb(207, 214, 230); font-size: 28px; font-weight: 700; line-height: 34px;';
const CARD_BOX =
  'background-color: rgb(8, 11, 20); border-top-color: rgb(28, 35, 56); border-right-color: rgb(28, 35, 56); border-bottom-color: rgb(28, 35, 56); border-left-color: rgb(28, 35, 56); border-top-width: 1px; border-right-width: 1px; border-bottom-width: 1px; border-left-width: 1px; border-top-left-radius: 16px; border-top-right-radius: 16px; border-bottom-right-radius: 16px; border-bottom-left-radius: 16px; padding: 16px 16px 16px 16px;';
const ROW = 'flex-direction: row; gap: 10px;';
const GOLD = 'rgb(201, 154, 58)';

let move: (p: { coords: { accuracy: number | null; longitude: number; latitude: number } }) => void;
let sub: { remove: jest.Mock };
let container: HTMLElement;
let client: QueryClient;
let unmount: () => void;

const tick = (ms = 0) => act(() => jest.advanceTimersByTimeAsync(ms));
const style = (el: Element | null | undefined) => el?.getAttribute('style');
const byId = (id: string) => container.querySelector(`[data-testid="${id}"]`);
const byLabel = (label: string) => container.querySelector(`[aria-label="${label}"]`) as HTMLElement | null;
const byText = (text: string) => [...container.querySelectorAll('[role="button"]')].find((b) => b.textContent === text) as HTMLElement | undefined;
const titles = () => [...container.querySelectorAll('[role="button"]')].map((b) => b.textContent);
const primary = (el: Element | null | undefined) => (el as HTMLElement).style.backgroundColor === GOLD;
const wide = (el: Element | null | undefined) => style(el)!.endsWith('flex: 1 1 0%;');
const kept = () => client.getQueryData<Trip | null>([KEY]);
const goTo = (lat: number, accuracy: number | null = 10) => act(async () => move({ coords: { accuracy, longitude: -93, latitude: lat } }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function open(stored: Trip | null | 'unreadable' = trip(), strict = false) {
  if (stored === 'unreadable') getItem.mockRejectedValue(new Error('disk'));
  else getItem.mockResolvedValue(stored && JSON.stringify(stored));
  const ui = <QueryClientProvider client={client}><DriveMode /></QueryClientProvider>;
  ({ container, unmount } = await render(strict ? <StrictMode>{ui}</StrictMode> : ui));
  await tick();
}

const reopen = () => {
  cleanup();
  client = new QueryClient();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockConfigured = true;
  client = new QueryClient();
  setItem.mockResolvedValue(undefined);
  removeItem.mockResolvedValue(undefined);
  askPermission.mockResolvedValue({ granted: true });
  sub = { remove: jest.fn() };
  move = () => {
    throw new Error('The screen is not watching the location');
  };
  watch.mockImplementation(async (_options, onPosition) => {
    move = onPosition;
    return sub;
  });
  keepAwake.isAvailableAsync.mockResolvedValue(true);
  keepAwake.activateKeepAwakeAsync.mockResolvedValue(undefined);
  keepAwake.deactivateKeepAwake.mockResolvedValue(undefined);
  session.mockResolvedValue(true);
  checkIn.mockResolvedValue('Thanks! Marked lit tonight.');
  from.mockReturnValue({ select });
  select.mockReturnValue({ in: inIds });
  inIds.mockResolvedValue({ data: [], error: null });
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  nav.canGoBack.mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useStartDrive', () => {
  function Starter({ go }: { go: Trip }) {
    const start = useStartDrive();
    return <button data-testid="go" onClick={() => start(go)} />;
  }
  const mount = async (go: Trip) => ({ container } = await render(<QueryClientProvider client={client}><Starter go={go} /></QueryClientProvider>));

  it('keeps the trip on the phone, counts the start and opens drive mode, ignoring a second tap within a second', async () => {
    jest.setSystemTime(1_000_000);
    await mount(trip());
    await press(byId('go')!);
    expect(kept()).toEqual(trip());
    expect(setItem).toHaveBeenCalledWith(KEY, JSON.stringify(trip()));
    expect(removeItem).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith('tour_started');
    expect(nav.push).toHaveBeenCalledWith('/drive');
    expect(nav.push).toHaveBeenCalledTimes(1);

    jest.setSystemTime(1_000_999);
    await press(byId('go')!);
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledTimes(1);

    jest.setSystemTime(1_001_000);
    await press(byId('go')!);
    expect(nav.push).toHaveBeenCalledTimes(2);
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(track).toHaveBeenCalledTimes(2);
  });

  it('still opens drive mode when the phone cannot keep the trip, and logs why', async () => {
    jest.setSystemTime(2_000_000);
    const full = new Error('storage full');
    setItem.mockRejectedValue(full);
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    await mount(trip());
    await press(byId('go')!);
    expect(logged).toHaveBeenCalledWith('Could not keep the drive on this phone', full);
    expect(nav.push).toHaveBeenCalledWith('/drive');
  });
});

describe('DriveMode before a route is on screen', () => {
  it('names the tab and shows a spinner while the kept route is read', async () => {
    getItem.mockReturnValue(new Promise(() => {}));
    ({ container } = await render(<QueryClientProvider client={client}><DriveMode /></QueryClientProvider>));
    await tick();
    expect(useTabTitle).toHaveBeenCalledWith('Drive mode');
    expect(getItem).toHaveBeenCalledWith(KEY);
    const screen = byId('drive-mode')!;
    expect(style(screen)).toBe('flex: 1 1 0%; background-color: rgb(0, 0, 0);');
    const body = screen.firstElementChild!.firstElementChild!;
    expect(style(body)).toBe('padding: 26px 16px 36px 16px; gap: 14px; max-width: 560px; width: 100%; align-self: center;');
    const row = body.firstElementChild!;
    expect(row.getAttribute('aria-live')).toBe('polite');
    expect(style(row)).toBe('flex-direction: row; gap: 8px; align-items: center;');
    expect(row.querySelector('[role="progressbar"] circle')!.getAttribute('style')).toContain('stroke: #c99a3a');
    expect(row.textContent).toBe('Loading your route…');
    expect(style(row.lastElementChild)).toBe(DIM);
    expect(container.querySelectorAll('[role="button"]')).toHaveLength(0);
    expect(askPermission).not.toHaveBeenCalled();
    expect(activateKeepAwakeAsync).not.toHaveBeenCalled();
  });

  it('says so when no route is kept, and Back to the map goes back', async () => {
    await open(null);
    const note = container.querySelector('[role="status"]')!;
    expect(note.textContent).toBe('No route is loaded. Plan one on the map, then tap Start.');
    expect(style(note)).toBe(TEXT);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(titles()).toEqual(['Back to the map']);
    expect(primary(byText('Back to the map'))).toBe(true);
    expect(askPermission).not.toHaveBeenCalled();
    expect(activateKeepAwakeAsync).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
    await press(byText('Back to the map')!);
    expect(removeItem).toHaveBeenCalledWith(KEY);
    expect(setItem).not.toHaveBeenCalled();
    expect(nav.back).toHaveBeenCalledTimes(1);
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('treats a kept route with no stops as no route', async () => {
    await open(trip({ stops: [] }));
    expect(container.querySelector('[role="status"]')!.textContent).toBe('No route is loaded. Plan one on the map, then tap Start.');
    expect(byId('drive-card')).toBeNull();
    expect(askPermission).not.toHaveBeenCalled();
    expect(activateKeepAwakeAsync).not.toHaveBeenCalled();
  });

  it('reports a kept route it cannot read, at once, and opens the map when there is no page to go back to', async () => {
    nav.canGoBack.mockReturnValue(false);
    await open('unreadable');
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Could not read the route kept on this phone.');
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(getItem).toHaveBeenCalledTimes(1);
    await press(byText('Back to the map')!);
    expect(removeItem).toHaveBeenCalledWith(KEY);
    expect(nav.replace).toHaveBeenCalledWith('/');
    expect(nav.back).not.toHaveBeenCalled();
    expect(kept()).toBeNull();
  });

  it('shows a route that Start just put in memory without reading the phone', async () => {
    client.setQueryData([KEY], trip());
    await open(null);
    expect(getItem).not.toHaveBeenCalled();
    expect(byId('drive-stop')!.textContent).toBe('Candy Lane');
  });
});

describe('DriveMode with a route', () => {
  it('shows the first stop on one big card with Navigate, Next stop, End and the light hunt', async () => {
    askPermission.mockResolvedValue({ granted: false });
    await open(trip({ stations: { a: '99.9' } }));
    const progress = byId('drive-progress')!;
    expect(progress.textContent).toBe('Stop 1 of 3');
    expect(progress.getAttribute('role')).toBe('heading');
    expect(style(progress)).toBe(DIM);
    const top = progress.parentElement!;
    expect(style(top)).toBe('flex-direction: row; gap: 8px; align-items: center; justify-content: space-between;');
    expect(style(top.lastElementChild)).toBe(ROW);
    expect(titles()).toEqual(['End', 'Navigate', 'Next stop', 'Light hunt']);

    const card = byId('drive-card')!;
    expect(card.getAttribute('aria-live')).toBe('polite');
    expect(style(card)).toBe(`${CARD_BOX} gap: 10px;`);
    expect([...card.children].map((el) => el.textContent)).toEqual(['Next stop', 'Candy Lane', 'Edina · Lit tonight', 'Tune to 99.9 FM']);
    expect([...card.children].map(style)).toEqual([DIM, BIG, DIM, `color: ${GOLD}; font-size: 30px; font-weight: 700; line-height: 36px;`]);
    expect(byId('drive-stop')).toBe(card.children[1]);
    expect(byId('drive-fm')).toBe(card.children[3]);
    expect(byId('drive-away')).toBeNull();
    expect(byId('drive-fm-here')).toBeNull();

    const go = byLabel('Navigate to Candy Lane')!;
    expect(go.textContent).toBe('Navigate');
    expect(go.getAttribute('aria-expanded')).toBe('false');
    expect(primary(go)).toBe(false);
    expect(wide(go)).toBe(true);
    expect(style(go.parentElement)).toBe(ROW);
    const next = byLabel('Skip to the next stop')!;
    expect(next.textContent).toBe('Next stop');
    expect(primary(next)).toBe(true);
    expect(wide(next)).toBe(true);
    expect(byLabel('End drive mode')!.textContent).toBe('End');
    expect(byLabel("Open the kids' light hunt")!.textContent).toBe('Light hunt');
    expect(byLabel('Back to the previous stop')).toBeNull();
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves out the detail and station lines a stop does not have, and says how far the first stop is from the start', async () => {
    await open(trip({ stops: [C, A], start: HOME, stations: { a: '99.9' } }));
    const card = byId('drive-card')!;
    expect([...card.children].map((el) => el.textContent)).toEqual(['Next stop', 'Glow Corner', 'About 11 min away']);
    expect(style(byId('drive-away'))).toBe(TEXT);
    expect(byId('drive-away')).toBe(card.children[2]);
  });

  it('does not move focus when the screen opens, even when its effects run twice', async () => {
    await open(trip(), true);
    expect(byId('drive-stop')!.textContent).toBe('Candy Lane');
    expect(document.activeElement).toBe(document.body);
  });

  it('opens the light hunt', async () => {
    await open();
    await press(byLabel("Open the kids' light hunt")!);
    expect(nav.push).toHaveBeenCalledWith('/hunt');
    expect(nav.push).toHaveBeenCalledTimes(1);
  });

  it('ends the drive from End: the kept route is removed and the screen goes back', async () => {
    await open();
    await press(byLabel('End drive mode')!);
    expect(removeItem).toHaveBeenCalledWith(KEY);
    expect(kept()).toBeNull();
    expect(nav.back).toHaveBeenCalledTimes(1);
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('logs when the kept route cannot be removed', async () => {
    const locked = new Error('locked');
    removeItem.mockRejectedValue(locked);
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    await open();
    await press(byLabel('End drive mode')!);
    expect(logged).toHaveBeenCalledWith('Could not keep the drive on this phone', locked);
  });

  it('steps through the stops by hand, keeping each step on the phone, and focuses Next stop when Previous stop removes itself', async () => {
    await open();
    await press(byLabel('Skip to the next stop')!);
    expect(byId('drive-progress')!.textContent).toBe('Stop 2 of 3');
    expect(byId('drive-stop')!.textContent).toBe('Elm House');
    expect(byId('drive-away')!.textContent).toBe('About 4 min away');
    expect(setItem).toHaveBeenLastCalledWith(KEY, JSON.stringify(trip({ at: 1 })));
    expect(titles()).toEqual(['Previous stop', 'End', 'Navigate', 'Next stop', 'Light hunt']);
    expect(byLabel('Back to the previous stop')!.textContent).toBe('Previous stop');
    expect(document.activeElement).toBe(document.body);

    await press(byLabel('Skip to the next stop')!);
    expect(byId('drive-progress')!.textContent).toBe('Stop 3 of 3');
    await press(byLabel('Back to the previous stop')!);
    expect(byId('drive-progress')!.textContent).toBe('Stop 2 of 3');
    expect(document.activeElement).toBe(document.body);

    await press(byLabel('Back to the previous stop')!);
    expect(byId('drive-progress')!.textContent).toBe('Stop 1 of 3');
    expect(setItem).toHaveBeenLastCalledWith(KEY, JSON.stringify(trip({ at: 0 })));
    expect(setItem).toHaveBeenCalledTimes(4);
    expect(byLabel('Back to the previous stop')).toBeNull();
    expect(document.activeElement).toBe(byLabel('Skip to the next stop'));
  });

  it('leaves focus alone when the car reaches a later stop as Previous stop is pressed at stop 2', async () => {
    await open(trip({ at: 1 }));
    await act(async () => {
      byLabel('Back to the previous stop')!.click();
      client.setQueryData([KEY], trip({ at: 2 }));
    });
    expect(byId('drive-progress')!.textContent).toBe('Stop 3 of 3');
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when Previous stop at stop 3 lands on stop 1 some other way', async () => {
    await open(trip({ at: 2 }));
    await act(async () => {
      byLabel('Back to the previous stop')!.click();
      client.setQueryData([KEY], trip({ at: 0 }));
    });
    expect(byId('drive-progress')!.textContent).toBe('Stop 1 of 3');
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when the route is already known as the screen opens, even with effects run twice', async () => {
    client.setQueryData([KEY], trip());
    await open(trip(), true);
    expect(byId('drive-progress')!.textContent).toBe('Stop 1 of 3');
    expect(document.activeElement).toBe(document.body);
  });

  it('opens and closes the list of maps apps for the next stop, and each opens its directions', async () => {
    await open();
    const go = byLabel('Navigate to Candy Lane')!;
    await press(go);
    expect(go.getAttribute('aria-expanded')).toBe('true');
    const group = container.querySelector('[role="group"]')!;
    expect(group.getAttribute('aria-label')).toBe('Open directions in');
    expect(style(group)).toBe('gap: 10px;');
    const apps = navApps(A, 'drive', thisDevice);
    expect(apps.length).toBeGreaterThan(1);
    expect([...group.children].map((b) => b.textContent)).toEqual(apps.map((a) => a.name));
    expect([...group.children].map((b) => b.getAttribute('aria-label'))).toEqual(apps.map((a) => `Open directions in ${a.name}`));
    expect(openURL).not.toHaveBeenCalled();
    await press(group.children[1]);
    expect(openURL).toHaveBeenCalledWith(apps[1].url);
    expect(openURL).toHaveBeenCalledTimes(1);

    await press(go);
    expect(go.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('[role="group"]')).toBeNull();
  });

  it('gives walking directions for a walk and closes the list when the card moves on', async () => {
    await open(trip({ travel: 'walk' }));
    await press(byLabel('Navigate to Candy Lane')!);
    expect(byLabel('Open directions in Waze')).toBeNull();
    await press(byLabel('Open directions in Google Maps')!);
    expect(openURL).toHaveBeenCalledWith(navApps(A, 'walk', thisDevice)[0].url);
    await press(byLabel('Skip to the next stop')!);
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(byLabel('Navigate to Elm House')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('thanks the family after the last stop of a tour with no way back, with End the drive in place of Navigate', async () => {
    await open(trip({ at: 3 }));
    expect(byId('drive-progress')!.textContent).toBe('All 3 stops done');
    const card = byId('drive-card')!;
    expect([...card.children].map((el) => el.textContent)).toEqual(["That's every stop.", 'Thanks for driving the lights.']);
    expect([...card.children].map(style)).toEqual([BIG, TEXT]);
    expect(titles()).toEqual(['Previous stop', 'End', 'End the drive', 'Light hunt']);
    const end = byText('End the drive')!;
    expect(primary(end)).toBe(true);
    expect(wide(end)).toBe(true);
    await press(end);
    expect(removeItem).toHaveBeenCalledWith(KEY);
    expect(nav.back).toHaveBeenCalledTimes(1);
  });

  it('offers the way back to the start after the last stop of a loop', async () => {
    await open(trip({ at: 3, start: HOME, finish: HOME }));
    expect(byId('drive-card')!.textContent).toBe("That's every stop.Time to head back.");
    expect(titles()).toEqual(['Previous stop', 'End', 'Navigate back', 'Light hunt']);
    const go = byLabel('Navigate back to the start')!;
    expect(go.textContent).toBe('Navigate back');
    expect(primary(go)).toBe(true);
    await press(go);
    await press(byLabel('Open directions in Google Maps')!);
    expect(openURL).toHaveBeenCalledWith(navApps(HOME, 'drive', thisDevice)[0].url);
  });

  it('points to the cafe after the last stop of a date night', async () => {
    await open(trip({ at: 3, start: HOME, finish: HOME, finishName: 'Cocoa Bar' }));
    expect(byId('drive-card')!.textContent).toBe("That's every stop.Time to warm up at Cocoa Bar.");
    expect(byLabel('Navigate to Cocoa Bar')!.textContent).toBe('Navigate');
    expect(titles()).toEqual(['Previous stop', 'End', 'Navigate', 'Light hunt']);
  });

  it('keeps Navigate plain and offers no End the drive while stops remain on a loop', async () => {
    await open(trip({ start: HOME, finish: HOME }));
    expect(titles()).toEqual(['End', 'Navigate', 'Next stop', 'Light hunt']);
    expect(primary(byLabel('Navigate to Candy Lane'))).toBe(false);
  });
});

describe('DriveMode following the phone', () => {
  it('keeps the screen awake and watches the location while a route is on screen, and lets both go when it closes', async () => {
    await open();
    expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
    const tag = keepAwake.activateKeepAwakeAsync.mock.calls[0][0];
    expect(tag).toMatch(/^drive-mode-\d+$/);
    expect(askPermission).toHaveBeenCalledTimes(1);
    expect(watch).toHaveBeenCalledTimes(1);
    expect(watch).toHaveBeenCalledWith({ accuracy: 4, distanceInterval: 10 }, expect.any(Function));
    expect(deactivateKeepAwake).not.toHaveBeenCalled();
    expect(sub.remove).not.toHaveBeenCalled();
    unmount();
    expect(sub.remove).toHaveBeenCalledTimes(1);
    expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
    expect(deactivateKeepAwake).toHaveBeenCalledWith(tag);
  });

  it('says it waits for a closer fix until a usable one comes, and ignores a fix that is too rough', async () => {
    await open();
    const waiting = container.querySelector('[role="status"]')!;
    expect(waiting.textContent).toBe('Waiting for a closer location to check in…');
    expect(style(waiting)).toBe(DIM);
    await goTo(45.0001, 500);
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Waiting for a closer location to check in…');
    expect(byId('drive-progress')!.textContent).toBe('Stop 1 of 3');
    expect(setItem).not.toHaveBeenCalled();
    await goTo(44.9, null);
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(byId('drive-away')!.textContent).toBe('About 37 min away');
    expect(setItem).not.toHaveBeenCalled();
  });

  it('asks for nothing more and does not wait for a fix when location is refused, and closes cleanly', async () => {
    askPermission.mockResolvedValue({ granted: false });
    await open();
    expect(watch).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(() => unmount()).not.toThrow();
  });

  it('never starts watching when the screen closes before the permission answer', async () => {
    const answer = deferred<{ granted: boolean }>();
    askPermission.mockReturnValue(answer.promise);
    await open();
    unmount();
    await act(async () => answer.resolve({ granted: true }));
    expect(watch).not.toHaveBeenCalled();
  });

  it('stops a watcher that only starts after the screen has closed', async () => {
    const started = deferred<typeof sub>();
    watch.mockReturnValue(started.promise);
    await open();
    unmount();
    expect(sub.remove).not.toHaveBeenCalled();
    await act(async () => started.resolve(sub));
    expect(sub.remove).toHaveBeenCalledTimes(1);
  });

  it('warns and carries on when the location cannot be followed', async () => {
    const broken = new Error('no gps');
    askPermission.mockRejectedValue(broken);
    const warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await open();
    expect(warned).toHaveBeenCalledWith('Could not follow your location; use Next stop instead', broken);
    expect(byId('drive-stop')!.textContent).toBe('Candy Lane');
  });

  it('moves the card on when the car reaches the stop, and names the station playing outside', async () => {
    await open(trip({ stations: { a: '99.9', b: '101.1' } }));
    await goTo(45.0001);
    expect(byId('drive-progress')!.textContent).toBe('Stop 2 of 3');
    expect(setItem).toHaveBeenLastCalledWith(KEY, JSON.stringify(trip({ stations: { a: '99.9', b: '101.1' }, at: 1 })));
    expect(byId('drive-fm')!.textContent).toBe('Tune to 101.1 FM');
    const here = byId('drive-fm-here')!;
    expect(here.textContent).toBe('Candy Lane: Tune to 99.9 FM');
    expect(style(here)).toBe(`font-size: 17px; line-height: 24px; color: ${GOLD};`);
    expect(byId('drive-card')!.lastElementChild).toBe(here);
    expect(byId('drive-away')!.textContent).toBe('About 4 min away');
  });

  it('does not repeat the next stop\'s own station as the one outside', async () => {
    const lane: RouteStop = { ...STREET, lat: 45 };
    const house: RouteStop = { ...A, lat: 45.001 };
    await open(trip({ stops: [lane, house], at: 1, stations: { a: '99.9' } }));
    await goTo(45.0003);
    expect(byId('drive-progress')!.textContent).toBe('Stop 2 of 2');
    expect(byId('drive-fm')!.textContent).toBe('Tune to 99.9 FM');
    expect(byId('drive-fm-here')).toBeNull();
    expect(container.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Is Candy Lane lit?');
  });

  it('shows no station outside a display that has none', async () => {
    await open(trip({ stations: { b: '101.1' } }));
    await goTo(45.0001);
    expect(byId('drive-fm-here')).toBeNull();
  });

  it('closes the maps list without a crash when the car reaches the last stop of a tour', async () => {
    await open(trip({ at: 2, stations: { c: '88.5' } }));
    await press(byLabel('Navigate to Glow Corner')!);
    expect(container.querySelector('[aria-label="Open directions in"]')).not.toBeNull();
    await goTo(45.0201);
    expect(byId('drive-progress')!.textContent).toBe('All 3 stops done');
    expect(container.querySelector('[aria-label="Open directions in"]')).toBeNull();
    expect(byId('drive-fm-here')!.textContent).toBe('Glow Corner: Tune to 88.5 FM');
  });
});

describe('DriveMode check-ins', () => {
  const nearA = async (stored: Trip = trip()) => {
    await open(stored);
    await goTo(45.0001);
  };

  it('offers Lit and Dark for the display the car is at', async () => {
    await nearA();
    const group = container.querySelector('[role="group"]')!;
    expect(group.getAttribute('aria-label')).toBe('Is Candy Lane lit?');
    expect(style(group)).toBe('gap: 8px;');
    expect(group.firstElementChild!.textContent).toBe('Is Candy Lane lit?');
    expect(style(group.firstElementChild)).toBe(DIM);
    expect(style(group.lastElementChild)).toBe(ROW);
    const lit = byLabel('Lit: Candy Lane is lit tonight')!;
    const dark = byLabel('Dark: Candy Lane is dark tonight')!;
    expect([lit.textContent, dark.textContent]).toEqual(['Lit', 'Dark']);
    expect([wide(lit), wide(dark)]).toEqual([true, true]);
    expect([lit.getAttribute('aria-busy'), dark.getAttribute('aria-busy')]).toEqual(['false', 'false']);
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('asks whether the person is a passenger first, focuses Yes, then sends the report and focuses Next stop', async () => {
    const spy = jest.spyOn(client, 'invalidateQueries');
    await nearA();
    await press(byLabel('Lit: Candy Lane is lit tonight')!);
    const group = container.querySelector('[role="group"]')!;
    expect(group.getAttribute('aria-label')).toBe('Are you a passenger?');
    expect(style(group)).toBe(`gap: 10px; ${CARD_BOX}`);
    expect([...group.children].map((el) => el.textContent)).toEqual(['Are you a passenger?', 'Drivers keep their eyes on the road.', 'YesNo']);
    expect(style(group.children[0])).toBe(`${TEXT} font-weight: 700;`);
    expect(style(group.children[1])).toBe(DIM);
    expect(style(group.children[2])).toBe(ROW);
    const yes = byLabel('Yes, I am a passenger')!;
    const no = byLabel('No, I am driving')!;
    expect([yes.textContent, no.textContent]).toEqual(['Yes', 'No']);
    expect([primary(yes), primary(no)]).toEqual([true, false]);
    expect([wide(yes), wide(no)]).toEqual([true, true]);
    expect(byLabel('Lit: Candy Lane is lit tonight')).toBeNull();
    expect(document.activeElement).toBe(yes);
    expect(session).not.toHaveBeenCalled();
    expect(kept()!.passenger).toBeNull();

    await press(yes);
    expect(kept()!.passenger).toBe(true);
    expect(setItem).toHaveBeenLastCalledWith(KEY, JSON.stringify(trip({ at: 1, passenger: true })));
    expect(checkIn).toHaveBeenCalledTimes(1);
    expect(checkIn).toHaveBeenCalledWith('a', 'lit');
    expect(spy).toHaveBeenCalledWith({ queryKey: ['pins'] });
    const note = container.querySelector('[role="status"]')!;
    expect(note.textContent).toBe('Thanks! Marked lit tonight.');
    expect(style(note)).toBe(TEXT);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Is Candy Lane lit?');
    expect(document.activeElement).toBe(byLabel('Skip to the next stop'));
  });

  it('sends Dark after Yes when Dark was the button tapped', async () => {
    await nearA();
    await press(byLabel('Dark: Candy Lane is dark tonight')!);
    await press(byLabel('Yes, I am a passenger')!);
    expect(checkIn).toHaveBeenCalledWith('a', 'dark');
  });

  it('hides Lit, Dark and the light hunt for a driver, sends nothing, and focuses Next stop', async () => {
    await nearA();
    await press(byLabel('Lit: Candy Lane is lit tonight')!);
    await press(byLabel('No, I am driving')!);
    expect(kept()!.passenger).toBe(false);
    expect(session).not.toHaveBeenCalled();
    expect(checkIn).not.toHaveBeenCalled();
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(titles()).toEqual(['Previous stop', 'End', 'Navigate', 'Next stop']);
    expect(document.activeElement).toBe(byLabel('Skip to the next stop'));
  });

  it('does not say it waits for a fix to a driver', async () => {
    await open(trip({ passenger: false }));
    expect(watch).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(byLabel("Open the kids' light hunt")).toBeNull();
    await goTo(45.0001);
    expect(container.querySelector('[role="group"]')).toBeNull();
  });

  it('moves focus to the light hunt after Yes once every stop is done, and to End after No', async () => {
    await open(trip({ at: 3 }));
    await goTo(45.0201);
    await press(byLabel('Lit: Glow Corner is lit tonight')!);
    await press(byLabel('Yes, I am a passenger')!);
    expect(checkIn).toHaveBeenCalledWith('c', 'lit');
    expect(document.activeElement).toBe(byLabel("Open the kids' light hunt"));

    reopen();
    await open(trip({ at: 3 }));
    await goTo(45.0201);
    await press(byLabel('Dark: Glow Corner is dark tonight')!);
    await press(byLabel('No, I am driving')!);
    expect(document.activeElement).toBe(byLabel('End drive mode'));
  });

  it('sends nothing after Yes when the car has left the display while the question was up', async () => {
    await nearA();
    await press(byLabel('Lit: Candy Lane is lit tonight')!);
    await goTo(46);
    await press(byLabel('Yes, I am a passenger')!);
    expect(kept()!.passenger).toBe(true);
    expect(session).not.toHaveBeenCalled();
    expect(checkIn).not.toHaveBeenCalled();
  });

  it('sends at once for a known passenger, shows only the tapped button busy, and ignores taps until it answers', async () => {
    const sending = deferred<string>();
    checkIn.mockReturnValue(sending.promise);
    await nearA(trip({ passenger: true }));
    await press(byLabel('Lit: Candy Lane is lit tonight')!);
    expect(container.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Is Candy Lane lit?');
    expect(byLabel('Lit: Candy Lane is lit tonight')!.getAttribute('aria-busy')).toBe('true');
    expect(byLabel('Dark: Candy Lane is dark tonight')!.getAttribute('aria-busy')).toBe('false');
    await press(byLabel('Dark: Candy Lane is dark tonight')!);
    expect(session).toHaveBeenCalledTimes(1);
    expect(checkIn).toHaveBeenCalledTimes(1);
    await act(async () => sending.resolve('Thanks! Marked lit tonight.'));
    expect(byLabel('Lit: Candy Lane is lit tonight')!.getAttribute('aria-busy')).toBe('false');
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Thanks! Marked lit tonight.');
    expect(document.activeElement).toBe(document.body);
  });

  it('shows Dark busy while a dark report is sent, and clears the last answer as the next report starts', async () => {
    await nearA(trip({ passenger: true }));
    await press(byLabel('Lit: Candy Lane is lit tonight')!);
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Thanks! Marked lit tonight.');
    const sending = deferred<string>();
    checkIn.mockReturnValue(sending.promise);
    await press(byLabel('Dark: Candy Lane is dark tonight')!);
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(byLabel('Dark: Candy Lane is dark tonight')!.getAttribute('aria-busy')).toBe('true');
    expect(byLabel('Lit: Candy Lane is lit tonight')!.getAttribute('aria-busy')).toBe('false');
    expect(checkIn).toHaveBeenLastCalledWith('a', 'dark');
    await act(async () => sending.resolve('Thanks. Marked dark.'));
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Thanks. Marked dark.');
  });

  it('shows a failed report as an alert in red, in plain words, and does not refresh the map pins', async () => {
    const spy = jest.spyOn(client, 'invalidateQueries');
    checkIn.mockRejectedValue(new TypeError('Failed to fetch'));
    await nearA(trip({ passenger: true }));
    await press(byLabel('Lit: Candy Lane is lit tonight')!);
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('No signal here, so that did not send. Try again in a moment.');
    expect(style(alert)).toBe('color: rgb(214, 90, 90); font-size: 15px;');
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    expect(byLabel('Lit: Candy Lane is lit tonight')!.getAttribute('aria-busy')).toBe('false');
  });

  it('sends a visitor with no session to sign in and back to drive mode', async () => {
    session.mockResolvedValue(null);
    await nearA(trip({ passenger: true }));
    await press(byLabel('Lit: Candy Lane is lit tonight')!);
    expect(nav.push).toHaveBeenCalledWith('/login?next=%2Fdrive');
    expect(checkIn).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(byLabel('Lit: Candy Lane is lit tonight')!.getAttribute('aria-busy')).toBe('false');
  });

  it('clears the answer when the card is moved by hand', async () => {
    await nearA(trip({ passenger: true }));
    await press(byLabel('Lit: Candy Lane is lit tonight')!);
    expect(container.querySelector('[role="status"]')).not.toBeNull();
    await press(byLabel('Skip to the next stop')!);
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});

describe('DriveMode stations', () => {
  const bare = (over: Partial<Trip> = {}) => {
    const { stations: _none, ...rest } = trip(over);
    return rest as Trip;
  };

  it('looks up the display stops\' stations once and keeps them with the trip', async () => {
    inIds.mockResolvedValue({ data: [{ id: 'a', fm_station: ' 99.9 ' }, { id: 'b', fm_station: null }], error: null });
    await open(bare({ stops: [A, STREET, B] }));
    expect(from).toHaveBeenCalledWith('displays');
    expect(select).toHaveBeenCalledWith('id, fm_station');
    expect(inIds).toHaveBeenCalledWith('id', ['a', 'b']);
    expect(client.getQueryData(['stations', ['a', 'b']])).toEqual({ a: '99.9' });
    expect(kept()!.stations).toEqual({ a: '99.9' });
    expect(setItem).toHaveBeenCalledWith(KEY, JSON.stringify({ ...bare({ stops: [A, STREET, B] }), stations: { a: '99.9' } }));
    await tick();
    expect(byId('drive-fm')!.textContent).toBe('Tune to 99.9 FM');
    await tick(60_000);
    expect(from).toHaveBeenCalledTimes(1);
  });

  it('changes nothing kept on the phone while the lookup for a trip just started is coming back', async () => {
    inIds.mockReturnValue(new Promise(() => {}));
    client.setQueryData([KEY], bare());
    await open(bare());
    expect(inIds).toHaveBeenCalledWith('id', ['a', 'b', 'c']);
    expect(kept()).toEqual(bare());
    expect(setItem).not.toHaveBeenCalled();
  });

  it('asks for no stations when the trip already has them, has only streets, or the app has no database', async () => {
    await open(trip());
    expect(from).not.toHaveBeenCalled();
    reopen();
    await open(bare({ stops: [STREET] }));
    expect(from).not.toHaveBeenCalled();
    reopen();
    mockConfigured = false;
    await open(bare());
    expect(from).not.toHaveBeenCalled();
  });

  it('tries a failed station lookup again every 10 seconds until it works, and stops when the screen closes', async () => {
    inIds.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await open(bare());
    expect(from).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(['stations', ['a', 'b', 'c']])!.status).toBe('error');
    expect(kept()!.stations).toBeUndefined();
    await tick(9_999);
    expect(from).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(from).toHaveBeenCalledTimes(2);
    inIds.mockResolvedValue({ data: [{ id: 'c', fm_station: '88.5' }], error: null });
    await tick(10_000);
    await tick(10);
    expect(from).toHaveBeenCalledTimes(3);
    expect(kept()!.stations).toEqual({ c: '88.5' });
    await tick(30_000);
    expect(from).toHaveBeenCalledTimes(3);

    reopen();
    inIds.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await open(bare());
    expect(from).toHaveBeenCalledTimes(4);
    unmount();
    await tick(30_000);
    expect(from).toHaveBeenCalledTimes(4);
  });

  it('keeps stations the trip gained elsewhere while the lookup was coming back', async () => {
    const answer = deferred<{ data: { id: string; fm_station: string }[]; error: null }>();
    inIds.mockReturnValue(answer.promise);
    function Elsewhere() {
      const loaded = client.getQueryState(['stations', ['a', 'b', 'c']])?.status === 'success';
      useLayoutEffect(() => {
        if (loaded) client.setQueryData([KEY], trip({ stations: { a: '107.1' } }));
      }, [loaded]);
      return null;
    }
    getItem.mockResolvedValue(JSON.stringify(bare()));
    const ui = () => <QueryClientProvider client={client}><DriveMode /><Elsewhere /></QueryClientProvider>;
    const view = await render(ui());
    container = view.container;
    await tick();
    await act(async () => answer.resolve({ data: [{ id: 'a', fm_station: '99.9' }], error: null }));
    await tick();
    await view.rerender(ui());
    await tick();
    expect(kept()!.stations).toEqual({ a: '107.1' });
  });
});
