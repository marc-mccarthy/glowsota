import type { Matrix, Router } from '@/lib/router';
import { estimatePath, estimateTable, meters } from '@/lib/router';
import { duskMinutes } from '@/lib/nightly';
import {
  appleLegs, appleUrl, bestFirst, boxTooBig, forGoal, inBox, keepOn, leaveAt, type Places, routeRequest, formatMinutes, googleLegs, MAX_STOPS, planRoute, type RouteRequest, routeSeconds,
  type RouteStop, routeSummary, solve, STOP_SECONDS, stopLabel, stopName, stopValue, TIMES, twoOpt,
} from '@/lib/route';

const stop = (id: string, over: Partial<RouteStop> = {}): RouteStop => ({
  kind: 'display', id, slug: id, title: id, city: null, lng: 0, lat: 0, displays: 1, lit: 0, popular: 0, lights: 1, ...over,
});

/** Points on an east-west line, `x` in steps of 0.01 degrees (about 1.1 km), as straight-line drive times. */
const line = (xs: number[]) => estimateTable(xs.map((x) => ({ lng: -93 + x * 0.01, lat: 45 })), 'drive');

describe('solve', () => {
  it('does not spend a loop on one far display when the near ones are worth more together', () => {
    // Start, one far display (25 minutes each way, 40 lights) and ten near ones (1 minute out, 5 lights each), as a
    // loop: the far one leaves time for one near one (45 lights); the ten near ones fit and make 50.
    const n = 10;
    const stops = [stop('far', { lights: 40 }), ...Array.from({ length: n }, (_, i) => stop(`near${i}`, { lights: 5 }))];
    const size = stops.length + 2;
    const matrix: Matrix = Array.from({ length: size }, (_, a) => Array.from({ length: size }, (_, b) => {
      if (a === b) return 0;
      const far = a === 1 || b === 1;
      return far ? 25 * 60 : 60;
    }));
    const order = solve({ stops, matrix, goal: 'lights', budget: 60 * 60, finish: true });
    expect(order.map((i) => stops[i].id)).not.toContain('far');
    expect(order.reduce((sum, i) => sum + stops[i].lights, 0)).toBe(50);
  });

  it('takes the stop worth the most per minute that fits the time', () => {
    // 0 start, 1 big (10 min away), 2 small (1 min away); they are 10 minutes apart.
    const matrix: Matrix = [
      [0, 600, 60],
      [600, 0, 600],
      [60, 600, 0],
    ];
    const stops = [stop('big', { popular: 10 }), stop('small', { popular: 3 })];
    expect(solve({ stops, matrix, goal: 'popular', budget: 900, finish: false })).toEqual([0]);
    expect(solve({ stops, matrix, goal: 'popular', budget: 300, finish: false })).toEqual([1]);
  });

  it('most popular and most lights choose differently', () => {
    const matrix: Matrix = [
      [0, 300, 300],
      [300, 0, 900],
      [300, 900, 0],
    ];
    const stops = [
      stop('street', { kind: 'street', displays: 6, lit: 4, popular: 2, lights: 10 }),
      stop('famous', { popular: 40, lights: 1 }),
    ];
    const budget = 600;
    expect(solve({ stops, matrix, goal: 'popular', budget, finish: false }).map((i) => stops[i].id)).toEqual(['famous']);
    expect(solve({ stops, matrix, goal: 'lights', budget, finish: false }).map((i) => stops[i].id)).toEqual(['street']);
  });

  it('most lights prefers one dense street over scattered houses worth the same', () => {
    // The street (12 lights) is 3 km east; three lit houses (2 each) sit 3, 4 and 5 km west.
    const stops = [
      stop('street', { kind: 'street', displays: 8, lit: 4, lights: 12 }),
      stop('w1', { lit: 1, lights: 2 }),
      stop('w2', { lit: 1, lights: 2 }),
      stop('w3', { lit: 1, lights: 2 }),
    ];
    const matrix = line([0, 3, -3, -4, -5]);
    const picked = solve({ stops, matrix, goal: 'lights', budget: 20 * 60, finish: false }).map((i) => stops[i].id);
    expect(picked).toContain('street');
  });

  it('visits stops along a road in order, without doubling back', () => {
    const stops = [stop('c'), stop('a'), stop('d'), stop('b')];
    const matrix = line([0, 3, 1, 4, 2]);
    const order = solve({ stops, matrix, goal: 'lights', budget: null, finish: false }).map((i) => stops[i].id);
    expect(order).toEqual(['a', 'b', 'c', 'd']);
  });

  it('never runs past the time, counting 3 minutes a stop', () => {
    const xs = Array.from({ length: 40 }, (_, i) => ((i * 37) % 23) - 11);
    const stops = xs.slice(1).map((_, i) => stop(`s${i}`, { popular: (i * 7) % 5 }));
    const matrix = line(xs);
    const counts = [30, 60, 90].map((minutes) => {
      const order = solve({ stops, matrix, goal: 'popular', budget: minutes * 60, finish: false });
      expect(routeSeconds(order, matrix, false)).toBeLessThanOrEqual(minutes * 60);
      expect(new Set(order).size).toBe(order.length);
      return order.length;
    });
    // More time never means fewer stops, and the longest walk fits more than the shortest.
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[1]).toBeGreaterThanOrEqual(counts[0]);
    expect(counts[2]).toBeGreaterThanOrEqual(counts[1]);
    expect(counts[2]).toBeGreaterThan(counts[0]);
  });

  it('with no time limit stops at 25 stops', () => {
    const xs = [0, ...Array.from({ length: 30 }, (_, i) => i + 1)];
    const stops = xs.slice(1).map((x) => stop(`s${x}`));
    const order = solve({ stops, matrix: line(xs), goal: 'lights', budget: null, finish: false });
    expect(order).toHaveLength(MAX_STOPS);
  });

  it('start to finish leaves time to reach the finish and skips stops far off the way', () => {
    // Start at 0, finish at 6 km east; "on" is on the way, "off" is 6 km the other way.
    const stops = [stop('on', { lights: 2 }), stop('off', { lights: 5 })];
    const matrix = line([0, 3, -6, 6]);
    const budget = routeSeconds([0], matrix, true) + 60;
    const order = solve({ stops, matrix, goal: 'lights', budget, finish: true });
    expect(order.map((i) => stops[i].id)).toEqual(['on']);
    expect(routeSeconds(order, matrix, true)).toBeLessThanOrEqual(budget);
  });

  it('spends time a shorter order saves on the best stop that fits on the way', () => {
    // Greedy goes straight to "far"; one of the two on the way then fits, and the better one wins.
    const stops = [stop('far', { lights: 10 }), stop('dim', { lights: 1 }), stop('bright', { lights: 3 })];
    // 0 start, 1 far, 2 dim, 3 bright: on the way, dim adds 3 minutes and bright 3 min 10 s.
    const matrix: Matrix = [
      [0, 600, 300, 300],
      [600, 0, 300, 310],
      [300, 300, 0, 100],
      [300, 310, 100, 0],
    ];
    const budget = 600 + 2 * STOP_SECONDS + 200;
    const order = solve({ stops, matrix, goal: 'lights', budget, finish: false }).map((i) => stops[i].id);
    expect(order).toEqual(['bright', 'far']);
  });

  it('gives nothing when no stop fits', () => {
    const matrix: Matrix = [[0, 3600], [3600, 0]];
    expect(solve({ stops: [stop('far')], matrix, goal: 'popular', budget: 1800, finish: false })).toEqual([]);
  });

  it('a new area with no stars still gets a route', () => {
    const matrix = line([0, 1, 2]);
    expect(solve({ stops: [stop('a'), stop('b')], matrix, goal: 'popular', budget: 3600, finish: false })).toHaveLength(2);
  });
});

