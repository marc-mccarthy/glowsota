import { Platform } from 'react-native';

import { captchaToken } from './turnstile';

type Opts = { sitekey: string; callback: (t: string) => void; 'error-callback': () => void; 'timeout-callback': () => void };

function fakeTurnstile(answer: (o: Opts) => void) {
  const remove = jest.fn();
  const render = jest.fn((_el: HTMLElement, o: Opts) => {
    setTimeout(() => answer(o), 0);
    return 'w1';
  });
  window.turnstile = { render: render as never, remove };
  return { render, remove };
}

afterEach(() => {
  jest.restoreAllMocks();
  delete window.turnstile;
  document.body.innerHTML = '';
});

it('asks nothing when no site key is set', async () => {
  const t = fakeTurnstile((o) => o.callback('never'));
  await expect(captchaToken('')).resolves.toBeUndefined();
  await expect(captchaToken(undefined)).resolves.toBeUndefined();
  expect(t.render).not.toHaveBeenCalled();
});

it('asks nothing in the apps, which have no web page to show it on', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const t = fakeTurnstile((o) => o.callback('never'));
  await expect(captchaToken('site-key')).resolves.toBeUndefined();
  expect(t.render).not.toHaveBeenCalled();
});

it('shows its box on the page as a labelled dialog at the bottom', async () => {
  let shown: { connected: boolean; style: string | null; role: string | null; label: string | null } | undefined;
  const t = fakeTurnstile((o) => o.callback('tok-1'));
  t.render.mockImplementationOnce((el, o) => {
    shown = { connected: el.isConnected, style: el.getAttribute('style'), role: el.getAttribute('role'), label: el.getAttribute('aria-label') };
    setTimeout(() => o.callback('tok-1'), 0);
    return 'w1';
  });
  await captchaToken('site-key');
  expect(shown).toEqual({
    connected: true,
    style: 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:1000',
    role: 'dialog',
    label: 'Robot check',
  });
});

it('stops its give-up timer once answered', async () => {
  jest.useFakeTimers();
  try {
    fakeTurnstile((o) => o.callback('tok-1'));
    const pending = captchaToken('site-key');
    await jest.advanceTimersByTimeAsync(0);
    await expect(pending).resolves.toBe('tok-1');
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

it('removes nothing from Cloudflare when the check could not be shown', async () => {
  const t = fakeTurnstile(() => {});
  t.render.mockImplementationOnce(() => {
    throw new Error('bad site key');
  });
  await expect(captchaToken('site-key')).rejects.toThrow('bad site key');
  expect(t.remove).not.toHaveBeenCalled();
  expect(document.body.children).toHaveLength(0);
});

it('returns the token with the site key and cleans up its box', async () => {
  const t = fakeTurnstile((o) => o.callback('tok-1'));
  await expect(captchaToken('site-key')).resolves.toBe('tok-1');
  expect(t.render.mock.calls[0][1]).toMatchObject({ sitekey: 'site-key', appearance: 'interaction-only', theme: 'dark' });
  expect(t.remove).toHaveBeenCalledWith('w1');
  expect(document.body.children).toHaveLength(0);
});

it('says the check failed in plain words', async () => {
  const t = fakeTurnstile((o) => o['error-callback']());
  await expect(captchaToken('site-key')).rejects.toThrow('The robot check failed. Please try again.');
  expect(t.remove).toHaveBeenCalledWith('w1');
});

it('loads the Cloudflare script once when it is not on the page yet', async () => {
  const pending = captchaToken('site-key');
  const script = document.head.querySelector('script[src^="https://challenges.cloudflare.com/turnstile/"]') as HTMLScriptElement;
  expect(script.async).toBe(true);
  fakeTurnstile((o) => o.callback('tok-2'));
  script.onload?.(new Event('load'));
  await expect(pending).resolves.toBe('tok-2');
});

it('gives up when nobody answers the check, so the button does not stay busy', async () => {
  jest.useFakeTimers();
  try {
    const t = fakeTurnstile(() => {});
    const pending = captchaToken('site-key');
    const failed = expect(pending).rejects.toThrow('The robot check timed out. Please try again.');
    await jest.advanceTimersByTimeAsync(60_000);
    await failed;
    expect(t.remove).toHaveBeenCalledWith('w1');
  } finally {
    jest.useRealTimers();
  }
});

it('tries loading the script again after it failed', async () => {
  document.head.innerHTML = '';
  let fresh!: typeof captchaToken;
  jest.isolateModules(() => {
    fresh = jest.requireActual('./turnstile').captchaToken;
  });
  const first = fresh('site-key');
  const script = document.head.querySelector('script[src^="https://challenges.cloudflare.com/turnstile/"]') as HTMLScriptElement;
  script.onerror?.(new Event('error'));
  await expect(first).rejects.toThrow('Could not load the robot check');
  expect(document.head.querySelector('script[src^="https://challenges.cloudflare.com/turnstile/"]')).toBeNull();
  const second = fresh('site-key');
  const again = document.head.querySelector('script[src^="https://challenges.cloudflare.com/turnstile/"]') as HTMLScriptElement;
  expect(again).not.toBeNull();
  fakeTurnstile((o) => o.callback('tok-3'));
  again.onload?.(new Event('load'));
  await expect(second).resolves.toBe('tok-3');
});
