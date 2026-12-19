import { photonGeocoder, photonPlace, photonTreat, photonTreats } from './geocoder';
import * as router from './router';

const feature = (type: string, props: Record<string, string>, coordinates: [number, number] = [-93.27, 44.98]) => ({
  geometry: { coordinates },
  properties: { type, ...props },
});

describe('photonPlace', () => {
  it('writes a house as number and street over its town and state', () => {
    expect(photonPlace(feature('house', { housenumber: '123', street: 'Maple Street', city: 'Minneapolis', state: 'Minnesota', country: 'United States' }))).toEqual({
      kind: 'address', label: '123 Maple Street', detail: 'Minneapolis, Minnesota', lng: -93.27, lat: 44.98, zoom: 17, city: 'Minneapolis',
    });
  });

  it('keeps a US house\'s town and 5-digit ZIP apart', () => {
    expect(photonPlace(feature('house', { housenumber: '9', street: 'Elm St', city: 'Edina', postcode: '55424-1234', countrycode: 'us' }))).toMatchObject({
      kind: 'address', city: 'Edina', zip: '55424',
    });
    expect(photonPlace(feature('house', { housenumber: '9', street: 'Hauptstr', city: 'Berlin', postcode: '10115', countrycode: 'DE' }))).not.toHaveProperty('zip');
  });

  it('takes a ZIP only from the start of a US postcode, and leaves the town empty when there is none', () => {
    expect(photonPlace(feature('house', { housenumber: '9', street: 'Elm St', postcode: 'A55424', countrycode: 'US' }))).toEqual({
      kind: 'address', label: '9 Elm St', detail: '', lng: -93.27, lat: 44.98, zoom: 17, city: '',
    });
    expect(photonPlace(feature('house', { housenumber: '9', street: 'Elm St', city: 'Edina', countrycode: 'US' }))).not.toHaveProperty('zip');
  });

  it('treats a street with no house number as a place, never one house on it', () => {
    expect(photonPlace(feature('street', { name: 'Maple Street', city: 'Minneapolis' }))).toEqual({
      kind: 'place', label: 'Maple Street', detail: 'Minneapolis', lng: -93.27, lat: 44.98, zoom: 16,
    });
    expect(photonPlace(feature('house', { name: 'Como Pavilion', city: 'St Paul' }))?.kind).toBe('place');
    expect(photonPlace(feature('street', { street: 'Maple Street', city: 'Minneapolis' }))).toEqual({
      kind: 'place', label: 'Maple Street', detail: 'Minneapolis', lng: -93.27, lat: 44.98, zoom: 16,
    });
  });

  it('leaves out a state or country that is the place itself', () => {
    expect(photonPlace(feature('state', { name: 'Minnesota', state: 'Minnesota', country: 'United States' }))?.detail).toBe('');
    expect(photonPlace(feature('country', { name: 'Canada', country: 'Canada' }))).toMatchObject({ detail: '', zoom: 5 });
  });

  it('names a city by itself and keeps a foreign country', () => {
    expect(photonPlace(feature('city', { name: 'Winnipeg', city: 'Winnipeg', state: 'Manitoba', country: 'Canada' }))).toMatchObject({
      kind: 'place', label: 'Winnipeg', detail: 'Manitoba, Canada', zoom: 12,
    });
  });

  it('zooms by how big the place is', () => {
    expect(photonPlace(feature('street', { name: 'Summit Avenue', city: 'St Paul' }))?.zoom).toBe(16);
    expect(photonPlace(feature('state', { name: 'Minnesota', state: 'Minnesota' }))?.zoom).toBe(7);
    expect(photonPlace(feature('other', { name: 'Como Zoo' }))?.zoom).toBe(15);
  });

  it('skips results without a name or a position', () => {
    expect(photonPlace(feature('house', {}))).toBeNull();
    expect(photonPlace({ geometry: { coordinates: [] as unknown as [number, number] }, properties: { name: 'x' } })).toBeNull();
    expect(photonPlace({ geometry: { coordinates: [-93] as unknown as [number, number] }, properties: { name: 'x' } })).toBeNull();
    expect(photonPlace({ geometry: { coordinates: [undefined, 44] as unknown as [number, number] }, properties: { name: 'x' } })).toBeNull();
    expect(photonPlace({ properties: { name: 'x' } } as unknown as Parameters<typeof photonPlace>[0])).toBeNull();
  });
});