describe('twoOpt', () => {
  it('takes out a crossing', () => {
    const matrix = line([0, 1, 2, 3, 4]);
    expect(twoOpt([3, 1, 2, 0], matrix, false)).toEqual([0, 1, 2, 3]);
  });

  it('counts the stop time in the route time', () => {
    const matrix: Matrix = [[0, 100], [100, 0]];
    expect(routeSeconds([0], matrix, false)).toBe(100 + STOP_SECONDS);
  });
});

const REQ: RouteRequest = {
  where: 'me', goal: 'lights', minutes: 60, travel: 'drive', start: { lng: -93, lat: 45 }, finish: null,
  area: { type: 'Point', coordinates: [-93, 45] }, meters: 8000,
};
const STOPS = [stop('a', { lng: -92.99, lat: 45, lit: 1, lights: 2 }), stop('b', { kind: 'street', lng: -92.98, lat: 45, displays: 5, lit: 2, lights: 7 })];

describe('planRoute', () => {
  it('uses the road network when it answers', async () => {
    const router: Router = {
      table: async (points) => points.map(() => points.map(() => 120)),
      path: async () => ({ seconds: 500, meters: 4000, line: { type: 'LineString', coordinates: [[-93, 45], [-92.98, 45]] } }),
    };
    const r = await planRoute(REQ, { candidates: async () => STOPS, router });
    expect(r.stops.map((s) => s.id).sort()).toEqual(['a', 'b']);
    expect(r).toMatchObject({ seconds: 500 + 2 * STOP_SECONDS, meters: 4000, displays: 6, lit: 3, estimated: false });
  });

  it('drops the last stop when the drawn path runs past the time limit the stop times fit', async () => {
    // The time table fits both stops in 30 minutes; the drawn path through both takes 29, which with 6 minutes of stops
    // is 35; through one it takes 20, which is 23.
    const router: Router = {
      table: async (points) => points.map(() => points.map(() => 120)),
      path: async (points) => ({ seconds: points.length > 2 ? 29 * 60 : 20 * 60, meters: 1, line: { type: 'LineString', coordinates: [] } }),
    };
    const r = await planRoute({ ...REQ, minutes: 30 }, { candidates: async () => STOPS, router });
    expect(r.stops).toHaveLength(1);
    expect(r.seconds).toBeLessThanOrEqual(30 * 60);
  });

  it('sends the routing service the start and finish only to about 100 m', async () => {
    const seen: { lng: number; lat: number }[][] = [];
    const router: Router = {
      table: async (points) => {
        seen.push(points);
        return estimateTable(points, 'drive');
      },
      path: async (points) => {
        seen.push(points);
        return { seconds: 1, meters: 1, line: { type: 'LineString', coordinates: [] } };
      },
    };
    const home = { lng: -93.123456, lat: 44.987654 };
    await planRoute({ ...REQ, start: home, finish: home }, { candidates: async () => STOPS, router });
    for (const points of seen) {
      expect(points[0]).toEqual({ lng: -93.123, lat: 44.988 });
      expect(points.at(-1)).toEqual({ lng: -93.123, lat: 44.988 });
    }
  });

  it('after the times fail, skips the road path and uses the estimate at once', async () => {
    const path = jest.fn();
    const r = await planRoute(REQ, { candidates: async () => STOPS, router: { table: async () => { throw new Error('down'); }, path } });
    expect(path).not.toHaveBeenCalled();
    expect(r.estimated).toBe(true);
  });

  it('falls back to the straight-line estimate when routing fails', async () => {
    const fail = async () => {
      throw new Error('down');
    };
    const r = await planRoute(REQ, { candidates: async () => STOPS, router: { table: fail, path: fail } });
    expect(r.stops).toHaveLength(2);
    expect(r.estimated).toBe(true);
    expect(r.line.coordinates[0]).toEqual([-93, 45]);
  });

  it('passes the area, distance and goal to the stop search, and ends at the finish', async () => {
    const asked: unknown[] = [];
    const router: Router = {
      table: async (points) => estimateTable(points, 'drive'),
      path: async (points) => ({ seconds: 1, meters: 1, line: { type: 'LineString', coordinates: points.map((p) => [p.lng, p.lat]) } }),
    };
    const finish = { lng: -92.9, lat: 45 };
    const r = await planRoute({ ...REQ, where: 'trip', finish, goal: 'popular' }, {
      candidates: async (...args) => {
        asked.push(args.slice(0, 3));
        return STOPS;
      },
      router,
    });
    expect(asked).toEqual([[REQ.area, 8000, 'popular']]);
    expect(r.line.coordinates.at(-1)).toEqual([-92.9, 45]);
  });

  it('with no displays in reach returns an empty route without routing', async () => {
    const router: Router = { table: jest.fn(), path: jest.fn() };
    const r = await planRoute(REQ, { candidates: async () => [], router });
    expect(r.stops).toEqual([]);
    expect(router.table).not.toHaveBeenCalled();
    expect(router.path).not.toHaveBeenCalled();
  });

  it('a cancelled plan stays cancelled', async () => {
    const ctrl = new AbortController();
    const router: Router = {
      table: async () => {
        ctrl.abort();
        throw new Error('aborted');
      },
      path: jest.fn(),
    };
    await expect(planRoute(REQ, { candidates: async () => STOPS, router }, ctrl.signal)).rejects.toThrow('aborted');
  });
});

