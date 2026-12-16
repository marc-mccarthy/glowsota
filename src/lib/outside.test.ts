import { Platform } from 'react-native';

import { photonGeocoder, photonTreats } from './geocoder';
import { APP_AGENT, outsideFetch, siteFor } from './outside';
import { osrmRouter } from './router';
import { openMeteo } from './weather';

function fakeFetch(body: unknown = {}) {
  const calls: [string, RequestInit][] = [];
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => (calls.push([url, init]), { ok: true, status: 200, json: async () => body })) as unknown as typeof fetch;
  return calls;
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

describe('outsideFetch', () => {
  it.each(['android', 'ios'] as const)('names the app on %s, since free services refuse a stock library agent', async (os) => {
    jest.replaceProperty(Platform, 'OS', os);
    const calls = fakeFetch();
    const signal = new AbortController().signal;
    await outsideFetch('https://photon.example/api/?q=Edina', { signal });
    expect(calls).toEqual([['https://photon.example/api/?q=Edina', { signal, headers: { 'User-Agent': APP_AGENT } }]]);
    expect(APP_AGENT).toMatch(/^LitAndFound\/\S+ \(\+https:\/\//);
  });

  it('leaves the browser its own agent on the web', async () => {
    const calls = fakeFetch();
    await outsideFetch('https://photon.example/api/?q=Edina', {});
    expect(calls).toEqual([['https://photon.example/api/?q=Edina', {}]]);
  });
});

describe('the outside services', () => {
  it('reach the network through outsideFetch unless a test hands them a fetcher', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const calls = fakeFetch({ features: [], code: 'Ok', durations: [[0]], routes: [], current: { temperature_2m: 20, wind_speed_10m: 5 } });
    const here = { lng: -93.2, lat: 44.97 };
    await photonGeocoder('https://photon.example').search('Edina', null);
    await photonTreats('https://photon.example')(here);
    await osrmRouter('https://osrm.example').table([here, here], 'drive');
    await openMeteo('https://weather.example').windChill(here);
    expect(calls.map(([url]) => new URL(url).host)).toEqual(['photon.example', 'photon.example', 'osrm.example', 'weather.example']);
    for (const [, init] of calls) expect(init.headers).toEqual({ 'User-Agent': APP_AGENT });
  });
});

describe('siteFor', () => {
  it('puts the live site on the root domain the build carries', () => {
    expect(siteFor('mccorlabs.com')).toBe('https://lit-and-found.mccorlabs.com');
  });
});
