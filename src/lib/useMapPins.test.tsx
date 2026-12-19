import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { filterArgs, type Filters, NO_FILTERS } from './filters';
import { fetchMapFile } from './mapFiles';
import { supabase, useSession } from './supabase';
import type { DisplayDetail } from './types';
import { useMapPins } from './useMapPins';

let mockConfigured = true;
jest.mock('./supabase', () => ({
  get configured() {
    return mockConfigured;
  },
  supabase: { rpc: jest.fn() },
  useSession: jest.fn(),
}));
jest.mock('./mapFiles', () => ({ ...jest.requireActual('./mapFiles'), fetchMapFile: jest.fn() }));

const rpc = supabase.rpc as jest.Mock;
const session = useSession as jest.Mock;
const fetchFile = fetchMapFile as jest.Mock;

const BOX = { minLng: -94, minLat: 44, maxLng: -93, maxLat: 45 };
const CLOSED = { data: undefined, dataUpdatedAt: 0 };
const IN_VIEW = ['a', 'candy-lane', 'Candy Lane', -93.5, 44.5, 'unknown', true, 3, null, [], 0, false];
const FAR_AWAY = ['b', 'far-house', 'Far House', -100, 40, 'unknown', true, 1, null, [], 0, false];
const LANE = ['c', 'lane-house', 'Lane House', -93.6, 44.6, 'unknown', true, 2, null, [], 0, false];
const EMAIL = { user: { id: 'me', is_anonymous: false } };
const DB_PINS = [{ id: 'db', slug: 'db', title: 'From the database', lng: -93.5, lat: 44.5, lit_state: 'lit', confirmed: true, like_count: 0, thumb: null }];

function files(pins: { at: number; rows: unknown[] | null } | Error, status: { at: number; lit: string[]; dark: string[] } | Error) {
  fetchFile.mockImplementation(async (name: string) => {
    const answer = name === 'status.json' ? status : pins;
    if (answer instanceof Error) throw answer;
    return answer;
  });
}

type Box = typeof BOX | null;

async function render(filters: Filters = NO_FILTERS, open: { data: DisplayDetail | null | undefined; dataUpdatedAt: number } = CLOSED, box: Box = BOX) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = await renderHook((props: { box: Box; filters: Filters }) => useMapPins(props.box, props.filters, open), { wrapper, initialProps: { box, filters } });
  return { ...hook, client };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockConfigured = true;
  rpc.mockResolvedValue({ data: DB_PINS, error: null });
});

