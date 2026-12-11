import { Platform } from 'react-native';

import { APP_AGENT, outsideFetch } from './outside';

function fakeFetch() {
  const calls: [string, RequestInit][] = [];
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => (calls.push([url, init]), { ok: true })) as unknown as typeof fetch;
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