describe('photonGeocoder', () => {
  it('asks near the given point, rounded to about 1 km, and returns places', async () => {
    const fetcher = jest.fn(async (_url: string) => ({ ok: true, status: 200, json: async () => ({ features: [feature('city', { name: 'Edina', state: 'Minnesota' })] }) }));
    const places = await photonGeocoder('http://geo.test', fetcher).search('edina', { lng: -93.2049, lat: 44.9712 });
    const url = new URL(fetcher.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('http://geo.test/api/');
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'edina', limit: '5', lang: 'en', lat: '44.97', lon: '-93.20' });
    expect(places.map((p) => p.label)).toEqual(['Edina']);
  });

  it('passes the abort signal on, and skips results it cannot show', async () => {
    const signal = new AbortController().signal;
    const fetcher = jest.fn(async (_url: string, _init: { signal?: AbortSignal }) => ({ ok: true, status: 200, json: async () => ({ features: [feature('house', {}), feature('city', { name: 'Edina' })] }) }));
    const places = await photonGeocoder('http://geo.test', fetcher).search('edina', null, signal);
    expect(fetcher.mock.calls[0][1]).toEqual({ signal });
    expect(places.map((p) => p.label)).toEqual(['Edina']);
  });

  it('finds nothing when the answer has no results', async () => {
    const fetcher = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
    expect(await photonGeocoder('http://geo.test', fetcher).search('edina', null)).toEqual([]);
  });

  it('leaves out matches outside the US, such as a Maple Street in Canada or England', async () => {
    const features = [
      feature('house', { housenumber: '1', street: 'Maple St', city: 'Toronto', countrycode: 'CA' }),
      feature('house', { housenumber: '1', street: 'Maple St', city: 'Minneapolis', countrycode: 'US' }),
      feature('house', { housenumber: '1', street: 'Maple St', city: 'Leeds', countrycode: 'GB' }),
    ];
    const fetcher = jest.fn(async (_url: string) => ({ ok: true, status: 200, json: async () => ({ features }) }));
    const places = await photonGeocoder('http://geo.test', fetcher).search('1 maple st', null);
    expect(places.map((p) => p.detail)).toEqual(['Minneapolis']);
  });

  it('fails loudly when the service answers with an error', async () => {
    const fetcher = jest.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
    await expect(photonGeocoder('http://geo.test', fetcher).search('edina', null)).rejects.toThrow('Place search failed (429)');
  });
});

describe('the app\'s geocoder', () => {
  const askedAt = async (env: string | undefined) => {
    const fetched = jest.fn(async (_url: string) => ({ ok: true, status: 200, json: async () => ({ features: [] }) }));
    const saved = process.env.EXPO_PUBLIC_GEOCODER_URL;
    if (env === undefined) delete process.env.EXPO_PUBLIC_GEOCODER_URL;
    else process.env.EXPO_PUBLIC_GEOCODER_URL = env;
    try {
      await jest.isolateModulesAsync(async () => {
        jest.doMock('@/lib/outside', () => ({ outsideFetch: fetched }));
        const { geocoder } = jest.requireActual<typeof import('./geocoder')>('./geocoder');
        await geocoder.search('edina', null);
      });
    } finally {
      if (saved === undefined) delete process.env.EXPO_PUBLIC_GEOCODER_URL;
      else process.env.EXPO_PUBLIC_GEOCODER_URL = saved;
    }
    return new URL(fetched.mock.calls[0][0]).origin;
  };

  it('uses Photon unless the build names another service', async () => {
    expect(await askedAt(undefined)).toBe('https://photon.komoot.io');
    expect(await askedAt('http://geo.test')).toBe('http://geo.test');
  });
});

