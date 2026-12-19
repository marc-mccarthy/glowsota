import { estimatePath, estimateSeconds, estimateTable, meters, osrmRouter, withTimeout } from '@/lib/router';

const A = { lng: -93.2, lat: 44.97 };
const B = { lng: -93.1, lat: 44.97 };

function fake(answer: { ok?: boolean; status?: number; body?: unknown }) {
  const urls: string[] = [];
  const inits: { signal?: AbortSignal }[] = [];
  const fetcher = async (url: string, init: { signal?: AbortSignal }) => {
    urls.push(url);
    inits.push(init);
    return { ok: answer.ok ?? true, status: answer.status ?? 200, json: async () => answer.body };
  };
  return { urls, inits, fetcher };
}

describe('straight-line estimate', () => {
  it('measures meters on the earth', () => {
    expect(meters(A, B)).toBeGreaterThan(7800);
    expect(meters(A, B)).toBeLessThan(7950);
  });

  it('drives at 25 km/h and walks at 4.5 km/h on roads 1.4 times longer than the straight line', () => {
    const m = meters(A, B) * 1.4;
    expect(estimateSeconds(A, B, 'drive')).toBeCloseTo(m / (25000 / 3600), 6);
    expect(estimateSeconds(A, B, 'walk')).toBeCloseTo(m / (4500 / 3600), 6);
    expect(estimateTable([A, B], 'drive')[0][0]).toBe(0);
  });

  it('draws straight lines between the stops', () => {
    const p = estimatePath([A, B, A], 'drive');
    expect(p.line).toEqual({ type: 'LineString', coordinates: [[A.lng, A.lat], [B.lng, B.lat], [A.lng, A.lat]] });
    expect(p.seconds).toBeCloseTo(2 * estimateSeconds(A, B, 'drive'), 6);
    expect(p.meters).toBeCloseTo(2 * meters(A, B) * 1.4, 6);
  });
});

describe('osrmRouter', () => {
  it('asks the table service for drive times, rounding points to about 10 m', async () => {
    const { urls, fetcher } = fake({ body: { code: 'Ok', durations: [[0, 400], [410, 0]] } });
    const table = await osrmRouter('http://osrm.test', fetcher).table([{ lng: -93.123456, lat: 44.987654 }, B], 'drive');
    expect(table).toEqual([[0, 400], [410, 0]]);
    expect(urls).toEqual(['http://osrm.test/table/v1/driving/-93.1235,44.9877;-93.1000,44.9700?annotations=duration']);
  });

  it('fills a pair the roads cannot join with the estimate', async () => {
    const { fetcher } = fake({ body: { code: 'Ok', durations: [[0, null], [410, 0]] } });
    const table = await osrmRouter('http://osrm.test', fetcher).table([A, B], 'drive');
    expect(table[0][1]).toBeCloseTo(estimateSeconds(A, B, 'drive'), 6);
  });

  it('returns the road path with its time and length', async () => {
    const geometry = { type: 'LineString', coordinates: [[A.lng, A.lat], [-93.15, 44.98], [B.lng, B.lat]] };
    const { urls, fetcher } = fake({ body: { code: 'Ok', routes: [{ duration: 700, distance: 9100, geometry }] } });
    const path = await osrmRouter('http://osrm.test', fetcher).path([A, B], 'drive');
    expect(path).toEqual({ seconds: 700, meters: 9100, line: geometry });
    expect(urls[0]).toBe('http://osrm.test/route/v1/driving/-93.2000,44.9700;-93.1000,44.9700?overview=full&geometries=geojson');
  });

  it('passes the caller\'s stop signal to the server request', async () => {
    const { inits, fetcher } = fake({ body: { code: 'Ok', durations: [[0]] } });
    const signal = new AbortController().signal;
    await osrmRouter('http://osrm.test', fetcher).table([A], 'drive', signal);
    expect(inits).toEqual([{ signal }]);
  });

  it('throws on an HTTP error or an answer that is not Ok, so the caller can fall back', async () => {
    await expect(osrmRouter('http://osrm.test', fake({ ok: false, status: 429 }).fetcher).table([A, B], 'drive')).rejects.toThrow('Routing failed (429)');
    await expect(osrmRouter('http://osrm.test', fake({ body: { code: 'NoRoute', message: 'Impossible route' } }).fetcher).path([A, B], 'drive'))
      .rejects.toThrow('Routing failed (Impossible route)');
    await expect(osrmRouter('http://osrm.test', fake({ body: { code: 'Ok', routes: [] } }).fetcher).path([A, B], 'drive')).rejects.toThrow('no route');
  });

  it('names the failure even when the server gives no message', async () => {
    await expect(osrmRouter('http://osrm.test', fake({ body: { code: 'NoRoute' } }).fetcher).path([A, B], 'drive')).rejects.toThrow('Routing failed (NoRoute)');
    await expect(osrmRouter('http://osrm.test', fake({ body: {} }).fetcher).path([A, B], 'drive')).rejects.toThrow('Routing failed (no answer)');
  });

  it('throws when an Ok answer leaves out the times or the routes', async () => {
    await expect(osrmRouter('http://osrm.test', fake({ body: { code: 'Ok' } }).fetcher).table([A, B], 'drive')).rejects.toThrow('Routing failed (no durations)');
    await expect(osrmRouter('http://osrm.test', fake({ body: { code: 'Ok' } }).fetcher).path([A, B], 'drive')).rejects.toThrow('Routing failed (no route)');
  });

  it('walks on the estimate without asking the drive-only server', async () => {
    const { urls, fetcher } = fake({ body: {} });
    const router = osrmRouter('http://osrm.test', fetcher);
    expect(await router.table([A, B], 'walk')).toEqual(estimateTable([A, B], 'walk'));
    expect((await router.path([A, B], 'walk')).line.coordinates).toHaveLength(2);
    expect(urls).toEqual([]);
  });
});