describe('hand-off links', () => {
  const points = Array.from({ length: 12 }, (_, i) => ({ lng: -93 + i / 100, lat: 45 }));

  it('splits Google Maps into legs of 9 waypoints and a destination, starting where the phone is', () => {
    const legs = googleLegs(points, 'drive').map((u) => new URL(u));
    expect(legs).toHaveLength(2);
    expect(legs[0].searchParams.get('origin')).toBeNull();
    expect(legs[0].searchParams.get('waypoints')!.split('|')).toHaveLength(9);
    expect(legs[0].searchParams.get('destination')).toBe('45.000000,-92.910000');
    expect(legs[1].searchParams.get('waypoints')).toBe('45.000000,-92.900000');
    expect(legs[1].searchParams.get('destination')).toBe('45.000000,-92.890000');
    expect(legs[0].searchParams.get('travelmode')).toBe('driving');
    expect(new URL(googleLegs(points.slice(0, 1), 'walk')[0]).searchParams.get('travelmode')).toBe('walking');
    expect(new URL(googleLegs(points.slice(0, 1), 'walk')[0]).searchParams.has('waypoints')).toBe(false);
  });

  it('splits Apple Maps into the same legs, each with its stops as waypoints', () => {
    const legs = appleLegs(points, 'drive').map((u) => new URL(u));
    expect(legs).toHaveLength(2);
    expect(legs[0].origin + legs[0].pathname).toBe('https://maps.apple.com/directions');
    expect(legs[0].searchParams.get('source')).toBeNull();
    expect(legs[0].searchParams.getAll('waypoint')).toHaveLength(9);
    expect(legs[0].searchParams.getAll('waypoint')[0]).toBe('45.000000,-93.000000');
    expect(legs[0].searchParams.get('destination')).toBe('45.000000,-92.910000');
    expect(legs[1].searchParams.getAll('waypoint')).toEqual(['45.000000,-92.900000']);
    expect(legs[1].searchParams.get('destination')).toBe('45.000000,-92.890000');
    expect(legs[0].searchParams.get('mode')).toBe('driving');
    const walk = new URL(appleLegs(points.slice(0, 1), 'walk')[0]);
    expect(walk.searchParams.get('mode')).toBe('walking');
    expect(walk.searchParams.has('waypoint')).toBe(false);
  });

  it('opens one stop in Apple Maps', () => {
    expect(appleUrl({ lng: -93.1, lat: 44.9 }, 'walk')).toBe('https://maps.apple.com/?daddr=44.900000,-93.100000&dirflg=w');
  });
});

describe('labels', () => {
  it('formats minutes and the summary', () => {
    expect(formatMinutes(44 * 60)).toBe('44 min');
    expect(formatMinutes(80 * 60)).toBe('1 hr 20 min');
    expect(formatMinutes(120 * 60)).toBe('2 hr');
    expect(routeSummary({ stops: STOPS, seconds: 52 * 60, meters: 16000, line: { type: 'LineString', coordinates: [] }, displays: 6, lit: 3, estimated: true }))
      .toBe('2 stops · about 52 min · 9.9 mi · 6 displays, 3 lit tonight');
  });

  it('names streets and displays', () => {
    expect(stopName(stop('x', { kind: 'street', title: null, city: 'Edina' }))).toBe('A street in Edina');
    expect(stopLabel(stop('x', { kind: 'street', displays: 5, lit: 2, city: 'Edina' }))).toBe('A street with 5 displays · Edina · 2 lit tonight');
    expect(stopLabel(stop('x', { lit: 1, city: 'Blaine' }))).toBe('Blaine · Lit tonight');
    expect(stopLabel(stop('x', { kind: 'street', displays: 1, lit: 0, city: null }))).toBe('A street with 1 display');
  });

  it('refuses a map area wider than a metro', () => {
    expect(boxTooBig({ minLng: -94.1, minLat: 44.4, maxLng: -92.5, maxLat: 45.5 })).toBe(false);
    expect(boxTooBig({ minLng: -97, minLat: 43, maxLng: -89, maxLat: 49 })).toBe(true);
  });
});

