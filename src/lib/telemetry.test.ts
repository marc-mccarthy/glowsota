import { Platform } from 'react-native';

import { frames, installErrorHandlers, pathOf, posthog, sentry, telemetry } from '@/lib/telemetry';

type Sent = { url: string; body: string; headers?: Record<string, string> };

function recorder(ok = true) {
  const sent: Sent[] = [];
  const fetcher = async (url: string, init: { method: string; body: string; headers?: Record<string, string> }) => {
    sent.push({ url, body: init.body, headers: init.headers });
    return { ok, status: ok ? 200 : 500 };
  };
  return { sent, fetcher };
}

describe('pathOf', () => {
  it('keeps only the first part of the path, so no display, profile, tour or map position leaves the phone', () => {
    expect(pathOf('https://lit.test/d/maple-lane-lights-3f2a?at=-93.1,44.9,15')).toBe('/d');
    expect(pathOf('/u/sam?x=1')).toBe('/u');
    expect(pathOf('/mn/minneapolis')).toBe('/mn');
    expect(pathOf('/?at=-93.12,44.98,14&f=lit')).toBe('/');
    expect(pathOf('/drive#stop-3')).toBe('/drive');
  });
});

describe('posthog', () => {
  it('sends the event name and the allowed fields only, with no person profile and no IP lookup', async () => {
    const { sent, fetcher } = recorder();
    const a = posthog('https://ph.test', 'phc_key', 'web', fetcher, () => 'install-1');
    await a.capture('checked_in', { state: 'lit' });
    expect(sent[0].url).toBe('https://ph.test/i/v0/e/');
    const body = JSON.parse(sent[0].body);
    expect(body).toEqual({
      api_key: 'phc_key',
      event: 'checked_in',
      distinct_id: 'install-1',
      properties: { state: 'lit', platform: 'web', $process_person_profile: false, $geoip_disable: true },
    });
  });

  it('uses one random id for the whole visit, never a user id', async () => {
    const { sent, fetcher } = recorder();
    const a = posthog('https://ph.test', 'k', 'ios', fetcher);
    await a.capture('map_opened');
    await a.capture('display_opened');
    const [one, two] = sent.map((s) => JSON.parse(s.body).distinct_id);
    expect(one).toMatch(/^[0-9a-f]{32}$/);
    expect(two).toBe(one);
  });

  it('throws when PostHog refuses the event', async () => {
    const { fetcher } = recorder(false);
    await expect(posthog('https://ph.test', 'k', 'web', fetcher).capture('map_opened')).rejects.toThrow('PostHog failed (500)');
  });
});

