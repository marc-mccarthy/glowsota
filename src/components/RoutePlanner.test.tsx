import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ComponentProps, createRef } from 'react';
import { type HostInstance, Linking, View } from 'react-native';

import { useAnnounce } from '@/lib/announce';
import { newTrip } from '@/lib/drive';
import { findTreat } from '@/lib/geocoder';
import type { Located } from '@/lib/location';
import { type Places, type PlannedRoute, planRoute, type RouteRequest, routeRequest, type RouteStop, type Settings } from '@/lib/route';
import { router, withTimeout } from '@/lib/router';
import { supabase } from '@/lib/supabase';
import { s, screenReaderOnly } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

import { type Opening, RoutePlanner } from './RoutePlanner';

let mockConfigured = true;
let mockPick = { lng: -93.4, lat: 44.8 };
const mockStartDrive = jest.fn();
const mockNow = new Date(2026, 11, 21, 16, 0).getTime();

jest.mock('@/components/Button', () => ({
  Button: ({ title, onPress, ...rest }: { title: string; onPress?: () => void }) =>
    jest.requireActual('react').createElement('button', { 'data-button': title, 'data-props': JSON.stringify(rest), onClick: onPress }, title),
}));
jest.mock('@/components/DriveMode', () => ({ useStartDrive: () => mockStartDrive }));
jest.mock('@/components/PopularTours', () => {
  const { createElement } = jest.requireActual('react');
  return {
    YourTours: (props: object) => createElement('div', { 'data-testid': 'your-tours', 'data-props': JSON.stringify(props) }),
    PopularTours: (props: object) => createElement('div', { 'data-testid': 'popular-tours', 'data-props': JSON.stringify(props) }),
  };
});
jest.mock('@/components/RouteParts', () => {
  const { createElement } = jest.requireActual('react');
  return {
    StopRow: ({ onOpen, ...rest }: { onOpen: (stop: unknown) => void; stop: unknown }) =>
      createElement('button', { 'data-stop': true, 'data-props': JSON.stringify(rest), onClick: () => onOpen(rest.stop) }),
    RouteActions: (props: object) => createElement('div', { 'data-testid': 'route-actions', 'data-props': JSON.stringify(props) }),
  };
});
jest.mock('@/components/SaveTour', () => ({
  SaveTour: (props: object) => jest.requireActual('react').createElement('div', { 'data-testid': 'save-tour', 'data-props': JSON.stringify(props) }),
}));
jest.mock('@/components/SearchBox', () => {
  const { createElement } = jest.requireActual('react');
  return {
    SearchBox: ({ onChoose, onClear, ...rest }: { onChoose: (row: object) => void; onClear: () => void; label: string }) =>
      createElement(
        'div',
        { 'data-search': rest.label, 'data-props': JSON.stringify(rest) },
        createElement('button', { 'data-choose': true, onClick: () => onChoose({ kind: 'place', id: 'picked', label: `${rest.label} pick`, ...mockPick }) }),
        createElement('button', { 'data-clear': true, onClick: () => onClear() }),
      ),
  };
});
jest.mock('@/lib/announce', () => ({ useAnnounce: jest.fn() }));
jest.mock('@/lib/clock', () => ({ useNow: () => new Date(mockNow) }));
jest.mock('@/lib/geocoder', () => ({ findTreat: jest.fn() }));
jest.mock('@/lib/route', () => ({ ...jest.requireActual('@/lib/route'), planRoute: jest.fn() }));
jest.mock('@/lib/router', () => ({ ...jest.requireActual('@/lib/router'), router: { table: jest.fn(), path: jest.fn() }, withTimeout: jest.fn() }));
jest.mock('@/lib/supabase', () => ({
  get configured() {
    return mockConfigured;
  },
  supabase: { rpc: jest.fn() },
}));

const plan = planRoute as jest.Mock;
const announce = useAnnounce as jest.Mock;
const treatFinder = findTreat as jest.Mock;
const timeLimit = withTimeout as jest.Mock;
const rpc = supabase.rpc as jest.Mock;

const BOX = { minLng: -93.3, minLat: 44.9, maxLng: -93.2, maxLat: 45 };
const CENTER = { lng: -93.25, lat: 44.95 };
const ME = { lng: -93.21, lat: 44.91 };
const HOME = { lng: -93.5, lat: 44.7 };
const OFF: Located = { state: 'off', point: null };
const ON: Located = { state: 'on', point: ME };
const DEFAULTS: Settings = { where: 'area', goal: 'popular', minutes: 60, travel: 'drive', miles: 5, detour: 1 };
const NOWHERE: Places = { box: null, me: null, home: null, place: null, from: null, to: null };
const A: RouteStop = { kind: 'display', id: 'a', slug: 'a', title: 'Candy Lane', city: 'Edina', lng: -93.24, lat: 44.94, displays: 1, lit: 1, popular: 1, lights: 1 };
const B: RouteStop = { ...A, kind: 'street', id: 'b', slug: null, title: 'Elm Street', lat: 44.96, displays: 4 };
const TREAT = { lng: -93.23, lat: 44.97, name: 'Cocoa Bar', address: '12 Main St', hoursUrl: 'https://example.test/hours' };

const route = (over: Partial<PlannedRoute> = {}): PlannedRoute => ({
  stops: [A, B], seconds: 1800, meters: 4828, line: { type: 'LineString', coordinates: [] }, displays: 5, lit: 2, estimated: false, ...over,
});
const SUMMARY = '2 stops · 30 min · 3.0 mi · 5 displays, 2 lit tonight';
const want = (set: Partial<Settings>, at: Partial<Places> = {}) => routeRequest({ ...DEFAULTS, ...set }, { ...NOWHERE, ...at }) as RouteRequest;