describe('tonight', () => {
  // Start 0, then stops 1 to 3, each 10 minutes from the next and from the start.
  const ten: Matrix = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i === j ? 0 : 600)));
  const stops = [stop('dim', { lights: 1 }), stop('mid', { lights: 2 }), stop('best', { lights: 9 })];
  const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);

  it('runs a loop the way that puts the best stops first', () => {
    expect(bestFirst([0, 1, 2], stops, 'lights')).toEqual([0, 1, 2]);
    const six = Array.from({ length: 6 }, (_, i) => stop(`s${i}`, { lights: i === 5 ? 9 : 1 }));
    expect(bestFirst([0, 1, 2, 3, 4, 5], six, 'lights')).toEqual([5, 4, 3, 2, 1, 0]);
  });

  it('drops a stop reached after its lights go off, so the next is reached sooner', () => {
    const early = [stop('a'), stop('b', { lights_off: '18:12' }), stop('c', { lights_off: '18:24' })];
    // Leaving 17:50: a at 18:00, b at 18:13 is too late; c is reached at 18:23, still on.
    expect(keepOn([0, 1, 2], early, ten, at(17, 50), 17 * 60)).toEqual([0, 2]);
  });

  it('drops stops reached before dusk or before their set time', () => {
    const times = [stop('a'), stop('b', { lights_on: '16:00' })];
    expect(keepOn([0, 1], times, ten, at(16, 30), 17 * 60)).toEqual([1]);
  });

  it('asks for tonight\'s stops, puts the best first and keeps only lights that are on', async () => {
    const asked: boolean[] = [];
    const router: Router = {
      table: async (points) => points.map((_, i) => points.map((__, j) => (i === j ? 0 : 600))),
      path: async (points) => ({ seconds: 600 * (points.length - 1), meters: 1, line: { type: 'LineString', coordinates: points.map((p) => [p.lng, p.lat]) } }),
    };
    const off = [stop('dim', { lights: 1 }), stop('early', { lights: 3, lights_off: '18:00' }), stop('best', { lights: 9 })];
    const req = { ...REQ, finish: REQ.start, tonight: true, minutes: null };
    const r = await planRoute(req, {
      candidates: async (_a, _m, _g, tonight) => {
        asked.push(tonight);
        return off;
      },
      router,
      now: at(18, 30),
    });
    expect(asked).toEqual([true]);
    expect(r.stops.map((s) => s.id)).toEqual(['best', 'dim']);
    const plain = await planRoute({ ...req, tonight: false }, { candidates: async (...a) => (asked.push(a[3]), off), router, now: at(18, 30) });
    expect(asked).toEqual([true, false]);
    expect(plain.stops).toHaveLength(3);
  });

  it('before dusk on an evening, leaves at dusk rather than dropping every unknown-hours stop', async () => {
    const router: Router = {
      table: async (points) => points.map((_, i) => points.map((__, j) => (i === j ? 0 : 600))),
      path: async (points) => ({ seconds: 600 * (points.length - 1), meters: 1, line: { type: 'LineString', coordinates: points.map((p) => [p.lng, p.lat]) } }),
    };
    const req = { ...REQ, finish: REQ.start, tonight: true, minutes: null };
    const plan = (now: Date) => planRoute(req, { candidates: async () => [stop('a'), stop('b')], router, now });
    const dusk = duskMinutes(at(16, 20), REQ.start);
    const early = await plan(at(16, 20));
    expect(early.stops).toHaveLength(2);
    expect(early.leave).toBe(at(Math.floor(dusk / 60), dusk % 60).getTime());
    const late = await plan(at(18, 30));
    expect(late.leave).toBeUndefined();
  });
});

describe('routeRequest', () => {
  const set = { where: 'area' as const, goal: 'popular' as const, minutes: 60 as const, travel: 'drive' as const, miles: 5, detour: 1 as const };
  const box = { minLng: -93.3, minLat: 44.9, maxLng: -93.1, maxLat: 45 };
  const none: Places = { box: null, me: null, home: null, place: null, from: null, to: null };
  const me = { lng: -93.2, lat: 44.95 };

  it('plans this map area from my location when I am in it, else from its middle', () => {
    const r = routeRequest(set, { ...none, box, me }) as RouteRequest;
    expect(r.start).toEqual(me);
    expect(r.area.type).toBe('Polygon');
    expect(r.meters).toBe(0);
    const middle = (routeRequest(set, { ...none, box, me: { lng: -90, lat: 40 } }) as RouteRequest).start;
    expect(middle.lng).toBeCloseTo(-93.2, 9);
    expect(middle.lat).toBeCloseTo(44.95, 9);
    expect(routeRequest(set, { ...none, box: { minLng: -97, minLat: 43, maxLng: -89, maxLat: 49 } })).toEqual({ problem: 'Zoom in to plan a route for this area.' });
  });

  it('plans around me, home or a place within the distance', () => {
    const home = { lng: -93.1, lat: 44.9 };
    const r = routeRequest({ ...set, where: 'home', miles: 3 }, { ...none, home }) as RouteRequest;
    expect(r).toMatchObject({ start: home, area: { type: 'Point', coordinates: [-93.1, 44.9] }, finish: home });
    // Around me also comes back to the start, as Tonight does.
    expect((routeRequest({ ...set, where: 'me' }, { ...none, me }) as RouteRequest).finish).toEqual(me);
    expect(r.meters).toBeCloseTo(3 * 1609.344, 3);
    expect(routeRequest({ ...set, where: 'me' }, none)).toEqual({ problem: 'Turn on your location to plan a route around you.' });
    expect(routeRequest({ ...set, where: 'place' }, none)).toEqual({ problem: 'Search for a place to plan around.' });
  });

  it('plans start to finish along the way, from my location when no start is chosen', () => {
    const to = { lng: -93.0, lat: 45.1 };
    const r = routeRequest({ ...set, where: 'trip', detour: 3 }, { ...none, me, to }) as RouteRequest;
    expect(r).toMatchObject({ start: me, finish: to, area: { type: 'LineString', coordinates: [[me.lng, me.lat], [to.lng, to.lat]] } });
    expect(r.meters).toBeCloseTo(3 * 1609.344, 3);
    expect(routeRequest({ ...set, where: 'trip' }, { ...none, to })).toEqual({ problem: 'Choose where you start, or turn on your location.' });
    expect(routeRequest({ ...set, where: 'trip' }, { ...none, me })).toEqual({ problem: 'Choose where you are going.' });
    // Minneapolis to Duluth is about 220 km, past what the database plans along.
    expect(routeRequest({ ...set, where: 'trip' }, { ...none, from: { lng: -93.27, lat: 44.98 }, to: { lng: -92.1, lat: 46.78 } }))
      .toEqual({ problem: 'This trip is too long to plan stops along. Choose a closer start or finish.' });
  });
});

