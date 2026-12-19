import { openMeteo, type Weather, windChill } from '@/lib/weather';

describe('windChill', () => {
  it('matches the National Weather Service table', () => {
    expect(Math.round(windChill(0, 15))).toBe(-19);
    expect(Math.round(windChill(10, 10))).toBe(-4);
  });

  it('is the air temperature when it is mild or calm', () => {
    expect(windChill(55, 20)).toBe(55);
    expect(windChill(5, 2)).toBe(5);
  });

  it('uses the formula at exactly 50 °F and at exactly 3 mph', () => {
    expect(Math.round(windChill(50, 20))).toBe(44);
    expect(Math.round(windChill(0, 3))).toBe(-7);
  });
});

describe('openMeteo', () => {
  it('asks for the current temperature and wind near the start, rounded to about 1 km', async () => {
    const urls: string[] = [];
    const inits: { signal?: AbortSignal }[] = [];
    const w = openMeteo('https://weather.test', async (url, init) => {
      urls.push(url);
      inits.push(init);
      return { ok: true, status: 200, json: async () => ({ current: { temperature_2m: 0, wind_speed_10m: 15 } }) };
    });
    const { signal } = new AbortController();
    expect(Math.round(await w.windChill({ lng: -93.123456, lat: 44.987654 }, signal))).toBe(-19);
    expect(inits).toEqual([{ signal }]);
    const u = new URL(urls[0]);
    expect(u.pathname).toBe('/v1/forecast');
    expect(u.searchParams.get('current')).toBe('temperature_2m,wind_speed_10m');
    expect(u.searchParams.get('latitude')).toBe('44.99');
    expect(u.searchParams.get('longitude')).toBe('-93.12');
    expect(u.searchParams.get('temperature_unit')).toBe('fahrenheit');
    expect(u.searchParams.get('wind_speed_unit')).toBe('mph');
  });

  it('throws when the service fails or answers without conditions', async () => {
    const down = openMeteo('https://weather.test', async () => ({ ok: false, status: 503, json: async () => ({}) }));
    await expect(down.windChill({ lng: 0, lat: 0 })).rejects.toThrow('Weather failed (503)');
    const empty = openMeteo('https://weather.test', async () => ({ ok: true, status: 200, json: async () => ({}) }));
    await expect(empty.windChill({ lng: 0, lat: 0 })).rejects.toThrow('no current conditions');
  });

  it('throws when either the temperature or the wind is missing', async () => {
    const answer = (current: object) => openMeteo('https://weather.test', async () => ({ ok: true, status: 200, json: async () => ({ current }) }));
    await expect(answer({ temperature_2m: 0 }).windChill({ lng: 0, lat: 0 })).rejects.toThrow('Weather failed (no current conditions)');
    await expect(answer({ wind_speed_10m: 15 }).windChill({ lng: 0, lat: 0 })).rejects.toThrow('Weather failed (no current conditions)');
  });
});

describe('weather', () => {
  const env = process.env.EXPO_PUBLIC_WEATHER_URL;
  const setEnv = (base: string | undefined) => {
    if (base === undefined) delete process.env.EXPO_PUBLIC_WEATHER_URL;
    else process.env.EXPO_PUBLIC_WEATHER_URL = base;
  };
  afterEach(() => setEnv(env));

  async function askedUrl(base: string | undefined) {
    setEnv(base);
    const fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ current: { temperature_2m: 60, wind_speed_10m: 0 } }) });
    let fresh!: Weather;
    jest.isolateModules(() => {
      jest.doMock('@/lib/outside', () => ({ outsideFetch: fetch }));
      fresh = jest.requireActual('@/lib/weather').weather;
    });
    await fresh.windChill({ lng: 0, lat: 0 });
    return new URL(fetch.mock.calls[0][0] as string).origin;
  }

  it('asks Open-Meteo unless the build names another weather service', async () => {
    expect(await askedUrl(undefined)).toBe('https://api.open-meteo.com');
    expect(await askedUrl('https://weather.test')).toBe('https://weather.test');
  });
});
