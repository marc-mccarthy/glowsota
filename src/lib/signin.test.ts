import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { linkSession, sendSignInLink } from './signin';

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
  await sendSignInLink('a@b.co', undefined, GUEST, m.c, async () => undefined);
  expect(m.from).toHaveBeenCalledWith('likes');
  expect(m.eq).toHaveBeenCalledWith('user_id', 'guest');
  expect(m.auth.signInWithOtp).toHaveBeenCalled();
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
  await sendSignInLink('a@b.co', undefined, MEMBER, m.c, async () => undefined);
  expect(m.auth.updateUser).not.toHaveBeenCalled();
  expect(m.auth.signInWithOtp).toHaveBeenCalled();
});

describe('linkSession', () => {
  it('reads the tokens a sign-in link carries after #', () => {
    expect(linkSession('litandfound-dev:///d/1#access_token=a&expires_in=3600&refresh_token=r&type=magiclink')).toEqual({ access_token: 'a', refresh_token: 'r' });
  });

  it('reads the error of an expired link', () => {
    expect(linkSession('litandfound:///#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toEqual({
      error: 'Email link is invalid or has expired',
    });
  });

  it('ignores ordinary links', () => {
    expect(linkSession('litandfound:///d/porch-lights')).toBeNull();
    expect(linkSession('litandfound:///d/1#photos')).toBeNull();
  });
});