describe('date night', () => {
  const set = { where: 'area' as const, goal: 'date' as const, minutes: 90 as const, travel: 'drive' as const, miles: 1, detour: 1 as const };
  const none: Places = { box: null, me: null, home: null, place: null, from: null, to: null };
  const start = { lng: -93, lat: 45 };
  const DATE: RouteRequest = { ...REQ, goal: 'date', travel: 'walk', start, finish: start };
  const WALK = [stop('a', { lng: -92.998, lat: 45, popular: 3 }), stop('b', { lng: -92.996, lat: 45, popular: 1 })];
  const cafe = { name: 'Cocoa Corner', address: '1 Main St, Edina', lng: -92.995, lat: 45.001, hoursUrl: 'https://example.test/cocoa' };
  const paths: { lng: number; lat: number }[][] = [];
  const router: Router = {
    table: async (points) => estimateTable(points, 'walk'),
    path: async (points) => {
      paths.push(points);
      return { seconds: 600, meters: 900, line: { type: 'LineString', coordinates: [] } };
    },
  };
  beforeEach(() => {
    paths.length = 0;
  });

  it('is a walk of 30 or 60 minutes, and other goals keep their settings', () => {
    expect(forGoal(set)).toMatchObject({ travel: 'walk', minutes: 60 });
    expect(forGoal({ ...set, minutes: 30 })).toMatchObject({ travel: 'walk', minutes: 30 });
    expect(forGoal({ ...set, minutes: null })).toMatchObject({ minutes: 60 });
    expect(forGoal({ ...set, goal: 'lights' })).toEqual({ ...set, goal: 'lights' });
  });

  it('plans this map area and around a place as walks that can come back to the start', () => {
    const box = { minLng: -93.3, minLat: 44.9, maxLng: -93.1, maxLat: 45 };
    const area = routeRequest(set, { ...none, box }) as RouteRequest;
    expect(area.finish).toEqual(area.start);
    const place = { lng: -93.1, lat: 44.9 };
    expect((routeRequest({ ...set, where: 'place' }, { ...none, place }) as RouteRequest).finish).toEqual(place);
    expect((routeRequest({ ...set, goal: 'popular', where: 'place' }, { ...none, place }) as RouteRequest).finish).toBeNull();
  });

  it('ends at the treat found near the last stop instead of going back', async () => {
    const asked: { lng: number; lat: number }[] = [];
    const r = await planRoute(DATE, { candidates: async () => WALK, router, treat: async (at) => (asked.push(at), cafe) });
    const last = r.stops.at(-1)!;
    expect(asked).toEqual([last]);
    expect(r.treat).toEqual(cafe);
    expect(paths[0].at(-1)).toEqual(cafe);
  });

  it('loops back to the start when no treat is found or the lookup fails', async () => {
    const none = await planRoute(DATE, { candidates: async () => WALK, router, treat: async () => null });
    expect(none.treat).toBeUndefined();
    expect(paths[0].at(-1)).toEqual(start);
    const failed = await planRoute(DATE, { candidates: async () => WALK, router, treat: async () => { throw new Error('down'); } });
    expect(failed.stops.length).toBe(2);
    expect(failed.treat).toBeUndefined();
  });

  it('never looks for a treat on other goals or on a start-to-finish walk', async () => {
    const treat = jest.fn(async () => cafe);
    await planRoute({ ...DATE, goal: 'popular' }, { candidates: async () => WALK, router, treat });
    await planRoute({ ...DATE, where: 'trip', finish: { lng: -92.9, lat: 45.1 } }, { candidates: async () => WALK, router, treat });
    expect(treat).not.toHaveBeenCalled();
  });
});

/** A symmetric time table where every pair not listed is too far apart for any time limit here. */
const links = (size: number, pairs: [number, number, number][]): Matrix => {
  const m: Matrix = Array.from({ length: size }, (_, a) => Array.from({ length: size }, (_, b) => (a === b ? 0 : 10_000)));
  for (const [a, b, s] of pairs) m[a][b] = m[b][a] = s;
  return m;
};
const lights = (...values: number[]) => values.map((v, i) => stop(`s${i}`, { lights: v }));

