import { MAP_STYLE_URL } from './mapView';

type StyleHosts = { glyphs?: unknown; sprite?: unknown; sources?: Record<string, { url?: unknown; tiles?: unknown }> };

/** The host serving the map's tiles: the style's first source, then its fonts and icons, else the style's own host. */
export function tileOrigin(style: unknown, styleUrl: string, page: string): string {
  const s = (style ?? {}) as StyleHosts;
  const sources = Object.values(s.sources ?? {}).flatMap((src) => [src.url, ...(Array.isArray(src.tiles) ? src.tiles : [])]);
  const styleAt = new URL(styleUrl, page);
  for (const candidate of [...sources, s.glyphs, s.sprite]) {
    if (typeof candidate !== 'string') continue;
    try {
      const origin = new URL(candidate, styleAt).origin;
      if (origin !== 'null') return origin;
    } catch {
      // a mapbox:// or other unusable URL names no host the worker could cache
    }
  }
  return styleAt.origin;
}

/** The worker learns the tile host from its own URL, as only the style file names it. */
export function serviceWorkerUrl(origin: string): string {
  return `/sw.js?tiles=${encodeURIComponent(origin)}`;
}

type Worker = { register(url: string, options: { scope: string }): Promise<unknown> };
type LoadStyle = (url: string) => Promise<unknown>;

const loadStyle: LoadStyle = (url) =>
  fetch(url, { signal: AbortSignal.timeout(10_000) }).then((r) => {
    if (!r.ok) throw new Error(`The map style answered ${r.status}`);
    return r.json();
  });

/**
 * Turns on the offline shell in web production builds; a refusal leaves the app working online only.
 * With no readable style it skips this visit, as a guessed tile host would replace a working worker.
 */
export function registerServiceWorker(
  sw: Worker | undefined = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker,
  production = process.env.NODE_ENV === 'production',
  load: LoadStyle = loadStyle,
  styleUrl: string = MAP_STYLE_URL,
  page: string = globalThis.location?.href,
): Promise<boolean> {
  if (!sw || !production) return Promise.resolve(false);
  return Promise.resolve()
    .then(() => load(styleUrl))
    .then((style) => sw.register(serviceWorkerUrl(tileOrigin(style, styleUrl, page)), { scope: '/' }))
    .then(
      () => true,
      (error: unknown) => {
        console.warn('Offline use is off: the service worker did not register.', error);
        return false;
      },
    );
}