describe('sentry', () => {
  const dsn = 'https://abc123@o1.ingest.sentry.test/42';

  it('posts an envelope to the project from the DSN, with the error, its stack and only the first part of the page path', async () => {
    const { sent, fetcher } = recorder();
    const e = new TypeError('pins is undefined');
    await sentry(dsn, 'android', 'dev', fetcher).report(e, 'https://lit.test/d/my-house?at=-93,44,15');
    expect(sent[0].url).toBe('https://o1.ingest.sentry.test/api/42/envelope/?sentry_key=abc123&sentry_version=7');
    const [head, item, event] = sent[0].body.split('\n').map((l) => JSON.parse(l));
    expect(head.dsn).toBe(dsn);
    expect(item).toEqual({ type: 'event' });
    expect(event.event_id).toBe(head.event_id);
    expect(event.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(event.environment).toBe('dev');
    expect(event.exception.values[0]).toMatchObject({ type: 'TypeError', value: 'pins is undefined' });
    expect(event.extra.stack).toContain('pins is undefined');
    expect(event.tags).toEqual({ platform: 'android', path: '/d' });
    expect(event.sdk.settings).toEqual({ infer_ip: 'never' });
    expect(event.user).toBeUndefined();
    expect(sent[0].body).not.toContain('my-house');
    expect(sent[0].body).not.toContain('-93');
  });

  it('sends the stack as frames, oldest call first, so reports group by line', async () => {
    const { sent, fetcher } = recorder();
    const e = new TypeError('pins is undefined');
    e.stack = 'TypeError: pins is undefined\n    at drawPins (https://lit.test/_expo/static/js/web/entry-ab12.js:3:1405)\n    at https://lit.test/_expo/static/js/web/entry-ab12.js:9:77';
    await sentry(dsn, 'web', 'prod', fetcher).report(e);
    const event = JSON.parse(sent[0].body.split('\n')[2]);
    expect(event.exception.values[0].stacktrace.frames).toEqual([
      { filename: 'https://lit.test/_expo/static/js/web/entry-ab12.js', function: '?', lineno: 9, colno: 77, in_app: true },
      { filename: 'https://lit.test/_expo/static/js/web/entry-ab12.js', function: 'drawPins', lineno: 3, colno: 1405, in_app: true },
    ]);
  });

  it('reports a thrown value that is not an Error', async () => {
    const { sent, fetcher } = recorder();
    await sentry(dsn, 'web', 'prod', fetcher).report('quota exceeded');
    const event = JSON.parse(sent[0].body.split('\n')[2]);
    expect(event.exception.values[0]).toMatchObject({ type: 'Error', value: 'quota exceeded' });
    expect(event.tags.path).toBeUndefined();
  });

  it('refuses a DSN it cannot read', () => {
    expect(() => sentry('not a dsn', 'web', 'prod')).toThrow('Sentry DSN is not valid');
  });
});

describe('telemetry', () => {
  it('is off, sending nothing, when no keys are set', async () => {
    const { sent, fetcher } = recorder();
    const t = telemetry({}, 'web', fetcher);
    expect(t.on).toEqual({ analytics: false, errors: false });
    await t.analytics.capture('map_opened');
    await t.errors.report(new Error('x'));
    expect(sent).toHaveLength(0);
  });

  it('keeps error reports off, with a logged message, when the DSN is mistyped, so the app still opens', async () => {
    const { sent, fetcher } = recorder();
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const t = telemetry({ sentryDsn: 'https://no-project.test' }, 'web', fetcher);
    expect(t.on.errors).toBe(false);
    expect(log).toHaveBeenCalledWith('Error reports are off', expect.any(Error));
    await t.errors.report(new Error('x'));
    expect(sent).toHaveLength(0);
    log.mockRestore();
  });

  it('turns each service on by its own key', async () => {
    const { sent, fetcher } = recorder();
    const t = telemetry({ posthogKey: 'k', posthogHost: 'https://ph.test', sentryDsn: 'https://a@s.test/1', environment: 'dev' }, 'web', fetcher);
    expect(t.on).toEqual({ analytics: true, errors: true });
    await t.analytics.capture('tour_started');
    await t.errors.report(new Error('x'));
    expect(sent.map((s) => new URL(s.url).host)).toEqual(['ph.test', 's.test']);
  });
});

describe('frames', () => {
  it('reads the Chrome, Firefox, Safari and Hermes stack shapes, dropping query strings and lines it cannot read', () => {
    const stack = [
      'Error: boom',
      '    at a (https://lit.test/app.js?v=3#x:1:2)',
      'b@https://lit.test/app.js:3:4',
      '@https://lit.test/app.js:5:6',
      '    at c (address at index.android.bundle:7:8)',
      '    at d (native)',
    ].join('\n');
    expect(frames(stack)).toEqual([
      { filename: 'index.android.bundle', function: 'c', lineno: 7, colno: 8, in_app: true },
      { filename: 'https://lit.test/app.js', function: '?', lineno: 5, colno: 6, in_app: true },
      { filename: 'https://lit.test/app.js', function: 'b', lineno: 3, colno: 4, in_app: true },
      { filename: 'https://lit.test/app.js', function: 'a', lineno: 1, colno: 2, in_app: true },
    ]);
    expect(frames(undefined)).toEqual([]);
  });
});

describe('installErrorHandlers', () => {
  afterEach(() => jest.restoreAllMocks());

  it('listens for uncaught errors and rejected promises on the web', () => {
    const listen = jest.spyOn(window, 'addEventListener');
    installErrorHandlers();
    expect(listen).toHaveBeenCalledWith('error', expect.any(Function));
    expect(listen).toHaveBeenCalledWith('unhandledrejection', expect.any(Function));
  });

  it('wraps the phone\'s global handler, which still runs after the report', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const next = jest.fn();
    let installed: (e: unknown, fatal?: boolean) => void = () => {};
    const utils = { getGlobalHandler: () => next, setGlobalHandler: (h: typeof installed) => (installed = h) };
    Object.defineProperty(globalThis, 'ErrorUtils', { value: utils, configurable: true });
    try {
      installErrorHandlers();
      const crash = new Error('boom');
      installed(crash, true);
      expect(next).toHaveBeenCalledWith(crash, true);
    } finally {
      delete (globalThis as { ErrorUtils?: unknown }).ErrorUtils;
    }
  });
});
