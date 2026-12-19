import type { SupabaseClient } from '@supabase/supabase-js';

import type { PlannedRoute, RouteStop } from './route';
import { estimatePath, type Router } from './router';
import { addedText, addToTour, byLine, deleteTour, estimateNote, isTourId, nameProblem, removeStop, saveTour, stopCount, suggestName, tourError, tourLink, tourRoute, tourStops, toggleTourStar } from './tours';

const stop = (id: string, city: string | null, kind: RouteStop['kind'] = 'display'): RouteStop => ({
  kind, id, slug: kind === 'display' ? id : null, title: id, city, lng: -93, lat: 45, displays: 1, lit: 0, popular: 0, lights: 1,
});
const route = (stops: RouteStop[]): PlannedRoute => ({
  stops, seconds: 600, meters: 1000, line: { type: 'LineString', coordinates: [] }, displays: stops.length, lit: 0, estimated: false,
});

function rpcClient(result: { data?: unknown; error?: { message: string } | null }) {
  const rpc = jest.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  return { client: { rpc } as unknown as SupabaseClient, rpc };
}

describe('tourStops', () => {
  it('keeps only each stop kind and id, in driving order', () => {
    expect(tourStops(route([stop('b', 'Edina'), stop('12', 'Edina', 'street')]))).toEqual([
      { kind: 'display', id: 'b' },
      { kind: 'street', id: '12' },
    ]);
  });
});

describe('suggestName', () => {
  it('names the tour for the town most stops are in, with the time', () => {
    expect(suggestName(route([stop('a', 'Edina'), stop('b', 'Richfield'), stop('c', 'Richfield')]), 60)).toBe('Richfield lights, 60 min');
  });
  it('breaks a tie by name, and leaves out the time when there is no limit', () => {
    expect(suggestName(route([stop('a', 'Richfield'), stop('b', 'Edina')]), null)).toBe('Edina lights');
  });
  it('falls back when no stop has a town', () => {
    expect(suggestName(route([stop('a', null)]), 30)).toBe('My lights route, 30 min');
  });
  it('ignores stops with no town when counting', () => {
    expect(suggestName(route([stop('a', null), stop('b', null), stop('c', 'Edina')]), null)).toBe('Edina lights');
  });
});

describe('nameProblem', () => {
  it('needs 3 to 60 letters, not counting spaces at the ends', () => {
    expect(nameProblem('  ab  ')).toMatch(/at least 3/);
    expect(nameProblem('abc')).toBeNull();
    expect(nameProblem('x'.repeat(60))).toBeNull();
    expect(nameProblem('x'.repeat(61))).toMatch(/under 61/);
  });
});

describe('words', () => {
  it('builds the share link and counts stops', () => {
    expect(tourLink('a b', 'https://glowsota.app')).toBe('https://glowsota.app/tour/a%20b');
    expect(stopCount(1)).toBe('1 stop');
    expect(stopCount(4)).toBe('4 stops');
  });
  it('turns database errors into plain words, the more specific first', () => {
    expect(tourError('None of these stops are on the map any more')).toMatch(/Plan the route again/);
    expect(tourError('This display is not on the map')).toMatch(/cannot join a tour/);
    expect(tourError('You saved 20 tours today. Try again tomorrow.')).toMatch(/tomorrow/);
    expect(tourError('That name is not allowed')).toBe('That name is not allowed. Choose another.');
    expect(tourError('fetch failed')).toMatch(/connection/);
    expect(tourError('A tour has at most 25 stops')).toBe('A tour has at most 25 stops. Take one off first.');
    expect(tourError('You can only change your own tours')).toBe('You can only change your own tours.');
    expect(tourError('A tour needs at least one stop')).toBe('A tour needs at least one stop. Delete the tour instead.');
  });
});

describe('page words', () => {
  it('accepts only a real tour id from a link', () => {
    expect(isTourId('20000000-0000-4000-8000-000000000001')).toBe(true);
    expect(isTourId('abc')).toBe(false);
    expect(isTourId('20000000-0000-4000-8000-00000000000')).toBe(false);
    expect(isTourId('x20000000-0000-4000-8000-000000000001')).toBe(false);
    expect(isTourId('20000000-0000-4000-8000-000000000001x')).toBe(false);
    expect(isTourId(['20000000-0000-4000-8000-000000000001'])).toBe(false);
  });
  it('hides the made-up handle a new account gets', () => {
    expect(byLine('user_3f9a1c0e7b2d')).toBeNull();
    expect(byLine('snowfamily')).toBe('by snowfamily');
  });
  it('says where a display went, or that it was already there', () => {
    expect(addedText('Lake loop', 3)).toBe('Added to Lake loop as stop 3.');
    expect(addedText('Lake loop', null)).toBe('Already on Lake loop.');
  });
  it('speaks of the walk on a walking route', () => {
    expect(estimateNote('walk')).toMatch(/exact walk\.$/);
    expect(estimateNote('drive')).toMatch(/exact drive\.$/);
  });
});