describe('solve, step by step', () => {
  it('offers 30, 60 and 90 minutes or no limit, and values a stop by its goal', () => {
    expect(TIMES).toEqual([30, 60, 90, null]);
    expect(stopValue(stop('x', { popular: 2, displays: 5, lights: 7 }), 'popular')).toBe(2.5);
    expect(stopValue(stop('x', { popular: 2, displays: 5, lights: 7 }), 'lights')).toBe(7);
  });

  it('takes a stop that fits the time limit to within a microsecond, and none past it', () => {
    const matrix: Matrix = [[0, 120], [120, 0]];
    expect(solve({ stops: lights(1), matrix, goal: 'lights', budget: 300 - 1e-6, finish: false })).toEqual([0]);
    expect(solve({ stops: lights(1), matrix, goal: 'lights', budget: 300 - 2e-6, finish: false })).toEqual([]);
  });

  it('with no stops and a finish, plans nothing', () => {
    expect(solve({ stops: [], matrix: [], goal: 'lights', budget: null, finish: true })).toEqual([]);
  });

  it('on a loop, takes the stop worth the most per minute that still leaves time to get back', () => {
    // A is 100 s out and 500 s back; B is 200 s each way; only one fits in 800 s.
    const matrix: Matrix = [[0, 100, 200, 0], [500, 0, 5000, 500], [200, 5000, 0, 200], [0, 500, 200, 0]];
    expect(solve({ stops: lights(1, 1), matrix, goal: 'lights', budget: 800, finish: true })).toEqual([0]);
  });

  it('on a tie per minute, goes first to the nearer stop, else to the first listed', () => {
    // Both orders take the same time, so the order shows which stop the tie went to.
    expect(solve({ stops: lights(2, 1), matrix: [[0, 220, 20], [220, 0, 100], [20, 300, 0]], goal: 'lights', budget: null, finish: false })).toEqual([1, 0]);
    expect(solve({ stops: lights(1, 1), matrix: [[0, 20, 20], [20, 0, 100], [20, 100, 0]], goal: 'lights', budget: null, finish: false })).toEqual([0, 1]);
  });

  it('goes first to the stop worth more per minute, even when another is nearer', () => {
    expect(solve({ stops: lights(3, 1), matrix: [[0, 220, 20], [220, 0, 100], [20, 300, 0]], goal: 'lights', budget: null, finish: false })).toEqual([0, 1]);
  });

  it('counts values a trillionth apart per second as a tie', () => {
    // The second stop is worth exactly 1e-12 more per second than the first, which is worth nothing.
    expect(solve({ stops: lights(0, 4e-10), matrix: [[0, 20, 220], [20, 0, 300], [220, 100, 0]], goal: 'lights', budget: null, finish: false })).toEqual([0, 1]);
    expect(solve({ stops: lights(0, 2e-10), matrix: [[0, 220, 20], [220, 0, 100], [20, 300, 0]], goal: 'lights', budget: null, finish: false })).toEqual([1, 0]);
  });

  it('keeps the first route found when another is worth the same, to within a billionth', () => {
    // Only one of the two fits; the second is worth exactly 1e-9 more.
    const matrix: Matrix = [[0, 100, 200], [100, 0, 10_000], [200, 10_000, 0]];
    expect(solve({ stops: lights(1, 1), matrix, goal: 'lights', budget: 400, finish: false })).toEqual([0]);
    expect(solve({ stops: lights(1, 1 + 1e-9), matrix, goal: 'lights', budget: 400, finish: false })).toEqual([0]);
  });

  describe('filling the time a far stop leaves', () => {
    // Stop 0 is worth 100 and 10 minutes away; stops 1 and 2 each fit only on the way there, not with each other.
    const far = (out1: number, out2: number, values: [number, number]) =>
      solve({
        stops: lights(100, ...values),
        matrix: links(4, [[0, 1, 600], [0, 2, out1], [2, 1, out1], [0, 3, out2], [3, 1, out2]]),
        goal: 'lights',
        budget: 1180,
        finish: false,
      });

    it('adds the stop that costs the fewest added minutes, the first listed on a tie', () => {
      expect(far(360, 360, [1, 1])).toEqual([1, 0]);
    });

    it('counts worth per added minute to within a trillionth', () => {
      expect(far(360, 410, [0, 4e-10])).toEqual([1, 0]);
      expect(far(410, 360, [0, 3e-10])).toEqual([2, 0]);
    });

    it('prefers a stop that shortens the route, the one that shortens it most on a tie', () => {
      // Through stop 1 or 2 is quicker than the direct 2000 s road to stop 0.
      const short = (out1: number, out2: number, budget: number) =>
        solve({ stops: lights(100, 1, 1), matrix: links(4, [[0, 1, 2000], [0, 2, out1], [2, 1, out1], [0, 3, out2], [3, 1, out2]]), goal: 'lights', budget, finish: false });
      expect(short(800, 700, 2180)).toEqual([2, 0]);
      expect(short(1010, 800, 2380)).toEqual([2, 0]);
    });
  });

  it('fills in by worth per added minute, which here fits every stop', () => {
    const matrix: Matrix = [[0, 720, 240, 120, 180], [720, 0, 180, 180, 60], [240, 180, 0, 660, 720], [120, 180, 660, 0, 540], [180, 60, 720, 540, 0]];
    expect(solve({ stops: lights(100, 2, 3, 1), matrix, goal: 'lights', budget: 1680, finish: false })).toEqual([2, 3, 0, 1]);
  });

  it('adds a stop at the end of a shortened route when it fits', () => {
    const matrix: Matrix = [[0, 180, 480, 480], [180, 0, 480, 60], [480, 480, 0, 360], [480, 60, 360, 0]];
    expect(solve({ stops: lights(2, 1, 4), matrix, goal: 'lights', budget: 1440, finish: false })).toEqual([0, 2, 1]);
  });

  it('adds a stop just before the finish when it fits there', () => {
    const matrix: Matrix = [
      [0, 100, 150, 10_000, 600],
      [100, 0, 100, 50, 50],
      [150, 100, 0, 10_000, 300],
      [10_000, 50, 10_000, 0, 40],
      [600, 50, 300, 40, 0],
    ];
    expect(solve({ stops: lights(10, 5, 1), matrix, goal: 'lights', budget: 900, finish: true })).toEqual([1, 0, 2]);
  });

  it('counts the way back to the finish when adding a last stop', () => {
    const matrix: Matrix = [[0, 540, 120, 0], [540, 0, 600, 540], [120, 600, 0, 120], [0, 540, 120, 0]];
    expect(solve({ stops: lights(4, 4), matrix, goal: 'lights', budget: 1500, finish: true })).toEqual([1]);
  });

  it('tidies the order again after filling in a stop', () => {
    const matrix: Matrix = [[0, 420, 60, 360], [420, 0, 360, 300], [60, 360, 0, 480], [360, 300, 480, 0]];
    expect(solve({ stops: lights(4, 2, 5), matrix, goal: 'lights', budget: 1380, finish: false })).toEqual([1, 0, 2]);
  });
});