describe('photonTreat', () => {
  it('writes the address it has and links a search for it', () => {
    expect(photonTreat({ geometry: { coordinates: [-93, 45] }, properties: { name: 'Cocoa', street: 'Main St', city: 'Edina' } })).toEqual({
      name: 'Cocoa', address: 'Main St, Edina', lng: -93, lat: 45, hoursUrl: 'https://www.google.com/maps/search/?api=1&query=Cocoa%2C+Main+St%2C+Edina',
    });
    expect(photonTreat({ geometry: { coordinates: [-93, 45] }, properties: { name: 'Cocoa', district: 'Linden Hills' } })?.address).toBe('Linden Hills');
    expect(photonTreat({ geometry: { coordinates: [-93, 45] }, properties: { name: 'Cocoa' } })).toMatchObject({
      address: '', hoursUrl: 'https://www.google.com/maps/search/?api=1&query=Cocoa',
    });
  });

  it('skips a place without a name or a full position', () => {
    const at = (coordinates: unknown, name = 'Cocoa') => photonTreat({ geometry: { coordinates }, properties: { name } } as Parameters<typeof photonTreat>[0]);
    expect(at([-93, 45], '')).toBeNull();
    expect(at([-93])).toBeNull();
    expect(at([undefined, 45])).toBeNull();
    expect(photonTreat({ properties: { name: 'Cocoa' } } as unknown as Parameters<typeof photonTreat>[0])).toBeNull();
  });
});

describe('photonTreats', () => {
  const cafe = (name: string, coordinates: [number, number], props: Record<string, string> = {}) => ({ geometry: { coordinates }, properties: { name, ...props } });
  const at = { lng: -93.2812345, lat: 44.9498765 };

  it('asks near the point, rounded to about 100 m, for cafes, ice cream and dessert places', async () => {
    const fetcher = jest.fn(async (_url: string) => ({ ok: true, status: 200, json: async () => ({ features: [] }) }));
    expect(await photonTreats('http://geo.test', fetcher)(at)).toBeNull();
    const url = new URL(fetcher.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('http://geo.test/reverse');
    expect(url.searchParams.get('lat')).toBe('44.95');
    expect(url.searchParams.get('lon')).toBe('-93.281');
    expect([...url.searchParams]).toEqual([
      ['lat', '44.95'], ['lon', '-93.281'], ['radius', '1'], ['limit', '10'], ['lang', 'en'],
      ...['amenity:cafe', 'amenity:ice_cream', 'shop:pastry', 'shop:bakery', 'shop:confectionery', 'shop:chocolate'].map((tag) => ['osm_tag', tag]),
    ]);
  });

  it('passes the abort signal on, and finds nothing when the answer has no results', async () => {
    const signal = new AbortController().signal;
    const fetcher = jest.fn(async (_url: string, _init: { signal?: AbortSignal }) => ({ ok: true, status: 200, json: async () => ({}) }));
    expect(await photonTreats('http://geo.test', fetcher)(at, signal)).toBeNull();
    expect(fetcher.mock.calls[0][1]).toEqual({ signal });
  });

  it('still picks a treat exactly 800 m away', async () => {
    const distance = jest.spyOn(router, 'meters').mockReturnValue(800);
    try {
      const fetcher = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ features: [cafe('Edge Cafe', [at.lng, at.lat])] }) }));
      expect(await photonTreats('http://geo.test', fetcher)(at)).toMatchObject({ name: 'Edge Cafe' });
    } finally {
      distance.mockRestore();
    }
  });

  it('picks the nearest within 800 m of the real point, with a link to check its hours', async () => {
    // 0.001 degrees of latitude is about 111 m.
    const features = [cafe('Far Cafe', [at.lng, at.lat + 0.009]), cafe('Second', [at.lng, at.lat + 0.004]), cafe('Cocoa Corner', [at.lng, at.lat + 0.002], { housenumber: '12', street: 'Main St', city: 'Edina' }), { geometry: { coordinates: [at.lng, at.lat] }, properties: {} }];
    const fetcher = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ features }) }));
    const treat = await photonTreats('http://geo.test', fetcher)(at);
    expect(treat).toMatchObject({ name: 'Cocoa Corner', address: '12 Main St, Edina', lng: at.lng, lat: at.lat + 0.002 });
    expect(new URL(treat!.hoursUrl).searchParams.get('query')).toBe('Cocoa Corner, 12 Main St, Edina');
    const far = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ features: [features[0]] }) }));
    expect(await photonTreats('http://geo.test', far)(at)).toBeNull();
  });

  it('fails loudly when the service answers with an error', async () => {
    const fetcher = jest.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    await expect(photonTreats('http://geo.test', fetcher)(at)).rejects.toThrow('Place search failed (503)');
  });
});