describe('database calls', () => {
  it('saves the trimmed name and the stops, and returns the new id', async () => {
    const { client, rpc } = rpcClient({ data: 't1' });
    await expect(saveTour('  Loop ', 'walk', 'christmas', route([stop('a', 'Edina')]), client)).resolves.toBe('t1');
    expect(rpc).toHaveBeenCalledWith('save_tour', { p_name: 'Loop', p_travel: 'walk', p_season: 'christmas', p_stops: [{ kind: 'display', id: 'a' }] });
  });
  it('throws the plain message when the database refuses', async () => {
    const { client } = rpcClient({ error: { message: 'Sign in with email to save tours' } });
    await expect(saveTour('Loop', 'drive', 'christmas', route([stop('a', null)]), client)).rejects.toThrow('Sign in with email to save tours.');
  });
  it('adds a display and takes a stop off by kind and id', async () => {
    const { client, rpc } = rpcClient({ data: 3 });
    await expect(addToTour('t1', 'd1', client)).resolves.toBe(3);
    await removeStop('t1', { kind: 'street', id: '7' }, client);
    expect(rpc.mock.calls).toEqual([
      ['add_to_tour', { p_tour: 't1', p_display: 'd1' }],
      ['remove_tour_stop', { p_tour: 't1', p_kind: 'street', p_id: '7' }],
    ]);
  });
  it('throws the plain message when adding to a tour fails', async () => {
    const { client } = rpcClient({ error: { message: 'This display is not on the map' } });
    await expect(addToTour('t1', 'd1', client)).rejects.toThrow('This display is not on the map yet, so it cannot join a tour.');
  });
  it('deletes a tour by id, and throws the plain message when refused', async () => {
    const eq = jest.fn().mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: 'own tours' } });
    const from = jest.fn(() => ({ delete: () => ({ eq }) }));
    const client = { from } as unknown as SupabaseClient;
    await deleteTour('t1', client);
    expect(from).toHaveBeenCalledWith('tours');
    expect(eq).toHaveBeenCalledWith('id', 't1');
    await expect(deleteTour('t2', client)).rejects.toThrow('You can only change your own tours.');
  });
  it('stars and unstars a tour, and a star already there counts as done', async () => {
    const insert = jest.fn().mockResolvedValue({ error: { code: '23505' } });
    const match = jest.fn().mockResolvedValue({ error: null });
    const from = jest.fn(() => ({ insert, delete: () => ({ match }) }));
    const client = { from } as unknown as SupabaseClient;
    await toggleTourStar('t1', 'u1', false, client);
    expect(insert).toHaveBeenCalledWith({ tour_id: 't1', user_id: 'u1' });
    await toggleTourStar('t1', 'u1', true, client);
    expect(match).toHaveBeenCalledWith({ tour_id: 't1', user_id: 'u1' });
    expect(from.mock.calls).toEqual([['tour_stars'], ['tour_stars']]);
  });
  it('throws any other star error', async () => {
    const error = { code: '42501', message: 'denied' };
    const insert = jest.fn().mockResolvedValue({ error });
    const client = { from: () => ({ insert }) } as unknown as SupabaseClient;
    await expect(toggleTourStar('t1', 'u1', false, client)).rejects.toBe(error);
  });
});

describe('tourRoute', () => {
  const two = [{ ...stop('a', 'Edina'), lit: 1 }, { ...stop('12', 'Edina', 'street'), displays: 4, lit: 2, lng: -93.01 }];
  const roads = (path: Router['path']): Router => ({ table: jest.fn(), path });

  it('uses the road path, plus 3 minutes at each stop, and counts displays and lit ones', async () => {
    const line = { type: 'LineString' as const, coordinates: [[-93, 45], [-93.01, 45]] };
    const r = await tourRoute(two, 'drive', roads(async () => ({ seconds: 300, meters: 900, line })));
    expect(r).toMatchObject({ seconds: 300 + 2 * 180, meters: 900, line, displays: 5, lit: 3, estimated: false });
  });
  it('falls back to the straight-line estimate when the routing service fails', async () => {
    const r = await tourRoute(two, 'drive', roads(async () => { throw new Error('Routing failed (503)'); }));
    const straight = estimatePath(two, 'drive');
    expect(r).toMatchObject({ estimated: true, seconds: straight.seconds + 2 * 180, meters: straight.meters });
    expect(r.line.coordinates).toEqual([[-93, 45], [-93.01, 45]]);
  });
  it('needs no routing for one stop, and calls walks estimates', async () => {
    const path = jest.fn();
    expect(await tourRoute(two.slice(0, 1), 'walk', roads(path))).toMatchObject({ seconds: 180, meters: 0, estimated: true });
    expect(path).not.toHaveBeenCalled();
  });
  it('stops when the page is closed instead of estimating', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(tourRoute(two, 'drive', roads(async () => { throw new Error('aborted'); }), ctrl.signal)).rejects.toThrow('aborted');
  });
});
