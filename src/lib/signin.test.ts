import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { act, renderHook } from '@testing-library/react-native';
import * as Linking from 'expo-linking';
import { Alert, Platform } from 'react-native';

import { linkCode, sendSignInLink, signInFromLink, signInRedirect, useSignInLinks } from './signin';

jest.mock('expo-linking', () => ({ ...jest.requireActual('expo-linking'), createURL: jest.fn(), useLinkingURL: jest.fn() }));

const GUEST = { user: { id: 'guest', is_anonymous: true } } as unknown as Session;
const MEMBER = { user: { id: 'me', is_anonymous: false } } as unknown as Session;

function client(updateError: object | null = null) {
  const eq = jest.fn().mockResolvedValue({ error: null });
  const del = jest.fn(() => ({ eq }));
  const c = {
    auth: {
      updateUser: jest.fn().mockResolvedValue({ data: {}, error: updateError }),
      signInWithOtp: jest.fn().mockResolvedValue({ data: {}, error: null }),
    },
    from: jest.fn(() => ({ delete: del })),
  };
  return { c: c as unknown as SupabaseClient, auth: c.auth, from: c.from, eq };
}

it('a signed-out person gets a sign-in link with the robot check token', async () => {
  const m = client();
  await sendSignInLink('a@b.co', 'https://x/d/1', null, m.c, async () => 'tok');
  expect(m.auth.signInWithOtp).toHaveBeenCalledWith({ email: 'a@b.co', options: { emailRedirectTo: 'https://x/d/1', captchaToken: 'tok' } });
  expect(m.auth.updateUser).not.toHaveBeenCalled();
  expect(m.from).not.toHaveBeenCalled();
});

it('a guest keeps their account and stars: the email is added to it', async () => {
  const m = client();
  await sendSignInLink('a@b.co', 'https://x/d/1', GUEST, m.c, async () => 'tok');
  expect(m.auth.updateUser).toHaveBeenCalledWith({ email: 'a@b.co' }, { emailRedirectTo: 'https://x/d/1' });
  expect(m.auth.signInWithOtp).not.toHaveBeenCalled();
  expect(m.from).not.toHaveBeenCalled();
});

it('a guest whose email already has an account drops the guest stars, then signs in to it', async () => {
  const m = client({ code: 'email_exists', message: 'A user with this email address has already been registered' });
  await sendSignInLink('a@b.co', undefined, GUEST, m.c, async () => 'tok');
  expect(m.from).toHaveBeenCalledWith('likes');
  expect(m.eq).toHaveBeenCalledWith('user_id', 'guest');
  expect(m.auth.signInWithOtp).toHaveBeenCalledWith({ email: 'a@b.co', options: { emailRedirectTo: undefined, captchaToken: 'tok' } });
});

it('says so when the guest stars could not be dropped', async () => {
  const m = client({ code: 'email_exists', message: 'exists' });
  m.eq.mockResolvedValue({ error: { code: '42501', message: 'denied' } });
  await expect(sendSignInLink('a@b.co', undefined, GUEST, m.c, async () => 'tok')).rejects.toEqual({ code: '42501', message: 'denied' });
});

it('a guest keeps their stars when the link could not be sent', async () => {
  const m = client({ code: 'email_exists', message: 'exists' });
  m.auth.signInWithOtp.mockResolvedValue({ data: {}, error: { code: 'captcha_failed', message: 'no' } });
  await expect(sendSignInLink('a@b.co', undefined, GUEST, m.c, async () => undefined)).rejects.toMatchObject({ code: 'captcha_failed' });
  expect(m.from).not.toHaveBeenCalled();
});

