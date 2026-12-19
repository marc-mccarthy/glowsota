import type { SupabaseClient } from '@supabase/supabase-js';

import { starLabel, starText, toggleStar, visitorSession } from './stars';

const SESSION = { access_token: 't', user: { id: 'u1', is_anonymous: true } };

function client(over: { session?: object | null; anon?: { data?: object; error?: object | null } } = {}) {
  const signInAnonymously = jest.fn().mockResolvedValue(over.anon ?? { data: { session: SESSION }, error: null });
  const getSession = jest.fn().mockResolvedValue({ data: { session: over.session ?? null } });
  return { auth: { getSession, signInAnonymously } } as unknown as SupabaseClient & {
    auth: { signInAnonymously: jest.Mock; getSession: jest.Mock };
  };
}

describe('star text', () => {
  it('shows the count after a star', () => {
    expect(starText(128)).toBe('★ 128');
    expect(starText(0)).toBe('★ 0');
  });
  it('tells a screen reader how many stars there are', () => {
    expect(starLabel(1)).toBe('Star, 1 star');
    expect(starLabel(129)).toBe('Star, 129 stars');
  });
});

describe('visitorSession', () => {
  it('uses the session the person already has, without a robot check', async () => {
    const c = client({ session: { user: { id: 'me' } } });
    const token = jest.fn();
    await expect(visitorSession(c, token)).resolves.toEqual({ user: { id: 'me' } });
    expect(c.auth.signInAnonymously).not.toHaveBeenCalled();
    expect(token).not.toHaveBeenCalled();
  });
  it('signs a new visitor in anonymously with the robot check token', async () => {
    const c = client();
    await expect(visitorSession(c, async () => 'tok')).resolves.toBe(SESSION);
    expect(c.auth.signInAnonymously).toHaveBeenCalledWith({ options: { captchaToken: 'tok' } });
  });
  it('gives null when anonymous sign-in is switched off, so the caller asks for email', async () => {
    const c = client({ anon: { data: { session: null }, error: { code: 'anonymous_provider_disabled', message: 'off' } } });
    await expect(visitorSession(c, async () => undefined)).resolves.toBeNull();
  });
  it('says a failed robot check or too many tries in plain words', async () => {
    const captcha = client({ anon: { data: { session: null }, error: { code: 'captcha_failed', message: 'captcha protection: request disallowed' } } });
    await expect(visitorSession(captcha, async () => undefined)).rejects.toThrow('The robot check did not go through. Please try again.');
    const limited = client({ anon: { data: { session: null }, error: { code: 'over_request_rate_limit', message: 'Request rate limit reached' } } });
    await expect(visitorSession(limited, async () => undefined)).rejects.toThrow('Too many tries from this network. Please wait a few minutes.');
  });
  it('passes any other failure on', async () => {
    const c = client({ anon: { data: { session: null }, error: { code: 'unexpected_failure', message: 'boom' } } });
    await expect(visitorSession(c, async () => undefined)).rejects.toMatchObject({ code: 'unexpected_failure' });
  });
  it('two taps during one sign-in make one account', async () => {
    const c = client();
    const [a, b] = await Promise.all([visitorSession(c, async () => undefined), visitorSession(c, async () => undefined)]);
    expect(a).toBe(b);
    expect(c.auth.signInAnonymously).toHaveBeenCalledTimes(1);
    await visitorSession(c, async () => undefined);
    expect(c.auth.signInAnonymously).toHaveBeenCalledTimes(2);
  });
});

describe('toggleStar', () => {
  function table(error: object | null = null) {
    const match = jest.fn().mockResolvedValue({ error });
    const remove = jest.fn(() => ({ match }));
    const insert = jest.fn().mockResolvedValue({ error });
    const from = jest.fn(() => ({ delete: remove, insert }));
    return { c: { from } as unknown as SupabaseClient, from, match, insert };
  }
  it('adds a star', async () => {
    const t = table();
    await toggleStar('d1', 'u1', false, t.c);
    expect(t.from).toHaveBeenCalledWith('likes');
    expect(t.insert).toHaveBeenCalledWith({ display_id: 'd1', user_id: 'u1' });
  });
  it('takes a star back', async () => {
    const t = table();
    await toggleStar('d1', 'u1', true, t.c);
    expect(t.from).toHaveBeenCalledWith('likes');
    expect(t.match).toHaveBeenCalledWith({ display_id: 'd1', user_id: 'u1' });
    expect(t.insert).not.toHaveBeenCalled();
  });
  it('a star that is already there counts as done', async () => {
    const t = table({ code: '23505', message: 'duplicate key value violates unique constraint "likes_pkey"' });
    await expect(toggleStar('d1', 'u1', false, t.c)).resolves.toBeUndefined();
  });
  it('throws when the database refuses', async () => {
    const t = table({ message: 'new row violates row-level security policy' });
    await expect(toggleStar('d1', 'u1', false, t.c)).rejects.toMatchObject({ message: expect.stringContaining('row-level') });
  });
});
