import { openMeteo, windChill } from '@/lib/weather';

describe('windChill', () => {
  it('matches the National Weather Service table', () => {
    expect(Math.round(windChill(0, 15))).toBe(-19);
    expect(Math.round(windChill(10, 10))).toBe(-4);
  });

  it('is the air temperature when it is mild or calm', () => {
    expect(windChill(55, 20)).toBe(55);
    expect(windChill(5, 2)).toBe(5);
  });
});

describe('openMeteo', () => {
  it('asks for the current temperature and wind near the start, rounded to about 1 km', async () => {
    const urls: string[] = [];
    const w = openMeteo('https://weather.test', async (url) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => ({ current: { temperature_2m: 0, wind_speed_10m: 15 } }) };
    });
    expect(Math.round(await w.windChill({ lng: -93.123456, lat: 44.987654 }))).toBe(-19);
    const u = new URL(urls[0]);
    expect(u.pathname).toBe('/v1/forecast');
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
});
