import { Platform } from 'react-native';

/** The only things counted: the design's map opens, pin taps, posts, check-ins and tours started. */
export type EventName = 'map_opened' | 'display_opened' | 'display_posted' | 'checked_in' | 'tour_started';
type Props = { state?: 'lit' | 'dark' };

export type Analytics = { capture: (event: EventName, props?: Props) => Promise<void> };
export type Errors = { report: (error: unknown, page?: string) => Promise<void> };

type Fetcher = (url: string, init: { method: string; body: string; headers?: Record<string, string> }) => Promise<Pick<Response, 'ok' | 'status'>>;
const send: Fetcher = (url, init) => fetch(url, init);

/** Not for security: an id that only groups one visit's events. */
const randomId = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

/** The first part of a page path: a display, profile, tour or map position never leaves the phone. */
export function pathOf(page: string): string {
  const path = new URL(page, 'https://x.invalid').pathname;
  return `/${path.split('/')[1] ?? ''}`;
}

/** PostHog's capture API: a random id per visit, no person profile, no IP place lookup. */
export function posthog(host: string, key: string, platform: string, fetcher: Fetcher = send, newId = randomId): Analytics {
  const id = newId();
  return {
    async capture(event, props) {
      const body = { api_key: key, event, distinct_id: id, properties: { ...props, platform, $process_person_profile: false, $geoip_disable: true } };
      const res = await fetcher(new URL('/i/v0/e/', host).toString(), { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error(`PostHog failed (${res.status})`);
    },
  };
}

type Frame = { filename: string; function: string; lineno: number; colno: number; in_app: true };

const V8_LINE = /^\s*at (?:(.+?) \()?(?:address at )?(.+?):(\d+):(\d+)\)?$/;
const GECKO_LINE = /^(.*?)@(.+?):(\d+):(\d+)$/;

/** Sentry's frames from a stack's text, oldest call first; query strings are dropped and unread lines skipped. */
export function frames(stack: string | undefined): Frame[] {
  const out: Frame[] = [];
  for (const line of (stack ?? '').split('\n')) {
    const m = V8_LINE.exec(line) ?? GECKO_LINE.exec(line);
    if (!m) continue;
    const [, fn, file, lineno, colno] = m;
    out.push({ filename: file.replace(/[?#].*$/, ''), function: fn || '?', lineno: Number(lineno), colno: Number(colno), in_app: true });
  }
  return out.reverse();
}

/** Sentry's envelope API from a DSN, with no user and only the first part of the page path. */
export function sentry(dsn: string, platform: string, environment: string, fetcher: Fetcher = send): Errors {
  const m = /^(https?):\/\/([^@/]+)@([^/]+)\/(\d+)$/.exec(dsn);
  if (!m) throw new Error('Sentry DSN is not valid');
  const [, scheme, key, host, project] = m;
  const url = `${scheme}://${host}/api/${project}/envelope/?sentry_key=${key}&sentry_version=7`;
  return {
    async report(error, page) {
      const e = error instanceof Error ? error : new Error(String(error));
      const event_id = randomId();
      const event = {
        event_id,
        timestamp: Date.now() / 1000,
        platform: 'javascript',
        level: 'error',
        environment,
        sdk: { name: 'lit-and-found', version: '1', settings: { infer_ip: 'never' } },
        exception: { values: [{ type: e.name, value: e.message, stacktrace: { frames: frames(e.stack) } }] },
        extra: { stack: e.stack },
        tags: { platform, ...(page ? { path: pathOf(page) } : {}) },
      };
      const body = [JSON.stringify({ event_id, dsn, sent_at: new Date().toISOString() }), JSON.stringify({ type: 'event' }), JSON.stringify(event)].join('\n');
      const res = await fetcher(url, { method: 'POST', body });
      if (!res.ok) throw new Error(`Sentry failed (${res.status})`);
    },
  };
}

/** A mistyped DSN turns error reports off with a logged message, so it never blanks the app. */
function sentryOrOff(dsn: string, platform: string, environment: string, fetcher: Fetcher): Errors | null {
  try {
    return sentry(dsn, platform, environment, fetcher);
  } catch (e) {
    console.error('Error reports are off', e);
    return null;
  }
}

type Keys = { posthogKey?: string; posthogHost?: string; sentryDsn?: string; environment?: string };

/** Each service is on only when its key is set; off, it sends nothing. */
export function telemetry(keys: Keys, platform: string, fetcher: Fetcher = send) {
  const analytics: Analytics = keys.posthogKey
    ? posthog(keys.posthogHost || 'https://us.i.posthog.com', keys.posthogKey, platform, fetcher)
    : { capture: async () => {} };
  const errors = keys.sentryDsn ? sentryOrOff(keys.sentryDsn, platform, keys.environment || 'production', fetcher) : null;
  return { analytics, errors: errors ?? { report: async () => {} }, on: { analytics: !!keys.posthogKey, errors: !!errors } };
}

const live = telemetry(
  {
    posthogKey: process.env.EXPO_PUBLIC_POSTHOG_KEY,
    posthogHost: process.env.EXPO_PUBLIC_POSTHOG_HOST,
    sentryDsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    environment: process.env.EXPO_PUBLIC_ENVIRONMENT,
  },
  Platform.OS,
);

/** Counts an event; a failed send is logged and never gets in the family's way. */
export function track(event: EventName, props?: Props) {
  live.analytics.capture(event, props).catch((e) => console.error('Could not send the analytics event', e));
}

/** Reports an error with the page it happened on. */
export function reportError(error: unknown) {
  const page = Platform.OS === 'web' && typeof location !== 'undefined' ? location.href : undefined;
  live.errors.report(error, page).catch((e) => console.error('Could not send the error report', e));
}

/** Reports errors nothing else caught: uncaught throws and rejected promises on the web, the global handler on phones. */
export function installErrorHandlers() {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return;
    window.addEventListener('error', (e) => reportError(e.error ?? e.message));
    window.addEventListener('unhandledrejection', (e) => reportError(e.reason));
    return;
  }
  const utils = (globalThis as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } }).ErrorUtils;
  if (!utils) return;
  const next = utils.getGlobalHandler();
  utils.setGlobalHandler((e, fatal) => {
    reportError(e);
    next(e, fatal);
  });
}
