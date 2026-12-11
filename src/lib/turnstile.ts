import { Platform } from 'react-native';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** A check nobody answers gives up, so the button that asked never stays busy. */
const GIVE_UP_MS = 60_000;

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | null = null;

function load(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    const fail = () => {
      loading = null;
      script.remove();
      reject(new Error('Could not load the robot check. Check your connection and try again.'));
    };
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * A one-time Cloudflare Turnstile token for Supabase Auth, or undefined when no site key is set.
 * The check runs out of sight and shows a box only when Cloudflare needs the person to tap it.
 */
export async function captchaToken(siteKey = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY): Promise<string | undefined> {
  if (!siteKey || Platform.OS !== 'web') return undefined;
  const turnstile = await load();
  const box = document.createElement('div');
  box.setAttribute('style', 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:1000');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Robot check');
  document.body.appendChild(box);
  let id: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const expired = () => reject(new Error('The robot check timed out. Please try again.'));
      timer = setTimeout(expired, GIVE_UP_MS);
      id = turnstile.render(box, {
        sitekey: siteKey,
        appearance: 'interaction-only',
        theme: 'dark',
        callback: resolve,
        'error-callback': () => reject(new Error('The robot check failed. Please try again.')),
        'expired-callback': expired,
        'timeout-callback': expired,
      });
    });
  } finally {
    clearTimeout(timer);
    if (id) turnstile.remove(id);
    box.remove();
  }
}
