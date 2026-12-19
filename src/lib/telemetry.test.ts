import { Platform } from 'react-native';

import { frames, installErrorHandlers, pathOf, posthog, sentry, telemetry } from '@/lib/telemetry';

type Sent = { url: string; method: string; body: string; headers?: Record<string, string> };

function recorder(ok = true) {
  const sent: Sent[] = [];
  const fetcher = async (url: string, init: { method: string; body: string; headers?: Record<string, string> }) => {
    sent.push({ url, method: init.method, body: init.body, headers: init.headers });
    return { ok, status: ok ? 200 : 500 };
  };
  return { sent, fetcher };
}

afterEach(() => jest.restoreAllMocks());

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
    expect(sent[0]).toMatchObject({ url: 'https://ph.test/i/v0/e/', method: 'POST', headers: { 'Content-Type': 'application/json' } });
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

  it('makes the id from 32 random hex digits', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.99);
    const { sent, fetcher } = recorder();
    await posthog('https://ph.test', 'k', 'ios', fetcher).capture('map_opened');
    expect(JSON.parse(sent[0].body).distinct_id).toBe('f'.repeat(32));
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
    jest.spyOn(Date, 'now').mockReturnValue(1_765_000_000_500);
    await sentry(dsn, 'android', 'dev', fetcher).report(e, 'https://lit.test/d/my-house?at=-93,44,15');
    expect(sent[0]).toMatchObject({ url: 'https://o1.ingest.sentry.test/api/42/envelope/?sentry_key=abc123&sentry_version=7', method: 'POST' });
    const [head, item, event] = sent[0].body.split('\n').map((l) => JSON.parse(l));
    expect(head.dsn).toBe(dsn);
    expect(item).toEqual({ type: 'event' });
    expect(event.event_id).toBe(head.event_id);
    expect(event.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(event.environment).toBe('dev');
    expect(event.exception.values[0]).toMatchObject({ type: 'TypeError', value: 'pins is undefined' });
    expect(event.extra.stack).toContain('pins is undefined');
    expect(event.tags).toEqual({ platform: 'android', path: '/d' });
    expect(event).toMatchObject({ timestamp: 1_765_000_000.5, platform: 'javascript', level: 'error', sdk: { name: 'lit-and-found', version: '1', settings: { infer_ip: 'never' } } });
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

  it('throws when Sentry refuses the report', async () => {
    const { fetcher } = recorder(false);
    await expect(sentry(dsn, 'web', 'prod', fetcher).report(new Error('x'))).rejects.toThrow('Sentry failed (500)');
  });

  it('reads a DSN on plain http, as a self-hosted Sentry may use', async () => {
    const { sent, fetcher } = recorder();
    await sentry('http://k1@localhost:9000/3', 'web', 'dev', fetcher).report(new Error('x'));
    expect(sent[0].url).toBe('http://localhost:9000/api/3/envelope/?sentry_key=k1&sentry_version=7');
  });

  it('refuses a DSN it cannot read', () => {
    for (const bad of ['not a dsn', 'see https://a@s.test/1', 'https://a@s.test/1/2']) {
      expect(() => sentry(bad, 'web', 'prod')).toThrow('Sentry DSN is not valid');
    }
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
    expect(JSON.parse(sent[1].body.split('\n')[2]).environment).toBe('dev');
  });

  it('sends to PostHog US and calls the environment production unless told otherwise', async () => {
    const { sent, fetcher } = recorder();
    const t = telemetry({ posthogKey: 'k', sentryDsn: 'https://a@s.test/1' }, 'web', fetcher);
    await t.analytics.capture('map_opened');
    await t.errors.report(new Error('x'));
    expect(sent[0].url).toBe('https://us.i.posthog.com/i/v0/e/');
    expect(JSON.parse(sent[1].body.split('\n')[2]).environment).toBe('production');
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

  it('reads line and column numbers of any length', () => {
    const stack = ['    at e (https://lit.test/app.js:12:345)', 'f@https://lit.test/app.js:67:89'].join('\n');
    expect(frames(stack)).toEqual([
      { filename: 'https://lit.test/app.js', function: 'f', lineno: 67, colno: 89, in_app: true },
      { filename: 'https://lit.test/app.js', function: 'e', lineno: 12, colno: 345, in_app: true },
    ]);
  });

  it('skips lines that only contain something like a stack line', () => {
    const stack = [
      'Error: failed at https://lit.test/app.js:1:2',
      '    at a (https://lit.test/app.js:1:2) and more',
      'b@https://lit.test/app.js:3:4 and more',
      'stray\rc@https://lit.test/app.js:5:6',
    ].join('\n');
    expect(frames(stack)).toEqual([]);
  });
});

describe('installErrorHandlers', () => {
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

describe('the app\'s own reporters', () => {
  const env = {
    EXPO_PUBLIC_POSTHOG_KEY: 'phc_live',
    EXPO_PUBLIC_POSTHOG_HOST: 'https://ph.test',
    EXPO_PUBLIC_SENTRY_DSN: 'https://abc@s.test/7',
    EXPO_PUBLIC_ENVIRONMENT: 'dev',
  };
  let fetch: jest.Mock;

  function load() {
    const saved = { ...process.env };
    Object.assign(process.env, env);
    try {
      let mod!: typeof import('@/lib/telemetry');
      let platform!: typeof Platform;
      jest.isolateModules(() => {
        // The web preset turns `import { Platform } from 'react-native'` into this file.
        platform = jest.requireActual('react-native-web/dist/exports/Platform').default;
        mod = jest.requireActual('@/lib/telemetry');
      });
      return { ...mod, platform };
    } finally {
      process.env = saved;
    }
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const reported = (call = 0) => JSON.parse(fetch.mock.calls[call][1].body.split('\n')[2]);

  beforeEach(() => {
    fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    globalThis.fetch = fetch;
  });

  afterEach(() => {
    delete (globalThis as { fetch?: unknown }).fetch;
  });

  it('counts an event with the PostHog key and host the build was given', () => {
    load().track('checked_in', { state: 'lit' });
    expect(fetch).toHaveBeenCalledWith('https://ph.test/i/v0/e/', { method: 'POST', body: expect.any(String), headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ api_key: 'phc_live', event: 'checked_in', properties: { state: 'lit', platform: 'web' } });
  });

  it('logs an event it could not send', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    fetch.mockResolvedValue({ ok: false, status: 503 });
    load().track('map_opened');
    await settle();
    expect(log).toHaveBeenCalledWith('Could not send the analytics event', new Error('PostHog failed (503)'));
  });

  it('reports an error with the first part of the web page it happened on', () => {
    load().reportError(new Error('boom'));
    expect(fetch.mock.calls[0][0]).toBe('https://s.test/api/7/envelope/?sentry_key=abc&sentry_version=7');
    expect(reported()).toMatchObject({ environment: 'dev', tags: { platform: 'web', path: '/' }, exception: { values: [{ value: 'boom' }] } });
  });

  it('reports no page from the apps', () => {
    const live = load();
    jest.replaceProperty(live.platform, 'OS', 'ios');
    live.reportError(new Error('boom'));
    expect(reported().tags).toEqual({ platform: 'web' });
  });

  it('logs an error report it could not send', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    fetch.mockResolvedValue({ ok: false, status: 503 });
    load().reportError(new Error('boom'));
    await settle();
    expect(log).toHaveBeenCalledWith('Could not send the error report', new Error('Sentry failed (503)'));
  });

  it('reports uncaught errors, by message when the browser hides the error, and rejected promises on the web', () => {
    const listen = jest.spyOn(window, 'addEventListener').mockImplementation(() => {});
    load().installErrorHandlers();
    const handler = (type: string) => listen.mock.calls.find((c) => c[0] === type)![1] as (e: object) => void;
    handler('error')({ error: new Error('thrown'), message: 'Uncaught Error: thrown' });
    handler('error')({ error: null, message: 'Script error.' });
    handler('unhandledrejection')({ reason: new Error('late') });
    expect([0, 1, 2].map((i) => reported(i).exception.values[0].value)).toEqual(['thrown', 'Script error.', 'late']);
  });

  it('reports a crash on a phone before its global handler runs, and does nothing without one', () => {
    const live = load();
    jest.replaceProperty(live.platform, 'OS', 'android');
    expect(() => live.installErrorHandlers()).not.toThrow();
    const next = jest.fn();
    let installed: (e: unknown, fatal?: boolean) => void = () => {};
    const utils = { getGlobalHandler: () => next, setGlobalHandler: (h: typeof installed) => (installed = h) };
    Object.defineProperty(globalThis, 'ErrorUtils', { value: utils, configurable: true });
    try {
      live.installErrorHandlers();
      installed(new Error('crash'), true);
      expect(reported().exception.values[0].value).toBe('crash');
      expect(next).toHaveBeenCalledWith(new Error('crash'), true);
    } finally {
      delete (globalThis as { ErrorUtils?: unknown }).ErrorUtils;
    }
  });
});
