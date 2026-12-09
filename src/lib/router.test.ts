import { estimatePath, estimateSeconds, estimateTable, meters, osrmRouter } from '@/lib/router';

const A = { lng: -93.2, lat: 44.97 };
const B = { lng: -93.1, lat: 44.97 };

function fake(answer: { ok?: boolean; status?: number; body?: unknown }) {
  const urls: string[] = [];
  const fetcher = async (url: string) => {
    urls.push(url);
    return { ok: answer.ok ?? true, status: answer.status ?? 200, json: async () => answer.body };
  };
  return { urls, fetcher };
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
    expect(p.line.coordinates).toEqual([[A.lng, A.lat], [B.lng, B.lat], [A.lng, A.lat]]);
    expect(p.seconds).toBeCloseTo(2 * estimateSeconds(A, B, 'drive'), 6);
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

  it('throws on an HTTP error or an answer that is not Ok, so the caller can fall back', async () => {
    await expect(osrmRouter('http://osrm.test', fake({ ok: false, status: 429 }).fetcher).table([A, B], 'drive')).rejects.toThrow('Routing failed (429)');
    await expect(osrmRouter('http://osrm.test', fake({ body: { code: 'NoRoute', message: 'Impossible route' } }).fetcher).path([A, B], 'drive'))
      .rejects.toThrow('Routing failed (Impossible route)');
    await expect(osrmRouter('http://osrm.test', fake({ body: { code: 'Ok', routes: [] } }).fetcher).path([A, B], 'drive')).rejects.toThrow('no route');
  });

  it('walks on the estimate without asking the drive-only server', async () => {
    const { urls, fetcher } = fake({ body: {} });
    const router = osrmRouter('http://osrm.test', fetcher);
    expect(await router.table([A, B], 'walk')).toEqual(estimateTable([A, B], 'walk'));
    expect((await router.path([A, B], 'walk')).line.coordinates).toHaveLength(2);
    expect(urls).toEqual([]);
  });
});