describe('twoOpt, step by step', () => {
  it('keeps reversing stretches until none helps, and gives a new order', () => {
    const order = [0, 2, 1];
    expect(twoOpt(order, line([0, -5, 1, -1]), false)).toEqual([1, 2, 0]);
    const done = [1, 2, 0];
    expect(twoOpt(done, line([0, -5, 1, -1]), false)).toEqual(done);
    expect(twoOpt(done, line([0, -5, 1, -1]), false)).not.toBe(done);
  });

  it('keeps the order for a gain of a microsecond', () => {
    expect(twoOpt([0, 1], [[0, 100, 100], [100, 0, 100], [100, 100 - 1e-6, 0]], false)).toEqual([0, 1]);
  });
});

describe('planRoute, edges', () => {
  const uniform = (s: number): Router['table'] => async (points) => points.map((_, i) => points.map((__, j) => (i === j ? 0 : s)));
  const pathOf = (seconds: (stops: number) => number): Router['path'] =>
    async (points) => ({ seconds: seconds(points.length - 1), meters: 1, line: { type: 'LineString', coordinates: points.map((p) => [p.lng, p.lat]) } });
  const four = [...STOPS, stop('c', { lng: -92.97, lat: 45 }), stop('d', { lng: -92.96, lat: 45 })];

  it('with no displays in reach returns an empty route', async () => {
    const r = await planRoute({ ...REQ, finish: REQ.start }, { candidates: async () => [], router: { table: jest.fn(), path: jest.fn() } });
    expect(r).toEqual({ stops: [], seconds: 0, meters: 0, line: { type: 'LineString', coordinates: [] }, displays: 0, lit: 0, estimated: false });
  });

  it('fits the stops to the time limit before routing', async () => {
    const r = await planRoute({ ...REQ, minutes: 30 }, { candidates: async () => four.slice(0, 3), router: { table: uniform(600), path: pathOf(() => 1) } });
    expect(r.stops).toHaveLength(2);
  });

  it('leaves time to reach the finish', async () => {
    // Both stops are a minute apart; the finish is 25 minutes from everything, so only one stop fits in 30.
    const table: Router['table'] = async (points) => points.map((_, i) => points.map((__, j) => (i === j ? 0 : i === points.length - 1 || j === points.length - 1 ? 1500 : 60)));
    const r = await planRoute({ ...REQ, where: 'trip', minutes: 30, finish: { lng: -92.9, lat: 45 } }, { candidates: async () => STOPS, router: { table, path: pathOf(() => 0) } });
    expect(r.stops).toHaveLength(1);
  });

  it('keeps every stop when the drawn path fills the time limit exactly', async () => {
    const r = await planRoute({ ...REQ, minutes: 30 }, { candidates: async () => STOPS, router: { table: uniform(60), path: pathOf(() => 30 * 60 - 2 * STOP_SECONDS) } });
    expect(r.stops).toHaveLength(2);
    expect(r.seconds).toBe(30 * 60);
  });

  it('drops one stop at a time from the end until the drawn path fits', async () => {
    const r = await planRoute({ ...REQ, minutes: 30 }, { candidates: async () => four.slice(0, 3), router: { table: uniform(60), path: pathOf((n) => (n === 3 ? 30 * 60 : 600)) } });
    expect(r.stops).toHaveLength(2);
  });

  it('drops at most two stops, and never the last one, when the drawn path never fits', async () => {
    const never = pathOf(() => 10_000);
    const long = await planRoute({ ...REQ, minutes: 30 }, { candidates: async () => four, router: { table: uniform(60), path: never } });
    expect(long.stops).toHaveLength(2);
    const short = await planRoute({ ...REQ, minutes: 30 }, { candidates: async () => STOPS, router: { table: uniform(60), path: never } });
    expect(short.stops).toHaveLength(1);
  });

  it('draws straight lines when only the road path fails', async () => {
    const r = await planRoute(REQ, { candidates: async () => STOPS, router: { table: uniform(60), path: async () => { throw new Error('down'); } } });
    const straight = estimatePath([REQ.start, ...r.stops], 'drive');
    expect(r).toMatchObject({ estimated: true, line: straight.line, meters: straight.meters, seconds: straight.seconds + 2 * STOP_SECONDS });
  });

  it('a plan cancelled while drawing the path stays cancelled', async () => {
    const ctrl = new AbortController();
    const path = async () => {
      ctrl.abort();
      throw new Error('aborted');
    };
    await expect(planRoute(REQ, { candidates: async () => STOPS, router: { table: uniform(60), path } }, ctrl.signal)).rejects.toThrow('aborted');
  });

  it('calls a walk\'s times estimated, even from the road network', async () => {
    const r = await planRoute({ ...REQ, travel: 'walk' }, { candidates: async () => STOPS, router: { table: uniform(60), path: pathOf(() => 60) } });
    expect(r.estimated).toBe(true);
  });

  it('looks for a treat only on a date-night loop back to the very start', async () => {
    const treat = jest.fn(async () => null);
    const plan = (finish: RouteRequest['finish'], tonight = false) =>
      planRoute({ ...REQ, goal: 'date', travel: 'walk', minutes: null, finish, tonight }, { candidates: async () => STOPS, router: { table: uniform(60), path: pathOf(() => 60) }, treat, now: new Date(2026, 11, 20, 19) });
    await plan(null);
    await plan(null, true);
    await plan({ lng: -92.9, lat: 45 });
    await plan({ lng: -93, lat: 45.1 });
    expect(treat).not.toHaveBeenCalled();
    await plan({ lng: -93, lat: 45 });
    expect(treat).toHaveBeenCalledTimes(1);
  });

  it('a plan cancelled while looking for a treat stays cancelled', async () => {
    const ctrl = new AbortController();
    const treat = async () => {
      ctrl.abort();
      throw new Error('aborted');
    };
    const req: RouteRequest = { ...REQ, goal: 'date', travel: 'walk', finish: REQ.start };
    await expect(planRoute(req, { candidates: async () => STOPS, router: { table: uniform(60), path: pathOf(() => 60) }, treat }, ctrl.signal)).rejects.toThrow('aborted');
  });
});