describe('useMapPins', () => {
  it('draws a signed-out visitor\'s map from the files, with tonight\'s news, and never asks the database', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW, FAR_AWAY] }, { at: 2000, lit: ['a'], dark: [] });
    const { result } = await render();
    await waitFor(() => expect(result.current.data).toEqual([expect.objectContaining({ id: 'a', lit_state: 'lit' })]));
    expect(fetchFile).toHaveBeenCalledWith('pins-christmas.json');
    expect(fetchFile).toHaveBeenCalledWith('status.json');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('asks the database for an email account, whose blocks the files cannot know', async () => {
    session.mockReturnValue({ user: { id: 'me', is_anonymous: false } });
    const { result } = await render();
    await waitFor(() => expect(result.current.data).toEqual(DB_PINS));
    expect(rpc).toHaveBeenCalledWith('displays_in_bbox', { min_lng: -94, min_lat: 44, max_lng: -93, max_lat: 45, ...filterArgs(NO_FILTERS) });
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('asks the database when the pins file cannot be read', async () => {
    session.mockReturnValue(null);
    files(new Error('Map file pins-christmas.json answered 404'), { at: 2000, lit: [], dark: [] });
    const { result } = await render();
    await waitFor(() => expect(result.current.data).toEqual(DB_PINS));
  });

  it('asks the database when the season is too big for one file', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: null }, { at: 2000, lit: [], dark: [] });
    const { result } = await render();
    await waitFor(() => expect(result.current.data).toEqual(DB_PINS));
  });

  it('still draws the file\'s pins when the status file is missing', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW] }, new Error('Map file status.json answered 404'));
    const { result } = await render();
    await waitFor(() => expect(result.current.data).toEqual([expect.objectContaining({ id: 'a', lit_state: 'unknown' })]));
    expect(rpc).not.toHaveBeenCalled();
  });

  it('shows an open display\'s own newer state on its pin', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW] }, { at: 2000, lit: ['a'], dark: [] });
    const open = { data: { id: 'a', lit_state: 'dark', confirmed: true, like_count: 4, as_of: 3000 } as DisplayDetail, dataUpdatedAt: 3000 };
    const { result } = await render(NO_FILTERS, open);
    await waitFor(() => expect(result.current.data).toEqual([expect.objectContaining({ id: 'a', lit_state: 'dark', like_count: 4 })]));
  });

  it('asks for nothing until the sign-in state is known', async () => {
    session.mockReturnValue(undefined);
    const { result } = await render();
    await waitFor(() => expect(result.current.data).toBeUndefined());
    expect(fetchFile).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('reports a failed database read, so the map can offer to try again', async () => {
    session.mockReturnValue({ user: { id: 'me', is_anonymous: false } });
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    const { result } = await render();
    await waitFor(() => expect(result.current.isError).toBe(true));
    rpc.mockResolvedValue({ data: DB_PINS, error: null });
    await result.current.refetch();
    await waitFor(() => expect(result.current.data).toEqual(DB_PINS));
  });

  it('asks for nothing when the app has no database set up', async () => {
    mockConfigured = false;
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW] }, { at: 2000, lit: [], dark: [] });
    const { result, rerender } = await render();
    session.mockReturnValue(EMAIL);
    rerender({ box: BOX, filters: NO_FILTERS });
    await waitFor(() => expect(result.current).toMatchObject({ data: undefined, isError: false }));
    expect(fetchFile).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('asks the database for nothing until the map knows what is in view', async () => {
    session.mockReturnValue(EMAIL);
    const { result } = await render(NO_FILTERS, CLOSED, null);
    await waitFor(() => expect(result.current.data).toBeUndefined());
    expect(rpc).not.toHaveBeenCalled();
  });

  it('asks the database again for the new view and when the pins are marked stale', async () => {
    session.mockReturnValue(EMAIL);
    const { result, rerender, client } = await render();
    await waitFor(() => expect(result.current.data).toEqual(DB_PINS));
    const moved = { minLng: -95, minLat: 43, maxLng: -94, maxLat: 44 };
    rerender({ box: moved, filters: NO_FILTERS });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('displays_in_bbox', { min_lng: -95, min_lat: 43, max_lng: -94, max_lat: 44, ...filterArgs(NO_FILTERS) }));
    rpc.mockClear();
    await act(() => client.invalidateQueries({ queryKey: ['pins'] }));
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('switches to the database once the visitor signs in with email, even with the files loaded', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW] }, { at: 2000, lit: [], dark: [] });
    const { result, rerender } = await render();
    await waitFor(() => expect(result.current.data).toEqual([expect.objectContaining({ id: 'a' })]));
    session.mockReturnValue(EMAIL);
    rerender({ box: BOX, filters: NO_FILTERS });
    await waitFor(() => expect(result.current.data).toEqual(DB_PINS));
  });

  it('draws the file\'s pins while a display\'s details are still loading', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW] }, { at: 2000, lit: ['a'], dark: [] });
    const { result } = await render(NO_FILTERS, { data: null, dataUpdatedAt: 3000 });
    await waitFor(() => expect(result.current.data).toEqual([expect.objectContaining({ id: 'a', lit_state: 'lit' })]));
  });

  it('draws nothing from a pins file without its time', async () => {
    session.mockReturnValue(null);
    files({ rows: [IN_VIEW] } as unknown as { at: number; rows: unknown[] }, { at: 2000, lit: [], dark: [] });
    const { result, client } = await render();
    await waitFor(() => expect(client.getQueryData(['pins-file', 'christmas'])).toEqual({ rows: [IN_VIEW] }));
    expect(result.current).toMatchObject({ data: undefined, isError: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('shows only the displays lit tonight when that filter is on', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW, LANE] }, { at: 2000, lit: ['a'], dark: [] });
    const { result } = await render({ ...NO_FILTERS, flags: ['lit'] });
    await waitFor(() => expect(result.current.data).toEqual([expect.objectContaining({ id: 'a', lit_state: 'lit' })]));
  });

  it('reloads the pins file when the map asks to try again', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW] }, { at: 2000, lit: [], dark: [] });
    const { result } = await render();
    await waitFor(() => expect(result.current).toMatchObject({ data: [expect.objectContaining({ id: 'a' })], isError: false }));
    fetchFile.mockClear();
    await act(async () => {
      await result.current.refetch();
    });
    expect(fetchFile).toHaveBeenCalledWith('pins-christmas.json');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('reads the new season\'s file when the season changes', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW] }, { at: 2000, lit: [], dark: [] });
    const { result, rerender, client } = await render();
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(client.getQueryData(['pins-file', 'christmas'])).toEqual({ at: 1000, rows: [IN_VIEW] });
    rerender({ box: BOX, filters: { ...NO_FILTERS, season: 'halloween' } });
    await waitFor(() => expect(fetchFile).toHaveBeenCalledWith('pins-halloween.json'));
  });

  it('gives up on a missing status file at once rather than trying again', async () => {
    session.mockReturnValue(null);
    files({ at: 1000, rows: [IN_VIEW] }, new Error('Map file status.json answered 404'));
    const { client } = await render();
    await waitFor(() => expect(client.getQueryState(['map-status'])?.status).toBe('error'));
    expect(fetchFile.mock.calls.filter(([name]) => name === 'status.json')).toHaveLength(1);
  });
});