describe('the routing server address', () => {
  const before = process.env.EXPO_PUBLIC_ROUTER_URL;
  afterEach(() => {
    if (before === undefined) delete process.env.EXPO_PUBLIC_ROUTER_URL;
    else process.env.EXPO_PUBLIC_ROUTER_URL = before;
  });

  function routerUrl() {
    let url!: string;
    jest.isolateModules(() => {
      url = jest.requireActual<typeof import('@/lib/router')>('@/lib/router').ROUTER_URL;
    });
    return url;
  }

  it('is the public OSRM server unless the app names its own', () => {
    delete process.env.EXPO_PUBLIC_ROUTER_URL;
    expect(routerUrl()).toBe('https://router.project-osrm.org');
    process.env.EXPO_PUBLIC_ROUTER_URL = 'https://osrm.example.org';
    expect(routerUrl()).toBe('https://osrm.example.org');
  });
});

describe('withTimeout', () => {
  function fakeRouter() {
    return { table: jest.fn().mockResolvedValue([[0]]), path: jest.fn().mockResolvedValue({ seconds: 1, meters: 2, line: { type: 'LineString', coordinates: [] } }) };
  }

  it('passes each request through with a signal that stops when the caller stops', async () => {
    const r = fakeRouter();
    const caller = new AbortController();
    const limited = withTimeout(r, caller.signal);
    await expect(limited.table([A, B], 'drive')).resolves.toEqual([[0]]);
    await expect(limited.path([A, B], 'walk')).resolves.toEqual({ seconds: 1, meters: 2, line: { type: 'LineString', coordinates: [] } });
    expect(r.table).toHaveBeenCalledWith([A, B], 'drive', expect.any(AbortSignal));
    expect(r.path).toHaveBeenCalledWith([A, B], 'walk', expect.any(AbortSignal));
    const signals: AbortSignal[] = [r.table.mock.calls[0][2], r.path.mock.calls[0][2]];
    expect(signals.map((s) => s.aborted)).toEqual([false, false]);
    caller.abort();
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
  });

  it('stops a request that runs past the time limit', async () => {
    const r = fakeRouter();
    await withTimeout(r, new AbortController().signal, 10).table([A], 'drive');
    const signal: AbortSignal = r.table.mock.calls[0][2];
    await new Promise((done) => setTimeout(done, 30));
    expect(signal.aborted).toBe(true);
  });
});