describe('tonight, edges', () => {
  const day = (h: number, m = 0) => new Date(2026, 11, 20, h, m);

  it('leaves now before noon and from dusk on, and at dusk from noon until then', () => {
    const dusk = 17 * 60;
    const morning = day(11);
    expect(leaveAt(morning, dusk)).toBe(morning);
    const atDusk = day(17);
    expect(leaveAt(atDusk, dusk)).toBe(atDusk);
    expect(leaveAt(day(12), dusk)).toEqual(day(17));
  });

  it('keeps the order when running it backwards puts no more than a billionth more first', () => {
    expect(bestFirst([0, 1, 2, 3, 4, 5], lights(0, 0, 0, 0, 0, 1e-9), 'lights')).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe('routeRequest, edges', () => {
  const set = { where: 'area' as const, goal: 'popular' as const, minutes: 60 as const, travel: 'drive' as const, miles: 5, detour: 1 as const };
  const box = { minLng: -93.3, minLat: 44.9, maxLng: -93.1, maxLat: 45 };
  const none: Places = { box: null, me: null, home: null, place: null, from: null, to: null };
  // Exactly 190 km north of the equator, to the last bit: the widest area the database plans in.
  const edge = { lng: -93, lat: 1.7087110512455879 };
  const equator = { lng: -93, lat: 0 };

  it('says what is missing for each choice', () => {
    expect(routeRequest(set, none)).toStrictEqual({ problem: 'Move the map to the area you want to see.' });
    expect(routeRequest({ ...set, where: 'me' }, none)).toStrictEqual({ problem: 'Turn on your location to plan a route around you.' });
    expect(routeRequest({ ...set, where: 'home' }, none)).toStrictEqual({ problem: 'Save your home in the near-you list to plan around it.' });
    expect(routeRequest({ ...set, where: 'place', goal: 'date' }, none)).toStrictEqual({ problem: 'Search for a place to plan around.' });
  });

  it('plans this map area inside its outline, with no finish unless it is date night', () => {
    const me = { lng: -93.2, lat: 44.95 };
    expect(routeRequest(set, { ...none, box, me })).toEqual({
      where: 'area', goal: 'popular', minutes: 60, travel: 'drive', finish: null, meters: 0, start: me,
      area: { type: 'Polygon', coordinates: [[[-93.3, 44.9], [-93.1, 44.9], [-93.1, 45], [-93.3, 45], [-93.3, 44.9]]] },
    });
  });

  it('plans an area or a trip exactly as wide as the database allows', () => {
    expect(meters(equator, edge)).toBe(190_000);
    expect(boxTooBig({ minLng: equator.lng, minLat: equator.lat, maxLng: edge.lng, maxLat: edge.lat })).toBe(false);
    expect(routeRequest({ ...set, where: 'trip' }, { ...none, from: equator, to: edge })).not.toHaveProperty('problem');
  });
});

describe('inBox', () => {
  const box = { minLng: -93.3, minLat: 44.9, maxLng: -93.1, maxLat: 45 };

  it('counts the edges as inside and anything past one side as outside', () => {
    for (const p of [{ lng: -93.3, lat: 44.95 }, { lng: -93.1, lat: 44.95 }, { lng: -93.2, lat: 44.9 }, { lng: -93.2, lat: 45 }]) expect(inBox(p, box)).toBe(true);
    for (const p of [{ lng: -93.4, lat: 44.95 }, { lng: -93, lat: 44.95 }, { lng: -93.2, lat: 44.8 }, { lng: -93.2, lat: 45.1 }]) expect(inBox(p, box)).toBe(false);
  });
});

describe('labels, edges', () => {
  it('says one hour as "1 hr", and one stop, one display and no lit ones in the singular', () => {
    expect(formatMinutes(60 * 60)).toBe('1 hr');
    expect(routeSummary({ stops: STOPS.slice(0, 1), seconds: 60, meters: 50, line: { type: 'LineString', coordinates: [] }, displays: 1, lit: 0, estimated: false }))
      .toBe('1 stop · 1 min · 0.1 mi · 1 display');
  });

  it('names a display by its title, or as a display', () => {
    expect(stopName(stop('x', { title: 'Porch Glow', city: 'Edina' }))).toBe('Porch Glow');
    expect(stopName(stop('x', { title: null }))).toBe('A display');
  });

  it('puts ten points in one Google Maps link', () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ lng: -93 + i / 100, lat: 45 }));
    expect(googleLegs(ten, 'drive')).toHaveLength(1);
    expect(googleLegs([{ lng: -93, lat: 45 }], 'drive')).toEqual(['https://www.google.com/maps/dir/?api=1&destination=45.000000%2C-93.000000&travelmode=driving']);
  });
});
