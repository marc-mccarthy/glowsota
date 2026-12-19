import { act, renderHook } from '@testing-library/react-native';

import { routeRequest, type PlannedRoute, type RouteRequest } from '@/lib/route';
import { asTonight, clock, coldLine, emptyLine, HIDDEN_KEY, isCold, isEvening, leaveNote, followCenter, nightOf, tonightLine, tonightRequest, tonightSettings, useEvening } from '@/lib/tonight';

const route = (seconds: number, displays: number): PlannedRoute => ({
  stops: [], seconds, meters: 1, line: { type: 'LineString', coordinates: [] }, displays, lit: 0, estimated: false,
});

describe('tonight', () => {
  it('shows from 4 p.m. local time', () => {
    expect(isEvening(new Date(2026, 11, 20, 15, 59))).toBe(false);
    expect(isEvening(new Date(2026, 11, 20, 16, 0))).toBe(true);
    expect(isEvening(new Date(2026, 11, 20, 23, 30))).toBe(true);
    expect(isEvening(new Date(2026, 11, 20, 9, 0))).toBe(false);
  });

  it('plans a 60-minute drive for the most lights that comes back to a start rounded to about 100 m', () => {
    const r = tonightRequest({ lng: -93.123456, lat: 44.987654 }, true, 5);
    expect(r).toMatchObject({
      where: 'me', goal: 'lights', minutes: 60, travel: 'drive', tonight: true,
      start: { lng: -93.123, lat: 44.988 }, finish: { lng: -93.123, lat: 44.988 },
      area: { type: 'Point', coordinates: [-93.123, 44.988] },
    });
    expect(r.meters).toBeCloseTo(5 * 1609.344, 3);
    expect(tonightRequest({ lng: -93, lat: 45 }, false, 10).where).toBe('place');
    expect(tonightSettings(true, 5)).toEqual({ where: 'me', goal: 'lights', minutes: 60, travel: 'drive', miles: 5, detour: 1 });
  });

  it('brings every plan opened from the card back to its start, as the card does', () => {
    const at = { box: { minLng: -93.3, minLat: 44.9, maxLng: -93.2, maxLat: 45 }, me: null, home: null, place: { lng: -93.25, lat: 44.95 }, from: null, to: null };
    const place = routeRequest({ ...tonightSettings(false, 5), where: 'place' }, at) as RouteRequest;
    expect(asTonight(place)).toMatchObject({ tonight: true, finish: { lng: -93.25, lat: 44.95 } });
    const area = routeRequest({ ...tonightSettings(false, 5), where: 'area' }, at) as RouteRequest;
    expect(asTonight(area).finish).toEqual(area.start);
    const trip = { ...place, where: 'trip' as const, finish: { lng: -93.1, lat: 45.1 } };
    expect(asTonight(trip).finish).toEqual({ lng: -93.1, lat: 45.1 });
  });

  it('says how long, how many displays and when the family is home', () => {
    const now = new Date(2026, 11, 20, 19, 23);
    expect(tonightLine(route(52 * 60, 28), now, true)).toBe('52-minute drive · 28 displays · home by 8:15 pm');
    expect(tonightLine(route(30, 1), now, false)).toBe('1-minute drive · 1 display · back by 7:23 pm');
  });

  it('says "about" when the times are the straight-line estimate', () => {
    const now = new Date(2026, 11, 20, 19, 23);
    expect(tonightLine({ ...route(52 * 60, 28), estimated: true }, now, true))
      .toBe('About a 52-minute drive · 28 displays · home by about 8:15 pm');
    const leave = new Date(2026, 11, 20, 20, 0).getTime();
    expect(tonightLine({ ...route(52 * 60, 28), estimated: true, leave }, now, true))
      .toBe('Leave at 8:00 pm · about a 52-minute drive · 28 displays · home by about 8:52 pm');
  });

  it('before dusk, says when to leave and counts home from then', () => {
    const now = new Date(2026, 11, 20, 16, 20);
    const leave = new Date(2026, 11, 20, 17, 5).getTime();
    expect(tonightLine({ ...route(52 * 60, 28), leave }, now, true)).toBe('Leave at 5:05 pm · 52-minute drive · 28 displays · home by 5:57 pm');
    const after = new Date(2026, 11, 20, 17, 30);
    expect(tonightLine({ ...route(52 * 60, 28), leave }, after, true)).toBe('52-minute drive · 28 displays · home by 6:22 pm');
  });

  it('tells the planner when to leave until that time has passed', () => {
    const leave = new Date(2026, 11, 20, 17, 5).getTime();
    expect(leaveNote({ ...route(600, 3), leave }, new Date(2026, 11, 20, 16, 20))).toBe('Leave at 5:05 pm, as the lights come on.');
    expect(leaveNote({ ...route(600, 3), leave }, new Date(2026, 11, 20, 17, 30))).toBeNull();
    expect(leaveNote(route(600, 3), new Date(2026, 11, 20, 16, 20))).toBeNull();
    expect(leaveNote({ ...route(600, 3), leave }, new Date(leave))).toBeNull();
  });

  it('says "yet" about an empty night only before 10 p.m.', () => {
    expect(emptyLine(new Date(2026, 11, 20, 21, 59))).toBe('Nothing confirmed lit near you yet tonight.');
    expect(emptyLine(new Date(2026, 11, 20, 22, 0))).toBe('Nothing confirmed lit near you tonight.');
    expect(emptyLine(new Date(2026, 11, 20, 22, 30))).toBe('Nothing confirmed lit near you tonight.');
  });

  it('names the night "Not tonight" hides the card for', () => {
    expect(nightOf(new Date(2026, 0, 5, 19, 0))).toBe('2026-01-05');
    expect(HIDDEN_KEY).toBe('tonight-hidden');
  });

  it('reads a clock', () => {
    expect(clock(new Date(2026, 11, 20, 0, 5))).toBe('12:05 am');
    expect(clock(new Date(2026, 11, 20, 12, 0))).toBe('12:00 pm');
  });

  it('calls a wind chill below −10 °F cold', () => {
    expect(isCold(-10)).toBe(false);
    expect(isCold(-10.5)).toBe(true);
    expect(isCold(null)).toBe(false);
    expect(coldLine(-14.2)).toBe('It feels like −14 °F out: a night to see the lights from the car.');
  });

  it('follows the map center once it settles more than a mile from the start', () => {
    const start = { lng: -93.2, lat: 44.97 };
    expect(followCenter(null, start)).toEqual(start);
    // About 0.8 miles east: the same route.
    expect(followCenter(start, { lng: -93.184, lat: 44.97 })).toBe(start);
    // About 1.6 miles east: plan around the new center.
    expect(followCenter(start, { lng: -93.167, lat: 44.97 })).toEqual({ lng: -93.167, lat: 44.97 });
  });
});

describe('useEvening', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('turns on at 4 p.m. and off at midnight by itself, for a map left open', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 20, 15, 59, 0) });
    const { result, unmount } = await renderHook(() => useEvening());
    expect(result.current).toBe(false);
    await act(async () => jest.advanceTimersByTime(59_000));
    expect(result.current).toBe(false);
    await act(async () => jest.advanceTimersByTime(1_100));
    expect(result.current).toBe(true);
    await act(async () => jest.advanceTimersByTime(8 * 3600_000 - 1_000));
    expect(result.current).toBe(true);
    await act(async () => jest.advanceTimersByTime(1_000));
    expect(result.current).toBe(false);
    await unmount();
  });

  it('stops its timer when the map closes', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 20, 15, 0, 0) });
    const set = jest.spyOn(globalThis, 'setTimeout');
    const clear = jest.spyOn(globalThis, 'clearTimeout');
    const { unmount } = await renderHook(() => useEvening());
    const call = set.mock.calls.findIndex((args) => args[1] === 3600_100);
    expect(call).not.toBe(-1);
    await unmount();
    expect(clear).toHaveBeenCalledWith(set.mock.results[call].value);
  });
});
