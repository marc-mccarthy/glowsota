import type { SupabaseClient } from '@supabase/supabase-js';

import { reportError } from '@/lib/telemetry';

import { loadPush, NO_PUSH, type PushDevice, PushRefused, pushUrl, savePush, SIGN_OUT_WAIT_MS, signOut, withTimeout } from './push';

jest.mock('@/lib/telemetry', () => ({ reportError: jest.fn() }));

function setup(token: string | null, answer: { data?: unknown; error?: object | null } = {}) {
  const rpc = jest.fn().mockResolvedValue({ data: answer.data ?? null, error: answer.error ?? null });
  const device: PushDevice = { platform: 'android', token: jest.fn().mockResolvedValue(token) };
  return { rpc, device, client: { rpc } as unknown as SupabaseClient };
}

describe('loadPush', () => {
  it('reads this phone\'s switches without asking for permission', async () => {
    const m = setup('ExponentPushToken[a]', { data: { follows: true, tours: false } });
    expect(await loadPush(m.device, m.client)).toEqual({ follows: true, tours: false });
    expect(m.device.token).toHaveBeenCalledWith(false);
    expect(m.rpc).toHaveBeenCalledWith('my_push', { p_token: 'ExponentPushToken[a]' });
  });

  it('is off, and asks the database nothing, when the phone does not allow alerts', async () => {
    const m = setup(null);
    expect(await loadPush(m.device, m.client)).toEqual(NO_PUSH);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it('passes a database error on', async () => {
    const m = setup('ExponentPushToken[a]', { error: { message: 'down' } });
    await expect(loadPush(m.device, m.client)).rejects.toMatchObject({ message: 'down' });
  });
});

describe('savePush', () => {
  it('switching on asks the phone, then saves the token with both switches', async () => {
    const m = setup('ExponentPushToken[a]');
    await savePush({ follows: true, tours: false }, m.device, m.client);
    expect(m.device.token).toHaveBeenCalledWith(true);
    expect(m.rpc).toHaveBeenCalledWith('set_push', { p_token: 'ExponentPushToken[a]', p_platform: 'android', p_follows: true, p_tours: false });
  });

  it('switching on when the phone refuses saves nothing and says so', async () => {
    const m = setup(null);
    await expect(savePush({ follows: false, tours: true }, m.device, m.client)).rejects.toBeInstanceOf(PushRefused);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it('switching everything off never asks the phone for permission', async () => {
    const m = setup('ExponentPushToken[a]');
    await savePush(NO_PUSH, m.device, m.client);
    expect(m.device.token).toHaveBeenCalledWith(false);
    expect(m.rpc).toHaveBeenCalledWith('set_push', { p_token: 'ExponentPushToken[a]', p_platform: 'android', p_follows: false, p_tours: false });
  });

  it('switching off on a phone with no token has nothing to forget', async () => {
    const m = setup(null);
    await savePush(NO_PUSH, m.device, m.client);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it('passes a database error on', async () => {
    const m = setup('ExponentPushToken[a]', { error: { message: 'down' } });
    await expect(savePush({ follows: true, tours: true }, m.device, m.client)).rejects.toMatchObject({ message: 'down' });
  });
});

describe('pushUrl', () => {
  it('opens a display or a tour', () => {
    expect(pushUrl({ url: '/d/candy-cane-lane-1a2b' })).toBe('/d/candy-cane-lane-1a2b');
    expect(pushUrl({ url: '/tour/c5100009-0000-4000-a000-000000000009' })).toBe('/tour/c5100009-0000-4000-a000-000000000009');
  });

  it('opens nothing else', () => {
    for (const data of [null, undefined, {}, { url: 7 }, { url: 'https://evil.example/d/x' }, { url: '//evil.example' }, { url: '/admin' }, { url: '/d/x/../../admin' }, { url: '/d/x?next=//evil' }, { url: ['/d/x'] }]) {
      expect(pushUrl(data)).toBeNull();
    }
  });
});

describe('signOut', () => {
  function auth(m: ReturnType<typeof setup>, calls: string[]) {
    m.rpc.mockImplementation(async () => (calls.push('set_push'), { data: null, error: null }));
    const out = jest.fn(async () => (calls.push('signOut'), { error: null }));
    return { out, client: { rpc: m.rpc, auth: { signOut: out } } as unknown as SupabaseClient };
  }

  it('switches this phone\'s alerts off, then signs out', async () => {
    const calls: string[] = [];
    const m = setup('ExponentPushToken[a]');
    const a = auth(m, calls);
    await signOut(m.device, a.client);
    expect(calls).toEqual(['set_push', 'signOut']);
    expect(m.rpc).toHaveBeenCalledWith('set_push', expect.objectContaining({ p_follows: false, p_tours: false }));
  });

  it('still signs out when the alerts could not be switched off', async () => {
    const calls: string[] = [];
    const m = setup('ExponentPushToken[a]');
    const a = auth(m, calls);
    m.rpc.mockImplementation(async () => (calls.push('set_push'), { data: null, error: { message: 'offline' } }));
    await signOut(m.device, a.client);
    expect(calls).toEqual(['set_push', 'signOut']);
    expect(reportError).toHaveBeenCalledWith({ message: 'offline' });
  });

  it('passes a sign-out error on', async () => {
    const m = setup('ExponentPushToken[a]');
    const failure = { message: 'down' };
    const client = { rpc: m.rpc, auth: { signOut: jest.fn().mockResolvedValue({ error: failure }) } } as unknown as SupabaseClient;
    await expect(signOut(m.device, client)).rejects.toBe(failure);
  });
});

describe('a phone with no signal', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('withTimeout fails work that never answers, and passes on work that does', async () => {
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7);
    expect(jest.getTimerCount()).toBe(0);
    const stuck = withTimeout(new Promise(() => {}), 50);
    jest.advanceTimersByTime(50);
    await expect(stuck).rejects.toThrow('No answer after 50 ms');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('still signs out when the phone never answers with its token', async () => {
    const out = jest.fn().mockResolvedValue({ error: null });
    const rpc = jest.fn();
    const device: PushDevice = { platform: 'ios', token: () => new Promise(() => {}) };
    const done = signOut(device, { rpc, auth: { signOut: out } } as unknown as SupabaseClient);
    await jest.advanceTimersByTimeAsync(SIGN_OUT_WAIT_MS);
    await done;
    expect(rpc).not.toHaveBeenCalled();
    expect(out).toHaveBeenCalledTimes(1);
  });
});
