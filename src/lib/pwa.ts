import { MAP_STYLE_URL } from './mapView';

/** The worker learns the tile host from its own URL, as the style URL is only known to the app bundle. */
export function serviceWorkerUrl(styleUrl: string = MAP_STYLE_URL, page: string = globalThis.location?.href): string {
  return `/sw.js?tiles=${encodeURIComponent(new URL(styleUrl, page).origin)}`;
}

type Worker = { register(url: string, options: { scope: string }): Promise<unknown> };

/** Turns on the offline shell in web production builds; a refusal leaves the app working online only. */
export function registerServiceWorker(
  sw: Worker | undefined = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker,
  production = process.env.NODE_ENV === 'production',
): Promise<boolean> {
  if (!sw || !production) return Promise.resolve(false);
  return Promise.resolve()
    .then(() => sw.register(serviceWorkerUrl(), { scope: '/' }))
    .then(
      () => true,
      (error: unknown) => {
        console.warn('Offline use is off: the service worker did not register.', error);
        return false;
      },
    );
}
