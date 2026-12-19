import type { Session } from '@supabase/supabase-js';
import { act, renderHook } from '@testing-library/react-native';

import { authFlow, hasEmail, photoUrl, supabase, useSession } from './supabase';

function loadWith(env: { url?: string; key?: string }) {
  const saved = { ...process.env };
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_KEY;
  if (env.url) process.env.EXPO_PUBLIC_SUPABASE_URL = env.url;
  if (env.key) process.env.EXPO_PUBLIC_SUPABASE_KEY = env.key;
  try {
    let mod!: typeof import('./supabase');
    jest.isolateModules(() => {
      mod = jest.requireActual('./supabase');
    });
    return mod;
  } finally {
    process.env = saved;
  }
}

test('without keys the client is marked not configured and points at the local stack', () => {
  const mod = loadWith({});
  expect(mod.configured).toBe(false);
  expect(mod.photoUrl('u/d/a.jpg')).toBe('http://localhost:54321/storage/v1/object/public/photos/u/d/a.jpg');
});

test('with both keys the client is configured and uses the project URL', () => {
  const mod = loadWith({ url: 'https://abc.supabase.co', key: 'k' });
  expect(mod.configured).toBe(true);
  expect(mod.photoUrl('a.jpg')).toBe('https://abc.supabase.co/storage/v1/object/public/photos/a.jpg');
  expect(loadWith({ url: 'https://abc.supabase.co' }).configured).toBe(false);
});

test.each([
  ['web', true, 'implicit'],
  ['ios', false, 'pkce'],
])('on %s the client keeps and refreshes the session, reading a sign-in link only on the web', (os, detectSessionInUrl, flowType) => {
  const createClient = jest.fn();
  let storage: unknown;
  jest.isolateModules(() => {
    jest.doMock('@supabase/supabase-js', () => ({ createClient }));
    // The web preset turns `import { Platform } from 'react-native'` into this file.
    jest.replaceProperty(jest.requireActual('react-native-web/dist/exports/Platform').default, 'OS', os);
    storage = jest.requireActual('@react-native-async-storage/async-storage').default;
    jest.requireActual('./supabase');
  });
  expect(createClient).toHaveBeenCalledWith(expect.any(String), expect.any(String), {
    auth: { storage, autoRefreshToken: true, persistSession: true, detectSessionInUrl, flowType },
  });
});

test('the apps sign in with a one-time code only they can redeem; the web keeps its link', () => {
  expect(authFlow('ios')).toBe('pkce');
  expect(authFlow('android')).toBe('pkce');
  expect(authFlow('web')).toBe('implicit');
});

test.each([null, undefined, ''])('photoUrl gives nothing for %p', (path) => {
  expect(photoUrl(path)).toBeUndefined();
});

describe('useSession', () => {
  const session = { access_token: 't', user: { id: 'u1' } } as Session;
  let finishLoading: () => void;
  let emit: (s: Session | null) => void;
  const unsubscribe = jest.fn();

  beforeEach(() => {
    jest.spyOn(supabase.auth, 'getSession').mockReturnValue(
      new Promise((resolve) => {
        finishLoading = () => resolve({ data: { session }, error: null });
      }),
    );
    jest.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation((cb) => {
      emit = (s) => cb(s ? 'SIGNED_IN' : 'SIGNED_OUT', s);
      return { data: { subscription: { id: 'x', callback: cb, unsubscribe } } };
    });
  });

  afterEach(() => jest.restoreAllMocks());

  test('is undefined while loading, then follows sign-in and sign-out, and unsubscribes', async () => {
    const { result, unmount } = await renderHook(() => useSession());
    expect(result.current).toBeUndefined();

    await act(async () => finishLoading());
    expect(result.current).toBe(session);

    await act(async () => emit(null));
    expect(result.current).toBeNull();

    await unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

test('hasEmail is true only for a signed-in person who is not anonymous', () => {
  const as = (is_anonymous?: boolean) => ({ user: { id: 'u', is_anonymous } }) as unknown as Session;
  expect(hasEmail(as(false))).toBe(true);
  expect(hasEmail(as(undefined))).toBe(true);
  expect(hasEmail(as(true))).toBe(false);
  expect(hasEmail(null)).toBe(false);
  expect(hasEmail(undefined)).toBe(false);
});
