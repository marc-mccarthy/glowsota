import { ARRIVE_METERS, arrive, awayText, back, checkStop, type Device, deviceKind, displayIds, navApps, newTrip, readTrip, skip, stationMap, stationText, TRIP_KEY, usableFix } from '@/lib/drive';
import type { RouteStop } from '@/lib/route';
import { meters } from '@/lib/router';

const stop = (id: string, kind: RouteStop['kind'], lng: number, lat: number): RouteStop => ({
  kind, id, slug: kind === 'display' ? id : null, title: id, city: 'Edina', lng, lat, displays: 1, lit: 0, popular: 1, lights: 1,
});

// About 1.1 km apart along a meridian: 0.01° of latitude.
const STOPS = [stop('a', 'display', -93.2, 44.97), stop('s', 'street', -93.2, 44.98), stop('b', 'display', -93.2, 44.99)];
const START = { lng: -93.2, lat: 44.96 };

describe('drive mode', () => {
  it('moves on by itself within 150 m of the next stop, and not farther out', () => {
    const trip = newTrip(STOPS, 'drive', START, START);
    // 0.0012° of latitude is about 133 m; 0.0015° about 167 m.
    expect(arrive(trip, { lng: -93.2, lat: 44.9685 })).toBe(trip);
    const moved = arrive(trip, { lng: -93.2, lat: 44.9688 });
    expect(moved.at).toBe(1);
    // Standing at stop 1 does not skip stop 2.
    expect(arrive(moved, { lng: -93.2, lat: 44.97 })).toBe(moved);
    const done = { ...trip, at: 3 };
    expect(arrive(done, STOPS[2])).toBe(done);
  });

  it('on a street of lit houses closer than 150 m, the card moves on one house at a time', () => {
    // 0.0005° of latitude is about 56 m.
    const street = [stop('h1', 'display', -93.2, 44.97), stop('h2', 'display', -93.2, 44.9705), stop('h3', 'display', -93.2, 44.971)];
    const atFirst = arrive(newTrip(street, 'drive', null, null), street[0]);
    expect(atFirst.at).toBe(1);
    // Still at house 1: the card stays on house 2, however many fixes arrive.
    expect(arrive(atFirst, { lng: -93.2, lat: 44.97005 })).toBe(atFirst);
    expect(arrive(arrive(atFirst, street[0]), street[0])).toBe(atFirst);
    // Past the halfway point to house 2: on to house 3, and no further.
    const atSecond = arrive(atFirst, { lng: -93.2, lat: 44.9704 });
    expect(atSecond.at).toBe(2);
    expect(arrive(atSecond, { lng: -93.2, lat: 44.9704 })).toBe(atSecond);
  });

  it('Next stop skips by hand and stops at the end', () => {
    const trip = newTrip(STOPS, 'drive', null, null);
    expect(skip(trip).at).toBe(1);
    expect(skip({ ...trip, at: 3 }).at).toBe(3);
  });

  it('checks in to the nearest display within 150 m of the phone, wherever the card has got to, and never a street', () => {
    // Two displays about 100 m apart: the card has moved past both, but the family is at the first.
    const a = stop('a', 'display', -93.2, 44.97);
    const b = stop('b', 'display', -93.2, 44.9709);
    const near = { ...newTrip([a, b, STOPS[2]], 'drive', null, null), at: 2 };
    expect(checkStop(near, { lng: -93.2, lat: 44.9701 })?.id).toBe('a');
    expect(checkStop(near, { lng: -93.2, lat: 44.9708 })?.id).toBe('b');
    // After Next stop by hand, still the display in front of the family.
    expect(checkStop({ ...near, at: 1 }, { lng: -93.2, lat: 44.97 })?.id).toBe('a');
    // Nothing within 150 m, no location, or only a street: no check-in.
    expect(checkStop(near, { lng: -93.2, lat: 44.96 })).toBeNull();
    expect(checkStop(near, null)).toBeNull();
    expect(checkStop(newTrip(STOPS, 'drive', null, null), { lng: -93.2, lat: 44.98 })).toBeNull();
  });

  it('says how far the next stop is from the family, the stop before, or the start', () => {
    const trip = newTrip(STOPS, 'drive', START, START);
    // 1.11 km × 1.4 at 25 km/h is about 3.7 minutes.
    expect(awayText(trip, null)).toBe('About 4 min away');
    expect(awayText({ ...trip, at: 1 }, null)).toBe('About 4 min away');
    expect(awayText(trip, { lng: -93.2, lat: 44.9699 })).toBe('About 1 min away');
    expect(awayText({ ...trip, start: null }, null)).toBeNull();
    expect(awayText({ ...trip, at: 3 }, null)).toBeNull();
    expect(awayText(newTrip(STOPS, 'walk', START, START), null)).toBe('About 21 min away');
  });

  it('shows a display stop\'s FM station from the stored trip', () => {
    const stations = stationMap([{ id: 'a', fm_station: ' 106.7 ' }, { id: 'b', fm_station: null }, { id: 'c', fm_station: '  ' }]);
    expect(stations).toEqual({ a: '106.7' });
    const trip = { ...newTrip(STOPS, 'drive', null, null), stations };
    expect(stationText(trip, STOPS[0])).toBe('Tune to 106.7 FM');
    expect(stationText(trip, STOPS[2])).toBeNull();
    expect(stationText(newTrip(STOPS, 'drive', null, null), STOPS[0])).toBeNull();
    expect(displayIds(STOPS)).toEqual(['a', 'b']);
  });

  it('links one stop in Google Maps, Apple Maps and Waze, and leaves Waze out on foot', () => {
    expect(navApps(STOPS[0], 'drive', 'apple')).toEqual([
      { name: 'Google Maps', url: 'https://www.google.com/maps/dir/?api=1&destination=44.970000%2C-93.200000&travelmode=driving' },
      { name: 'Apple Maps', url: 'https://maps.apple.com/?daddr=44.970000,-93.200000&dirflg=d' },
      { name: 'Waze', url: 'https://waze.com/ul?ll=44.970000,-93.200000&navigate=yes' },
    ]);
    expect(navApps(STOPS[0], 'walk', 'apple').map((a) => a.name)).toEqual(['Google Maps', 'Apple Maps']);
  });

  it('leaves Apple Maps out on Android and Waze out on a computer', () => {
    expect(navApps(STOPS[0], 'drive', 'android').map((a) => a.name)).toEqual(['Google Maps', 'Waze']);
    expect(navApps(STOPS[0], 'drive', 'computer').map((a) => a.name)).toEqual(['Google Maps', 'Apple Maps']);
    expect(navApps(STOPS[0], 'walk', 'android').map((a) => a.name)).toEqual(['Google Maps']);
  });

  it('tells the device from the platform or the browser', () => {
    expect(deviceKind('ios')).toBe('apple');
    expect(deviceKind('android')).toBe('android');
    expect(deviceKind('web', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148')).toBe('apple');
    expect(deviceKind('web', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5)).toBe('apple');
    expect(deviceKind('web', 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/131.0 Mobile Safari/537.36')).toBe('android');
    expect(deviceKind('web', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36')).toBe('computer');
    expect(deviceKind('web', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36')).toBe('computer');
  });

  it('Previous stop goes back one stop, never before the first', () => {
    const trip = newTrip(STOPS, 'drive', null, null);
    expect(back(trip)).toBe(trip);
    expect(back(skip(skip(trip))).at).toBe(1);
  });

  it('reads back a stored trip and refuses anything else', () => {
    const trip = newTrip(STOPS, 'drive', START, null);
    expect(readTrip(JSON.stringify(trip))).toEqual(trip);
    expect(readTrip(null)).toBeNull();
    expect(readTrip('{"stops":3}')).toBeNull();
    expect(readTrip(JSON.stringify({ ...trip, travel: 'fly' }))).toBeNull();
    const { passenger: _, ...unasked } = trip;
    expect(readTrip(JSON.stringify(unasked))?.passenger).toBeNull();
    expect(readTrip(JSON.stringify({ ...trip, passenger: 'yes' }))?.passenger).toBeNull();
  });
});

test('a location fix counts only when it is 50 m or better, or its accuracy is unknown', () => {
  expect(usableFix(12)).toBe(true);
  expect(usableFix(50)).toBe(true);
  expect(usableFix(400)).toBe(false);
  expect(usableFix(null)).toBe(true);
});

describe('drive mode edges', () => {
  // A point 150 m north of the equator, to the last bit: the distance rule's exact edge.
  const origin = { lng: -93, lat: 0 };
  const edge = { lng: -93, lat: 0.0013489824088780957 };
  // Powers of two, so the midpoint is exactly as far from each.
  const near = { lng: -93, lat: 2 ** -10 };
  const mid = { lng: -93, lat: 2 ** -11 };

  it('keeps the trip under its own device key', () => {
    expect(TRIP_KEY).toBe('drive-trip');
  });

  it('keeps a date night finish name, and leaves it out when there is none', () => {
    expect(newTrip(STOPS, 'walk', START, START, 'Cocoa Corner')).toEqual({
      stops: STOPS, travel: 'walk', start: START, finish: START, at: 0, passenger: null, finishName: 'Cocoa Corner',
    });
    expect(newTrip(STOPS, 'walk', START, START)).not.toHaveProperty('finishName');
  });

  it('reads back a walk, and refuses a copy missing its stops list or its place', () => {
    const walk = newTrip(STOPS, 'walk', START, null);
    expect(readTrip(JSON.stringify(walk))).toEqual(walk);
    expect(readTrip(JSON.stringify({ ...walk, stops: 'a' }))).toBeNull();
    const { at: _, ...noPlace } = walk;
    expect(readTrip(JSON.stringify(noPlace))).toBeNull();
  });

  it('a fix of unknown accuracy counts', () => {
    expect(usableFix(undefined)).toBe(true);
  });

  it('moves on at exactly 150 m from the next stop', () => {
    expect(meters(edge, origin)).toBe(ARRIVE_METERS);
    const trip = newTrip([stop('o', 'display', origin.lng, origin.lat)], 'drive', null, null);
    expect(arrive(trip, edge).at).toBe(1);
  });

  it('moves on halfway between the stop just passed and the next', () => {
    const trip = { ...newTrip([stop('p', 'display', origin.lng, origin.lat), stop('n', 'display', near.lng, near.lat)], 'drive', null, null), at: 1 };
    expect(arrive(trip, mid).at).toBe(2);
  });

  it('checks in to a display exactly 150 m away, and to the first of two equally near', () => {
    expect(checkStop(newTrip([stop('o', 'display', origin.lng, origin.lat)], 'drive', null, null), edge)?.id).toBe('o');
    const two = newTrip([stop('p', 'display', origin.lng, origin.lat), stop('n', 'display', near.lng, near.lat)], 'drive', null, null);
    expect(checkStop(two, mid)?.id).toBe('p');
  });

  it('never shows a station for a street', () => {
    expect(stationText({ ...newTrip(STOPS, 'drive', null, null), stations: { s: '99.1' } }, STOPS[1])).toBeNull();
  });

  it('links Google Maps walking directions on foot', () => {
    expect(navApps(STOPS[0], 'walk', 'computer')[0].url).toBe('https://www.google.com/maps/dir/?api=1&destination=44.970000%2C-93.200000&travelmode=walking');
  });

  it('a Mac with one touch point is a computer, and a mobile browser that is not Android or Apple counts as Android', () => {
    expect(deviceKind('web', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 1)).toBe('computer');
    expect(deviceKind('web', 'Mozilla/5.0 (Mobile; rv:48.0) Gecko/48.0 Firefox/48.0 KAIOS/2.5')).toBe('android');
  });
});

describe('this device', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', real);
  });

  const load = (nav: object | undefined): Device => {
    Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
    let device!: Device;
    jest.isolateModules(() => {
      device = jest.requireActual('./drive').thisDevice;
    });
    return device;
  };

  it('reads the browser, including an iPad that says Macintosh with touch', () => {
    expect(load({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 })).toBe('apple');
    expect(load({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', maxTouchPoints: 5 })).toBe('apple');
    expect(load({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15' })).toBe('computer');
  });

  it('is a computer when there is no browser to read', () => {
    expect(load(undefined)).toBe('computer');
  });
});