type Props = ComponentProps<typeof RoutePlanner>;
const onRoute = jest.fn();
const onOpenStop = jest.fn();
const onClose = jest.fn();
const onAskLocation = jest.fn();
const props = (over: Partial<Props> = {}): Props => ({
  box: BOX, located: OFF, onAskLocation, home: null, searched: null, season: 'christmas', quick: 0, onRoute, onOpenStop, onClose, returnTo: '/?plan=1', ...over,
});

let client: QueryClient;
let container: HTMLElement;
let rerender: (over?: Partial<Props>) => Promise<void>;
let unmount: () => void;
let openURL: jest.SpiedFunction<typeof Linking.openURL>;

const tick = (ms = 0) => act(() => jest.advanceTimersByTimeAsync(ms));
const style = (el: Element | null | undefined) => el?.getAttribute('style');
const json = (el: Element | null | undefined) => JSON.parse(el!.getAttribute('data-props')!);
const byId = (id: string) => container.querySelector(`[data-testid="${id}"]`);
const planner = () => [...byId('route-planner')!.children];
const form = () => container.querySelector('[data-button^="Plan"]')!.parentElement!;
const group = (title: string) => container.querySelector(`[role="group"][aria-label="${title}"]`);
const groups = () => [...container.querySelectorAll('[role="group"]')].map((g) => g.getAttribute('aria-label'));
const chips = (title: string) => [...group(title)!.querySelectorAll('[role="button"]')].map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`);
const names = (title: string) => [...group(title)!.querySelectorAll('[role="button"]')].map((b) => b.getAttribute('aria-label'));
const chip = (name: string) => press(container.querySelector(`[role="button"][aria-label="${name}"]`)!);
const button = (title: string) => container.querySelector(`[data-button="${title}"]`);
const search = (label: string) => container.querySelector(`[data-search="${label}"]`);
const choose = (label: string, at = mockPick) => {
  mockPick = at;
  return press(search(label)!.querySelector('[data-choose]')!);
};
const go = async (title = 'Plan route') => {
  await press(button(title)!);
  await tick();
};
const atoms = (el: Element | null | undefined) => el!.className.split(' ').filter((name) => name.startsWith('r-')).sort();
const probe = async (look: object) => atoms((await render(<View style={look} />)).container.firstElementChild);
const lastReq = () => plan.mock.calls[plan.mock.calls.length - 1][0] as RouteRequest;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function show(over: Partial<Props> = {}) {
  const ui = (now: Partial<Props>) => <QueryClientProvider client={client}><RoutePlanner {...props(now)} /></QueryClientProvider>;
  const view = await render(ui(over));
  container = view.container;
  unmount = view.unmount;
  rerender = async (next = {}) => {
    await view.rerender(ui({ ...over, ...next }));
    await tick();
  };
  await tick();
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockConfigured = true;
  mockPick = { lng: -93.4, lat: 44.8 };
  client = new QueryClient();
  plan.mockResolvedValue(route());
  timeLimit.mockReturnValue({ limited: true });
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('RoutePlanner choices', () => {
  it('opens on a plan for this map area with the usual choices and the tour lists below', async () => {
    const backRef = createRef<HostInstance>();
    await show({ backRef });
    expect(style(byId('route-planner'))).toBe('gap: 14px;');
    const [back, choices, status, yours, popular] = planner();
    expect(planner()).toHaveLength(5);
    expect(back.getAttribute('role')).toBe('button');
    expect(back.textContent).toBe('‹ Back to the map');
    expect(style(back)).toBe('min-height: 44px; justify-content: center; align-self: flex-start;');
    expect(backRef.current).toBe(back);
    expect(choices).toBe(form());
    expect(style(choices)).toBe('gap: 14px;');
    expect(choices.firstElementChild!.getAttribute('role')).toBe('heading');
    expect([...choices.children].map((el) => el.textContent)).toEqual([
      'Plan a lights route',
      'WhereThis map areaAround meAround a placeStart to finish',
      'GoalMost popularMost lightsDate night',
      'The best-loved displays: stars and lit check-ins.',
      'Time30 min60 min90 minNo limit',
      'TravelDriveWalk',
      'Plan route',
    ]);
    expect(groups()).toEqual(['Where', 'Goal', 'Time', 'Travel']);
    expect(chips('Where')).toEqual(['This map area*', 'Around me', 'Around a place', 'Start to finish']);
    expect(names('Where')).toEqual(['This map area', 'Around me', 'Around a place', 'Start to finish']);
    expect(chips('Goal')).toEqual(['Most popular*', 'Most lights', 'Date night']);
    expect(chips('Time')).toEqual(['30 min', '60 min*', '90 min', 'No limit']);
    expect(chips('Travel')).toEqual(['Drive*', 'Walk']);
    expect(json(button('Plan route'))).toEqual({ busy: false });
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(style(status)).toBe('gap: 14px;');
    expect(status.childElementCount).toBe(0);
    expect(yours).toBe(byId('your-tours'));
    expect(popular).toBe(byId('popular-tours'));
    expect(json(popular)).toEqual({ near: CENTER, season: 'christmas' });
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(plan).not.toHaveBeenCalled();
    expect(onRoute).toHaveBeenCalledTimes(1);
    expect(onRoute).toHaveBeenCalledWith(null);
    expect(announce).toHaveBeenLastCalledWith(null, null);
    await press(back);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('labels each group of choices and lays its chips out in a wrapping row', async () => {
    await show();
    const where = group('Where')!;
    expect(style(where)).toBe('gap: 6px;');
    const [title, row] = [...where.children];
    expect(title.textContent).toBe('Where');
    expect(style(title)).toBe('font-weight: 600;');
    expect(atoms(title)).toEqual(await probe(s.dim));
    expect(atoms(row)).toEqual(await probe(s.row));
  });

  it('ranks the popular tours near the person when their location is known', async () => {
    await show({ located: ON, season: 'halloween' });
    expect(json(byId('popular-tours'))).toEqual({ near: ME, season: 'halloween' });
  });

  it('ranks the popular tours nowhere in particular before the map has an area', async () => {
    await show({ box: null });
    expect(json(byId('popular-tours'))).toEqual({ near: null, season: 'christmas' });
  });

  it('offers Around home only to someone with a saved home', async () => {
    await show({ home: HOME });
    expect(chips('Where')).toEqual(['This map area*', 'Around me', 'Around home', 'Around a place', 'Start to finish']);
    await chip('Around home');
    expect(chips('Where')).toEqual(['This map area', 'Around me', 'Around home*', 'Around a place', 'Start to finish']);
  });

  it('asks how far to look once the plan is around a point', async () => {
    await show();
    await chip('Around me');
    expect(chips('Where')).toEqual(['This map area', 'Around me*', 'Around a place', 'Start to finish']);
    expect(groups()).toEqual(['Where', 'Distance', 'Goal', 'Time', 'Travel']);
    expect(chips('Distance')).toEqual(['1 mile', '3 miles', '5 miles*', '10 miles', '25 miles']);
    expect(names('Distance')).toEqual(['Within 1 mile', 'Within 3 miles', 'Within 5 miles', 'Within 10 miles', 'Within 25 miles']);
    expect(container.querySelector('[data-search]')).toBeNull();
    await chip('Within 10 miles');
    expect(chips('Distance')).toEqual(['1 mile', '3 miles', '5 miles', '10 miles*', '25 miles']);
    await chip('This map area');
    expect(groups()).toEqual(['Where', 'Goal', 'Time', 'Travel']);
  });

  it('searches for the place to plan around, near the last place chosen or else the person', async () => {
    await show({ located: ON });
    await chip('Around a place');
    expect(groups()).toEqual(['Where', 'Distance', 'Goal', 'Time', 'Travel']);
    expect(container.querySelectorAll('[data-search]')).toHaveLength(1);
    expect(json(search('Place to plan around'))).toEqual({ near: ME, label: 'Place to plan around', placeholder: 'Search a place or address', listHeight: 260 });
    await choose('Place to plan around');
    expect(json(search('Place to plan around')).near).toEqual({ lng: -93.4, lat: 44.8, label: 'Place to plan around pick' });
    await press(search('Place to plan around')!.querySelector('[data-clear]')!);
    expect(json(search('Place to plan around')).near).toEqual(ME);
  });

  it('starts from the place searched on the map, or the one the Tonight card used', async () => {
    const searched = { lng: -93.6, lat: 44.6, label: 'Edina' };
    await show({ searched });
    await chip('Around a place');
    expect(json(search('Place to plan around')).near).toEqual(searched);
    cleanup();
    const place = { lng: -93.7, lat: 44.5, label: 'Hopkins' };
    await show({ searched, opening: { settings: { ...DEFAULTS, where: 'place' }, place, tonight: false, driveOnly: false } });
    expect(json(search('Place to plan around')).near).toEqual(place);
  });

  it('asks for a start, a finish and how far off the way for a trip', async () => {
    await show();
    await chip('Start to finish');
    expect(groups()).toEqual(['Where', 'How far off the way', 'Goal', 'Time', 'Travel']);
    expect(chips('How far off the way')).toEqual(['1 mile*', '3 miles', '5 miles']);
    expect(names('How far off the way')).toEqual(['Up to 1 mile off the way', 'Up to 3 miles off the way', 'Up to 5 miles off the way']);
    const [start, finish] = [...container.querySelectorAll('[data-search]')];
    expect(container.querySelectorAll('[data-search]')).toHaveLength(2);
    expect(style(start.parentElement)).toBe('gap: 8px;');
    expect(json(start)).toEqual({ near: null, label: 'Start', placeholder: 'Start: search a place', listHeight: 260 });
    expect(json(finish)).toEqual({ near: null, label: 'Finish', placeholder: 'Finish: search a place', listHeight: 260 });
    await chip('Up to 3 miles off the way');
    expect(chips('How far off the way')).toEqual(['1 mile', '3 miles*', '5 miles']);
  });

  it('offers the person\'s location as the trip\'s start and searches the finish near the chosen start', async () => {
    await show({ located: ON });
    await chip('Start to finish');
    expect(json(search('Start'))).toEqual({ near: ME, label: 'Start', placeholder: 'Start: my location', listHeight: 260 });
    expect(json(search('Finish')).near).toEqual(ME);
    await choose('Start');
    expect(json(search('Finish')).near).toEqual({ lng: -93.4, lat: 44.8, label: 'Start pick' });
    expect(json(search('Start')).near).toEqual(ME);
    await press(search('Start')!.querySelector('[data-clear]')!);
    expect(json(search('Finish')).near).toEqual(ME);
  });

  it('explains each goal, and makes Date night a walk of an hour at most', async () => {
    await show();
    const hint = () => group('Goal')!.nextElementSibling!.textContent;
    await chip('90 min');
    expect(chips('Time')).toEqual(['30 min', '60 min', '90 min*', 'No limit']);
    await chip('No limit');
    expect(chips('Time')).toEqual(['30 min', '60 min', '90 min', 'No limit*']);
    await chip('Walk');
    expect(chips('Travel')).toEqual(['Drive', 'Walk*']);
    await chip('Drive');
    await chip('Most lights');
    expect(chips('Goal')).toEqual(['Most popular', 'Most lights*', 'Date night']);
    expect(hint()).toBe('The most lit houses per minute, so bright streets win.');
    expect(chips('Travel')).toEqual(['Drive*', 'Walk']);
    await chip('Date night');
    expect(chips('Goal')).toEqual(['Most popular', 'Most lights', 'Date night*']);
    expect(hint()).toBe('A walk past walk-throughs and photo spots, ending at a cafe or dessert place nearby.');
    expect(chips('Time')).toEqual(['30 min', '60 min*']);
    expect(chips('Travel')).toEqual(['Walk*']);
    await chip('Start to finish');
    expect(hint()).toBe('A walk past walk-throughs and photo spots, ending at your finish.');
    await chip('Most popular');
    expect(hint()).toBe('The best-loved displays: stars and lit check-ins.');
    expect(chips('Time')).toEqual(['30 min', '60 min*', '90 min', 'No limit']);
    expect(chips('Travel')).toEqual(['Drive', 'Walk*']);
  });

  it('opens from the Tonight card with its settings and tonight\'s note', async () => {
    const opening: Opening = { settings: { where: 'me', goal: 'lights', minutes: 60, travel: 'drive', miles: 10, detour: 1 }, place: null, tonight: true, driveOnly: false };
    await show({ opening, located: ON });
    expect(chips('Where')).toEqual(['This map area', 'Around me*', 'Around a place', 'Start to finish']);
    expect(chips('Distance')).toEqual(['1 mile', '3 miles', '5 miles', '10 miles*', '25 miles']);
    expect(chips('Goal')).toEqual(['Most popular', 'Most lights*', 'Date night']);
    expect(chips('Travel')).toEqual(['Drive*', 'Walk']);
    expect([...form().children].map((el) => el.textContent).slice(-3)).toEqual([
      'Tonight: only lights seen this season, not reported dark, and on when you get there.', 'TravelDriveWalk', 'Plan route',
    ]);
    expect(form().textContent).not.toContain('Too cold');
    expect(plan).not.toHaveBeenCalled();
    await go();
    expect(lastReq()).toEqual({ ...want({ where: 'me', goal: 'lights', miles: 10 }, { me: ME }), tonight: true });
  });

  it('plans a one-way place route as a loop when it opened from the Tonight card', async () => {
    const place = { lng: -93.7, lat: 44.5, label: 'Hopkins' };
    await show({ opening: { settings: { ...DEFAULTS, where: 'place' }, place, tonight: true, driveOnly: false } });
    await go();
    expect(lastReq()).toEqual({ ...want({ where: 'place' }, { place }), tonight: true, finish: place });
  });

  it('offers only driving, and no Date night, on a night too cold to walk', async () => {
    await show({ opening: { settings: { ...DEFAULTS, where: 'me' }, place: null, tonight: true, driveOnly: true } });
    expect(chips('Goal')).toEqual(['Most popular*', 'Most lights']);
    expect(chips('Travel')).toEqual(['Drive*']);
    expect([...form().children].map((el) => el.textContent).slice(-2)).toEqual(['Too cold to walk tonight, so walking and Date night are off.', 'Plan route']);
  });

  it('says nothing about tonight or the cold when it was opened from the map', async () => {
    await show();
    expect(form().textContent).not.toContain('Tonight:');
    expect(form().textContent).not.toContain('Too cold');
  });
});

describe('RoutePlanner planning', () => {
  it('plans the map area when asked, shows it is working, then puts the route above the choices', async () => {
    const planning = deferred<PlannedRoute>();
    plan.mockReturnValue(planning.promise);
    await show();
    await go();
    expect(plan).toHaveBeenCalledTimes(1);
    expect(lastReq()).toEqual(want({}, { box: BOX }));
    expect(lastReq()).toMatchObject({ where: 'area', start: CENTER, finish: null, meters: 0 });
    expect(client.getQueryCache().findAll({ queryKey: ['route', lastReq(), 'christmas'], exact: true })).toHaveLength(1);
    const status = container.querySelector('[role="status"]')!;
    expect(status.childElementCount).toBe(1);
    const working = status.firstElementChild!;
    expect(working.textContent).toBe('Planning your route…');
    expect(atoms(working)).toEqual(await probe(s.row));
    expect(working.querySelector('[role="progressbar"] circle')!.getAttribute('style')).toContain('stroke: #ffd166');
    expect(json(button('Plan route'))).toEqual({ busy: true });
    expect(byId('route-result')).toBeNull();
    expect(planner()).toHaveLength(5);

    await act(async () => planning.resolve(route()));
    await tick();
    const [, live, result, choices] = planner();
    expect(planner()).toHaveLength(4);
    expect(live.getAttribute('role')).toBe('status');
    expect(live.childElementCount).toBe(1);
    expect(live.textContent).toBe(`Your lights route: ${SUMMARY}`);
    const hidden = (await render(<View style={screenReaderOnly} />)).container.firstElementChild!;
    expect(style(hidden)).toContain('position: absolute');
    expect(style(live.firstElementChild)).toBe(style(hidden));
    expect(result).toBe(byId('route-result'));
    expect(choices).toBe(form());
    expect(choices.firstElementChild!.textContent).toBe('Change the route');
    expect(json(button('Plan for this map area again'))).toEqual({ busy: false });
    expect(button('Plan route')).toBeNull();
    expect(byId('your-tours')).toBeNull();
    expect(byId('popular-tours')).toBeNull();
    expect(onRoute).toHaveBeenLastCalledWith(route());
    expect(announce).toHaveBeenLastCalledWith(`Your lights route: ${SUMMARY}`, route());
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('gives the planner the routing service with a time limit, tonight\'s candidates from the database and a treat search that gives up', async () => {
    plan.mockReturnValue(new Promise(() => {}));
    await show({ season: 'halloween' });
    await go();
    const [req, deps, signal] = plan.mock.calls[0];
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(timeLimit).toHaveBeenCalledWith(router, signal);
    expect(deps.router).toEqual({ limited: true });

    const abortSignal = jest.fn().mockResolvedValue({ data: [A, B], error: null });
    rpc.mockReturnValue({ abortSignal });
    await expect(deps.candidates(req.area, 800, 'lights', true)).resolves.toEqual([A, B]);
    expect(rpc).toHaveBeenCalledWith('route_stops', { p_area: req.area, p_meters: 800, p_goal: 'lights', p_season: 'halloween', p_limit: 60, p_tonight: true });
    expect(abortSignal).toHaveBeenCalledWith(signal);
    const down = { message: 'down' };
    abortSignal.mockResolvedValue({ data: null, error: down });
    await expect(deps.candidates(req.area, 800, 'lights', false)).rejects.toBe(down);

    treatFinder.mockResolvedValue(TREAT);
    await expect(deps.treat(A)).resolves.toBe(TREAT);
    const [at, limit] = treatFinder.mock.calls[0] as [RouteStop, AbortSignal];
    expect(at).toBe(A);
    expect(limit.aborted).toBe(false);
    await act(() => client.cancelQueries());
    expect(signal.aborted).toBe(true);
    expect(limit.aborted).toBe(true);
  });

  it('takes the map area at the moment of asking, so the map moving to show the route never plans again', async () => {
    await show();
    await go();
    const moved = { minLng: -94.3, minLat: 43.9, maxLng: -94.2, maxLat: 44 };
    await rerender({ box: moved });
    expect(plan).toHaveBeenCalledTimes(1);
    expect(byId('route-result')).not.toBeNull();
    await go('Plan for this map area again');
    expect(plan).toHaveBeenCalledTimes(2);
    expect(lastReq()).toEqual(want({}, { box: moved }));
  });

  it('plans again with the changed choices, keeping the last route on screen meanwhile', async () => {
    await show();
    await go();
    const planning = deferred<PlannedRoute>();
    plan.mockReturnValue(planning.promise);
    await chip('90 min');
    await tick();
    expect(plan).toHaveBeenCalledTimes(2);
    expect(lastReq()).toEqual(want({ minutes: 90 }, { box: BOX }));
    expect(byId('route-summary')!.textContent).toBe(SUMMARY);
    expect(json(button('Plan for this map area again'))).toEqual({ busy: true });
    expect(container.querySelector('[role="status"]')!.textContent).toBe(`Your lights route: ${SUMMARY}`);
    await act(async () => planning.resolve(route({ stops: [A], displays: 1, lit: 0 })));
    await tick();
    expect(byId('route-summary')!.textContent).toBe('1 stop · 30 min · 3.0 mi · 1 display');
  });

  it('does not ask again for a plan it already has', async () => {
    await show();
    await go();
    unmount();
    await tick(4 * 60_000);
    await show();
    await go();
    expect(byId('route-result')).not.toBeNull();
    expect(plan).toHaveBeenCalledTimes(1);
  });

  it('plans for the person\'s spot when they are inside the map area', async () => {
    await show({ located: ON });
    await go();
    expect(lastReq()).toEqual(want({}, { box: BOX, me: ME }));
    expect(lastReq().start).toEqual(ME);
  });

  it('plans around home, the searched place and along a trip with the places chosen', async () => {
    await show({ home: HOME, located: ON });
    await chip('Around home');
    await chip('Within 3 miles');
    await go();
    expect(lastReq()).toEqual(want({ where: 'home', miles: 3 }, { home: HOME }));
    expect(button('Plan for this map area again')).toBeNull();
    expect(json(button('Plan route'))).toEqual({ busy: false });

    await chip('Around a place');
    await tick();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Search for a place to plan around.');
    await choose('Place to plan around');
    await tick();
    const place = { lng: -93.4, lat: 44.8, label: 'Place to plan around pick' };
    expect(lastReq()).toEqual(want({ where: 'place', miles: 3 }, { place }));

    await chip('Start to finish');
    await chip('Up to 5 miles off the way');
    await choose('Finish', { lng: -93.1, lat: 44.99 });
    await tick();
    const to = { lng: -93.1, lat: 44.99, label: 'Finish pick' };
    expect(lastReq()).toEqual(want({ where: 'trip', miles: 3, detour: 5 }, { me: ME, to }));
    await choose('Start', { lng: -93.3, lat: 44.85 });
    await tick();
    const from = { lng: -93.3, lat: 44.85, label: 'Start pick' };
    expect(lastReq()).toEqual(want({ where: 'trip', miles: 3, detour: 5 }, { me: ME, from, to }));
    expect(lastReq().start).toEqual(from);
    await press(search('Finish')!.querySelector('[data-clear]')!);
    await tick();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Choose where you are going.');
  });

  it('plans this map area at once for the map\'s Best route here button, each time it is pressed', async () => {
    await show({ quick: 1, opening: { settings: { ...DEFAULTS, where: 'me', minutes: 30 }, place: null, tonight: false, driveOnly: false } });
    expect(plan).toHaveBeenCalledTimes(1);
    expect(lastReq()).toEqual(want({ minutes: 30 }, { box: BOX }));
    expect(chips('Where')).toEqual(['This map area*', 'Around me', 'Around a place', 'Start to finish']);
    const moved = { minLng: -94.3, minLat: 43.9, maxLng: -94.2, maxLat: 44 };
    await rerender({ quick: 1, box: moved });
    expect(plan).toHaveBeenCalledTimes(1);
    await chip('Around me');
    await rerender({ quick: 2, box: moved });
    expect(plan).toHaveBeenCalledTimes(2);
    expect(lastReq()).toEqual(want({ minutes: 30 }, { box: moved }));
    expect(chips('Where')).toEqual(['This map area*', 'Around me', 'Around a place', 'Start to finish']);
  });

  it('says what is missing only once asked, and takes the route off the map when the choices no longer make one', async () => {
    await show({ box: null });
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await go();
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Move the map to the area you want to see.');
    expect(atoms(alert.parentElement)).toEqual(await probe(s.card));
    expect(alert.parentElement!.childElementCount).toBe(1);
    expect(planner().indexOf(alert.parentElement!)).toBe(2);
    expect(container.querySelector('[role="status"]')!.childElementCount).toBe(0);
    expect(json(button('Plan route'))).toEqual({ busy: false });
    expect(plan).not.toHaveBeenCalled();

    await rerender({ box: BOX });
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Move the map to the area you want to see.');
    await go();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(byId('route-result')).not.toBeNull();
    onRoute.mockClear();
    await chip('Around me');
    await tick();
    expect(byId('route-result')).toBeNull();
    expect(onRoute).toHaveBeenLastCalledWith(null);
    expect(form().firstElementChild!.textContent).toBe('Plan a lights route');
    expect(json(button('Plan route'))).toEqual({ busy: false });
    expect(announce).toHaveBeenLastCalledWith(null, null);
    expect(planner().map((el) => el.getAttribute('data-testid') ?? el.getAttribute('role'))).toEqual(['button', null, null, 'status', 'your-tours', 'popular-tours']);
  });

  it('offers to use the person\'s location when a plan around them or a trip lacks it', async () => {
    await show();
    await chip('Around me');
    await go();
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Turn on your location to plan a route around you.');
    expect(alert.parentElement!.childElementCount).toBe(2);
    expect(json(button('Use my location'))).toEqual({ ghost: true, disabled: false });
    await press(button('Use my location')!);
    expect(onAskLocation).toHaveBeenCalledTimes(1);

    await rerender({ located: { state: 'asking', point: null } });
    expect(button('Use my location')).toBeNull();
    expect(json(button('Finding you…'))).toEqual({ ghost: true, disabled: true });

    await rerender({ located: { state: 'refused', point: null } });
    expect(json(button('Use my location'))).toEqual({ ghost: true, disabled: false });
    await chip('Start to finish');
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Choose where you start, or turn on your location.');
    expect(json(button('Use my location'))).toEqual({ ghost: true, disabled: false });

    await rerender({ located: ON });
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Choose where you are going.');
    expect(button('Use my location')).toBeNull();
    await chip('Around me');
    await tick();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(lastReq()).toEqual(want({ where: 'me' }, { me: ME }));
  });

  it('does not offer the location for a problem it cannot solve', async () => {
    await show();
    await chip('Around a place');
    await go();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Search for a place to plan around.');
    expect(button('Use my location')).toBeNull();
    cleanup();
    await show({ opening: { settings: { ...DEFAULTS, where: 'home' }, place: null, tonight: false, driveOnly: false } });
    await go();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Save your home in the near-you list to plan around it.');
    expect(button('Use my location')).toBeNull();
    cleanup();
    await show({ box: null });
    await go();
    expect(button('Use my location')).toBeNull();
  });

  it('says when no display is within reach, keeps the choices first and still reports the empty route', async () => {
    const none = route({ stops: [], seconds: 0, meters: 0, displays: 0, lit: 0 });
    plan.mockResolvedValue(none);
    await show();
    await go();
    const [, choices, status] = planner();
    expect(planner()).toHaveLength(5);
    expect(choices).toBe(form());
    expect(choices.firstElementChild!.textContent).toBe('Plan a lights route');
    expect(status.childElementCount).toBe(1);
    expect(status.textContent).toBe('No displays within reach here. Try more time, a wider distance or another area.');
    expect(atoms(status.firstElementChild)).toEqual(await probe(s.card));
    expect(byId('route-result')).toBeNull();
    expect(byId('popular-tours')).not.toBeNull();
    expect(json(button('Plan for this map area again'))).toEqual({ busy: false });
    expect(onRoute).toHaveBeenLastCalledWith(none);
    expect(announce).toHaveBeenLastCalledWith('No displays within reach here. Try more time, a wider distance or another area.', none);
  });

  it('words an empty trip as no time to stop on the way, and an empty loop as nothing within reach', async () => {
    const none = route({ stops: [], seconds: 0, meters: 0, displays: 0, lit: 0 });
    plan.mockResolvedValue(none);
    await show({ located: ON });
    await chip('Start to finish');
    await choose('Finish', { lng: -93.1, lat: 44.99 });
    await go();
    expect(container.querySelector('[role="status"]')!.textContent).toBe('No time to stop on the way. Try more time or more miles off the way.');
    expect(announce).toHaveBeenLastCalledWith('No time to stop on the way. Try more time or more miles off the way.', none);
    expect(json(button('Plan route'))).toEqual({ busy: false });
    await chip('Around me');
    await tick();
    expect(lastReq().finish).toEqual(ME);
    expect(container.querySelector('[role="status"]')!.textContent).toBe('No displays within reach here. Try more time, a wider distance or another area.');
  });

  it('reports a failed plan at once and plans again from Try again', async () => {
    plan.mockRejectedValue(new Error('offline'));
    await show();
    await go();
    expect(plan).toHaveBeenCalledTimes(1);
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Could not plan a route. Check your connection and try again.');
    expect(atoms(alert.parentElement)).toEqual(await probe(s.card));
    expect(planner().indexOf(alert.parentElement!)).toBe(3);
    expect(container.querySelector('[role="status"]')!.childElementCount).toBe(0);
    expect(json(button('Try again'))).toEqual({ ghost: true });
    expect(json(button('Plan route'))).toEqual({ busy: false });
    plan.mockResolvedValue(route());
    await press(button('Try again')!);
    await tick();
    expect(plan).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(byId('route-summary')!.textContent).toBe(SUMMARY);
  });

  it('plans nothing when the app has no database set up', async () => {
    mockConfigured = false;
    await show();
    await go();
    expect(plan).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Planning your route…');
  });

  it('tells the map about each route, and that there is none when it closes or its listener changes', async () => {
    await show();
    await go();
    expect(onRoute.mock.calls).toEqual([[null], [route()]]);
    const next = jest.fn();
    await rerender({ onRoute: next });
    expect(onRoute.mock.calls).toEqual([[null], [route()], [null]]);
    expect(next.mock.calls).toEqual([[route()]]);
    unmount();
    expect(next.mock.calls).toEqual([[route()], [null]]);
    expect(onRoute).toHaveBeenCalledTimes(3);
  });
});

describe('RoutePlanner result', () => {
  const planned = async (made: PlannedRoute, over: Partial<Props> = {}, set: () => Promise<void> = async () => {}) => {
    plan.mockResolvedValue(made);
    await show(over);
    await set();
    await go();
    return byId('route-result')!;
  };

  it('lists the stops with Start, the maps links and Save for a one-way area route, with no duplicate React keys', async () => {
    const complaints = jest.spyOn(console, 'error');
    const result = await planned(route(), { season: 'halloween', returnTo: '/?plan=1' });
    const req = want({}, { box: BOX });
    expect(style(result)).toBe('gap: 12px;');
    const [head, list, start, actions, save] = [...result.children];
    expect(result.childElementCount).toBe(5);
    expect(style(head)).toBe('gap: 4px;');
    expect([...head.children].map((el) => el.textContent)).toEqual(['Your lights route', SUMMARY]);
    expect(head.firstElementChild!.getAttribute('role')).toBe('heading');
    expect(head.lastElementChild).toBe(byId('route-summary'));
    expect(byId('route-leave')).toBeNull();
    expect([...list.children].map(json)).toEqual([{ stop: A, n: 1 }, { stop: B, n: 2 }]);
    expect(list.querySelectorAll('[data-stop]')).toHaveLength(2);
    expect(byId('route-treat')).toBeNull();
    await press(list.children[1]);
    expect(onOpenStop).toHaveBeenCalledTimes(1);
    expect(onOpenStop).toHaveBeenCalledWith(B);
    expect(start.getAttribute('data-button')).toBe('Start');
    expect(json(start)).toEqual({ label: 'Start: go stop by stop in drive mode' });
    expect(mockStartDrive).not.toHaveBeenCalled();
    await press(start);
    expect(mockStartDrive).toHaveBeenCalledTimes(1);
    expect(mockStartDrive).toHaveBeenCalledWith(newTrip([A, B], 'drive', CENTER, null));
    expect(actions).toBe(byId('route-actions'));
    expect(json(actions)).toEqual({ points: [A, B], travel: 'drive' });
    expect(save).toBe(byId('save-tour'));
    expect(json(save)).toEqual({ route: route(), req, season: 'halloween', returnTo: '/?plan=1' });
    expect(complaints).not.toHaveBeenCalled();
  });

  it('adds the way back to the start to a loop around the person', async () => {
    const result = await planned(route(), { located: ON }, () => chip('Around me'));
    const then = result.children[1].lastElementChild!;
    expect(result.children[1].childElementCount).toBe(3);
    expect(then.textContent).toBe('Then back to the start');
    expect(style(then)).toBe('padding-left: 42px;');
    expect(atoms(then)).toEqual(await probe(s.dim));
    expect(json(byId('route-actions')).points).toEqual([A, B, ME]);
    await press(button('Start')!);
    expect(mockStartDrive).toHaveBeenCalledWith(newTrip([A, B], 'drive', ME, ME));
  });

  it('says back home for a loop around home, also when a date night finds no cafe', async () => {
    const result = await planned(route(), { home: HOME }, () => chip('Around home'));
    expect(result.children[1].lastElementChild!.textContent).toBe('Then back home');
    await chip('Date night');
    await tick();
    expect(byId('route-result')!.children[1].lastElementChild!.textContent).toBe('Then back home: no cafe or dessert place is a short walk from the last stop.');
  });

  it('says on to the finish for a trip, also on a date night, and when only one of its coordinates matches the start', async () => {
    const pick = async (at: { lng: number; lat: number }) => {
      await choose('Finish', at);
      await tick();
      return byId('route-result')!.children[1].lastElementChild!.textContent;
    };
    await planned(route(), { located: ON }, async () => {
      await chip('Start to finish');
      await choose('Finish', { lng: -93.1, lat: 44.99 });
    });
    expect(byId('route-result')!.children[1].lastElementChild!.textContent).toBe('Then on to your finish');
    expect(json(byId('route-actions')).points).toEqual([A, B, { lng: -93.1, lat: 44.99, label: 'Finish pick' }]);
    expect(await pick({ lng: ME.lng, lat: 44.99 })).toBe('Then on to your finish');
    expect(await pick({ lng: -93.1, lat: ME.lat })).toBe('Then on to your finish');
    expect(await pick(ME)).toBe('Then back to the start');
    await chip('Date night');
    await tick();
    expect(byId('route-result')!.children[1].lastElementChild!.textContent).toBe('Then back to the start: no cafe or dessert place is a short walk from the last stop.');
    expect(await pick({ lng: -93.1, lat: 44.99 })).toBe('Then on to your finish');
  });

  it('ends a date night at the cafe, ringed as on the map, with a link to check its hours', async () => {
    const made = route({ treat: TREAT, estimated: true });
    const result = await planned(made, {}, () => chip('Date night'));
    expect(lastReq()).toEqual(want({ goal: 'date', travel: 'walk' }, { box: BOX }));
    const list = result.children[1];
    expect(list.childElementCount).toBe(3);
    const treat = byId('route-treat')!;
    expect(list.lastElementChild).toBe(treat);
    expect(style(treat)).toBe('flex-direction: row; gap: 12px; margin-top: 8px;');
    const [mark, words] = [...treat.children];
    expect(style(mark)).toBe('width: 30px; align-items: center; padding-top: 2px;');
    expect(style(mark.firstElementChild)).toBe(
      'width: 22px; height: 22px; border-top-left-radius: 11px; border-top-right-radius: 11px; border-bottom-right-radius: 11px; border-bottom-left-radius: 11px; border-top-width: 4px; border-right-width: 4px; border-bottom-width: 4px; border-left-width: 4px; border-top-color: rgb(143, 184, 255); border-right-color: rgb(143, 184, 255); border-bottom-color: rgb(143, 184, 255); border-left-color: rgb(143, 184, 255);',
    );
    expect(style(words)).toBe('flex: 1 1 0%; gap: 2px;');
    expect([...words.children].map((el) => el.textContent)).toEqual(['Finish: warm up at', 'Cocoa Bar', '12 Main St', 'Check hours']);
    expect(style(words.children[1])).toBe('font-weight: 600;');
    expect(atoms(words.children[1])).toEqual(await probe(s.text));
    const link = words.children[3];
    expect(link.getAttribute('role')).toBe('link');
    expect(link.getAttribute('aria-label')).toBe('Check the hours for Cocoa Bar');
    expect(style(link)).toBe('min-height: 44px; justify-content: center; align-self: flex-start;');
    expect(style(link.firstElementChild)).toBe('color: rgb(255, 209, 102); text-decoration: underline;');
    expect(atoms(link.firstElementChild)).toEqual((await probe(s.text)).filter((name) => !name.startsWith('r-color-')));
    expect(openURL).not.toHaveBeenCalled();
    await press(link);
    expect(openURL).toHaveBeenCalledWith('https://example.test/hours');
    expect(json(byId('route-actions'))).toEqual({ points: [A, B, TREAT], travel: 'walk' });
    await press(button('Start')!);
    expect(mockStartDrive).toHaveBeenCalledWith(newTrip([A, B], 'walk', CENTER, TREAT, 'Cocoa Bar'));
    expect(result.firstElementChild!.lastElementChild!.textContent).toBe('Times are estimates; your maps app has the exact walk.');
    expect(result.firstElementChild!.childElementCount).toBe(3);
  });

  it('leaves the address line out for a cafe without one', async () => {
    await planned(route({ treat: { ...TREAT, address: '' } }), {}, () => chip('Date night'));
    expect([...byId('route-treat')!.children[1].children].map((el) => el.textContent)).toEqual(['Finish: warm up at', 'Cocoa Bar', 'Check hours']);
  });

  it('says when to leave for a route planned before dusk, and notes estimated drive times', async () => {
    const leave = new Date(2026, 11, 21, 16, 35).getTime();
    const result = await planned(route({ leave, estimated: true }));
    expect([...result.firstElementChild!.children].map((el) => el.textContent)).toEqual([
      'Your lights route',
      '2 stops · about 30 min · 3.0 mi · 5 displays, 2 lit tonight',
      'Leave at 4:35 pm, as the lights come on.',
      'Times are estimates; your maps app has the exact drive.',
    ]);
    expect(byId('route-leave')).toBe(result.firstElementChild!.children[2]);
  });

  it('drops the leave line once that time has passed', async () => {
    await planned(route({ leave: mockNow - 60_000 }));
    expect(byId('route-leave')).toBeNull();
    expect(byId('route-result')!.firstElementChild!.childElementCount).toBe(2);
  });
});
