import type { Place } from './geocoder';
import { inMetro, looksLikeAddress, searchAll, type Sources } from './search';
import { supabase } from './supabase';

jest.mock('./supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('./geocoder', () => ({ geocoder: { search: jest.fn(async () => []) } }));

const MPLS = { lng: -93.27, lat: 44.98 };
const DENVER = { lng: -104.99, lat: 39.74 };

const place = (label: string, kind: Place['kind'] = 'place'): Place => ({ kind, label, detail: 'Minnesota', lng: -93, lat: 45, zoom: 12 });

function sources(over: Partial<Sources> = {}) {
  const s = {
    displays: jest.fn(async () => [{ kind: 'display' as const, id: 'display:a', slug: 'a', label: 'Candy Cane Lane', detail: 'Edina', lng: -93.3, lat: 44.9, zoom: 16 }]),
    metroAddresses: jest.fn(async () => [place('123 Maple St', 'address')]),
    geocoder: { search: jest.fn(async () => [place('Edina'), place('Edina')]) },
    ...over,
  };
  return s;
}

describe('searchAll', () => {
  it('needs at least 3 letters', async () => {
    const s = sources();
    expect(await searchAll('  ed ', MPLS, s)).toEqual({ rows: [], partial: false });
    expect(s.displays).not.toHaveBeenCalled();
  });

  it('puts names starting with the query first, displays before places, without repeats', async () => {
    const display = (label: string) => ({ kind: 'display' as const, id: `display:${label}`, slug: label, label, detail: 'Edina', lng: -93.3, lat: 44.9, zoom: 16 });
    const s = sources({
      displays: jest.fn(async () => [display('Lights of Edina'), display('Edina Glow')]),
      geocoder: { search: jest.fn(async () => [place('Edina'), place('Edina'), place('West Edina')]) },
    });
    const { rows } = await searchAll('edina', MPLS, s);
    expect(rows.map((r) => r.label)).toEqual(['Edina Glow', 'Edina', 'Lights of Edina', 'West Edina']);
  });

  it('shows at most 5 places', async () => {
    const s = sources({ metroAddresses: jest.fn(async () => Array.from({ length: 8 }, (_, i) => place(`${i + 1} Maple St`, 'address'))) });
    const { rows } = await searchAll('123 maple', MPLS, s);
    expect(rows.filter((r) => r.kind === 'address')).toHaveLength(5);
  });

  it('uses MetroGIS addresses first for an address inside the Twin Cities', async () => {
    const s = sources();
    const { rows } = await searchAll('123 maple', MPLS, s);
    expect(rows.map((r) => r.label)).toContain('123 Maple St');
    expect(s.geocoder.search).not.toHaveBeenCalled();
  });

  it('falls back to the geocoder when MetroGIS has no match', async () => {
    const s = sources({ metroAddresses: jest.fn(async () => []) });
    await searchAll('123 maple', MPLS, s);
    expect(s.geocoder.search).toHaveBeenCalledWith('123 maple', MPLS, undefined);
  });

  it('asks the geocoder, marked partial, when the MetroGIS search fails', async () => {
    const s = sources({ displays: jest.fn(async () => []), metroAddresses: jest.fn(async () => Promise.reject(new Error('refused'))) });
    const { rows, partial } = await searchAll('123 maple', MPLS, s);
    expect(rows.map((r) => r.label)).toEqual(['Edina']);
    expect(partial).toBe(true);
  });

  it('passes the abort signal to every source', async () => {
    const s = sources({ metroAddresses: jest.fn(async () => []) });
    const signal = new AbortController().signal;
    await searchAll('123 maple', MPLS, s, signal);
    expect(s.displays).toHaveBeenCalledWith('123 maple', MPLS, signal);
    expect(s.metroAddresses).toHaveBeenCalledWith('123 maple', MPLS, signal);
    expect(s.geocoder.search).toHaveBeenCalledWith('123 maple', MPLS, signal);
  });

  it('looks for displays of the season the map shows', async () => {
    const s = sources();
    await searchAll('pumpkin', MPLS, s, undefined, 'halloween');
    expect(s.displays).toHaveBeenCalledWith('pumpkin', MPLS, undefined, 'halloween');
  });

  it('uses the geocoder for addresses outside the Twin Cities and for names', async () => {
    const s = sources();
    await searchAll('123 maple', DENVER, s);
    await searchAll('maple grove', MPLS, s);
    expect(s.metroAddresses).not.toHaveBeenCalled();
    expect(s.geocoder.search).toHaveBeenCalledTimes(2);
  });

  it('still shows displays when the geocoder fails, marked partial', async () => {
    const s = sources({ geocoder: { search: jest.fn(async () => Promise.reject(new Error('down'))) } });
    const { rows, partial } = await searchAll('edina', MPLS, s);
    expect(rows.map((r) => r.kind)).toEqual(['display']);
    expect(partial).toBe(true);
  });

  it('fails, rather than saying nothing was found, when the geocoder fails and no display matches', async () => {
    const s = sources({ displays: jest.fn(async () => []), geocoder: { search: jest.fn(async () => Promise.reject(new Error('down'))) } });
    await expect(searchAll('denver', MPLS, s)).rejects.toThrow('down');
  });

  it('fails when every source fails', async () => {
    const s = sources({ displays: jest.fn(async () => Promise.reject(new Error('db'))), geocoder: { search: jest.fn(async () => Promise.reject(new Error('down'))) } });
    await expect(searchAll('edina', MPLS, s)).rejects.toThrow('down');
  });
});

describe('helpers', () => {
  it('knows the Twin Cities', () => {
    expect(inMetro(MPLS)).toBe(true);
    expect(inMetro(DENVER)).toBe(false);
    expect(inMetro(null)).toBe(false);
  });

  it('spots a house number followed by a street', () => {
    expect(looksLikeAddress('123 maple')).toBe(true);
    expect(looksLikeAddress('77A Rose')).toBe(true);
    expect(looksLikeAddress('1234')).toBe(false);
    expect(looksLikeAddress('maple 123')).toBe(false);
  });
});

describe('searchAll with the database', () => {
  const rpc = supabase.rpc as jest.Mock;

  function answers(byName: Record<string, { data: unknown; error: unknown }>) {
    const abort = jest.fn();
    rpc.mockImplementation((name: string) => {
      const reply = Promise.resolve(byName[name]);
      return Object.assign(reply, { abortSignal: (signal: AbortSignal) => (abort(signal), reply) });
    });
    return abort;
  }

  it('asks for displays in the season and addresses near the map, and can be cancelled', async () => {
    const abort = answers({
      search_displays: { data: [{ slug: 'maple-glow', title: '123 Maple Glow', city: 'Edina', lng: -93.3, lat: 44.9 }], error: null },
      search_addresses: { data: [{ full_address: '123 Maple St', city: 'Edina', zip: '55424', lng: -93.31, lat: 44.91 }], error: null },
    });
    const signal = new AbortController().signal;
    const { rows } = await searchAll('123 Maple', MPLS, undefined, signal, 'halloween');
    expect(rpc).toHaveBeenCalledWith('search_displays', { p_query: '123 Maple', p_lng: MPLS.lng, p_lat: MPLS.lat, p_season: 'halloween' });
    expect(rpc).toHaveBeenCalledWith('search_addresses', { p_query: '123 Maple', p_lng: MPLS.lng, p_lat: MPLS.lat });
    expect(abort).toHaveBeenCalledWith(signal);
    expect(rows).toEqual(expect.arrayContaining([
      { kind: 'display', id: 'display:maple-glow', slug: 'maple-glow', label: '123 Maple Glow', detail: 'Edina', lng: -93.3, lat: 44.9, zoom: 16 },
      expect.objectContaining({ kind: 'address', label: '123 Maple St', detail: 'Edina 55424', city: 'Edina', zip: '55424', zoom: 17 }),
    ]));
  });

  it('passes a database failure on when nothing else was found', async () => {
    answers({ search_displays: { data: null, error: { message: 'down' } } });
    await expect(searchAll('Candy', null)).rejects.toMatchObject({ message: 'down' });
  });
});