it('other failures are passed on and send nothing', async () => {
  const m = client({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' });
  await expect(sendSignInLink('a@b.co', undefined, GUEST, m.c, async () => undefined)).rejects.toMatchObject({ code: 'over_email_send_rate_limit' });
  expect(m.auth.signInWithOtp).not.toHaveBeenCalled();
});

it('an email account just gets a new link', async () => {
  const m = client();
  await sendSignInLink('a@b.co', 'https://x/me', MEMBER, m.c, async () => 'tok');
  expect(m.auth.updateUser).not.toHaveBeenCalled();
  expect(m.auth.signInWithOtp).toHaveBeenCalledWith({ email: 'a@b.co', options: { emailRedirectTo: 'https://x/me', captchaToken: 'tok' } });
});

describe('linkCode', () => {
  it('reads the one-time code a sign-in link carries after ?', () => {
    expect(linkCode('litandfound-dev:///d/1?code=abc-123')).toEqual({ code: 'abc-123' });
    expect(linkCode('litandfound:///?next=1&code=abc#photos')).toEqual({ code: 'abc' });
    expect(linkCode('?code=abc')).toEqual({ code: 'abc' });
  });

  it('reads the short error of a link that has no description, after ? or after #', () => {
    expect(linkCode('litandfound:///?error=access_denied')).toEqual({ error: 'access_denied' });
    expect(linkCode('litandfound:///#error=access_denied')).toEqual({ error: 'access_denied' });
    expect(linkCode('#error=access_denied')).toEqual({ error: 'access_denied' });
  });

  it('reads the error of an expired link, after ? or after #', () => {
    const error = { error: 'Email link is invalid or has expired' };
    expect(linkCode('litandfound:///?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toEqual(error);
    expect(linkCode('litandfound:///#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toEqual(error);
  });

  it('ignores ordinary links and session tokens', () => {
    expect(linkCode('litandfound:///d/porch-lights')).toBeNull();
    expect(linkCode('litandfound:///d/1#photos')).toBeNull();
    expect(linkCode('litandfound:///#access_token=a&refresh_token=r&type=magiclink')).toBeNull();
    expect(linkCode('litandfound:///#code=abc')).toBeNull();
    expect(linkCode('#photos?code=abc')).toBeNull();
    expect(linkCode('code=abc')).toBeNull();
    expect(linkCode('error=access_denied')).toBeNull();
  });
});

describe('signInFromLink', () => {
  function auth(exchangeError: { message: string } | null = null) {
    const a = {
      setSession: jest.fn().mockResolvedValue({ error: null }),
      exchangeCodeForSession: jest.fn().mockResolvedValue({ data: {}, error: exchangeError }),
    };
    return { a, c: { auth: a } as unknown as SupabaseClient };
  }

  it('a planted link with session tokens signs no one in', async () => {
    const { a, c } = auth();
    expect(await signInFromLink('litandfound://#access_token=theirs&refresh_token=theirs', c)).toBeNull();
    expect(await signInFromLink('litandfound:///d/1?access_token=theirs&refresh_token=theirs', c)).toBeNull();
    expect(a.setSession).not.toHaveBeenCalled();
    expect(a.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('a link with a code is exchanged for the session', async () => {
    const { a, c } = auth();
    expect(await signInFromLink('litandfound:///d/1?code=abc-123', c)).toBeNull();
    expect(a.exchangeCodeForSession).toHaveBeenCalledWith('abc-123');
    expect(a.setSession).not.toHaveBeenCalled();
  });

  it('the same link is not exchanged twice', async () => {
    const { a, c } = auth();
    await signInFromLink('litandfound:///?code=once', c);
    expect(await signInFromLink('litandfound:///?code=once', c)).toBeNull();
    expect(a.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });

  it('a code this phone did not ask for gives a message and no session', async () => {
    const { a, c } = auth({ message: 'code verifier missing' });
    expect(await signInFromLink('litandfound:///?code=planted', c)).toMatch(/phone that asked for it/);
    expect(a.setSession).not.toHaveBeenCalled();
  });

  it('an expired link gives its reason', async () => {
    const { a, c } = auth();
    expect(await signInFromLink('litandfound:///?error=access_denied&error_description=Email+link+is+invalid+or+has+expired', c)).toMatch(/Email link is invalid or has expired/);
    expect(a.exchangeCodeForSession).not.toHaveBeenCalled();
  });
});

describe('signInRedirect', () => {
  afterEach(() => jest.restoreAllMocks());

  it('returns to the same page of this site on the web', () => {
    expect(signInRedirect('/d/maple-street-lights')).toBe(`${window.location.origin}/d/maple-street-lights`);
  });

  it("returns to the app's own link in the apps", () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    jest.mocked(Linking.createURL).mockReturnValue('litandfound:///d/maple-street-lights');
    expect(signInRedirect('/d/maple-street-lights')).toBe('litandfound:///d/maple-street-lights');
    expect(Linking.createURL).toHaveBeenCalledWith('/d/maple-street-lights');
  });
});

describe('useSignInLinks', () => {
  afterEach(() => jest.restoreAllMocks());

  function linkClient(error: object | null) {
    const exchange = jest.fn().mockResolvedValue({ data: {}, error });
    return { exchange, c: { auth: { exchangeCodeForSession: exchange } } as unknown as SupabaseClient };
  }

  it('signs in from a link that opened the app', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    jest.mocked(Linking.useLinkingURL).mockReturnValue('litandfound:///d/1?code=hook-ok');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { exchange, c } = linkClient(null);
    await renderHook(() => useSignInLinks(c));
    await act(async () => {});
    expect(exchange).toHaveBeenCalledWith('hook-ok');
    expect(alert).not.toHaveBeenCalled();
  });

  it('says why a link could not sign the person in', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.mocked(Linking.useLinkingURL).mockReturnValue('litandfound:///?code=hook-other-phone');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { c } = linkClient({ message: 'code verifier missing' });
    await renderHook(() => useSignInLinks(c));
    await act(async () => {});
    expect(alert).toHaveBeenCalledWith('Could not sign in', 'Open the link on the phone that asked for it, or ask for a new sign-in link.');
  });

  it('signs in again from a newer link while the app stays open', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    jest.mocked(Linking.useLinkingURL).mockReturnValue('litandfound:///?code=hook-first');
    const { exchange, c } = linkClient(null);
    const { rerender } = await renderHook(() => useSignInLinks(c));
    await act(async () => {});
    jest.mocked(Linking.useLinkingURL).mockReturnValue('litandfound:///?code=hook-second');
    await rerender({});
    await act(async () => {});
    expect(exchange.mock.calls).toEqual([['hook-first'], ['hook-second']]);
  });

  it('leaves the website\'s links to the Supabase client', async () => {
    jest.mocked(Linking.useLinkingURL).mockReturnValue('https://x/?code=hook-web');
    const { exchange, c } = linkClient(null);
    await renderHook(() => useSignInLinks(c));
    await act(async () => {});
    expect(exchange).not.toHaveBeenCalled();
  });
});
