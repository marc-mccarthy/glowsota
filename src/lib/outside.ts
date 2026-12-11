import { Platform } from 'react-native';

/** The public website: where links shared from the apps open. */
export const SITE = 'https://lit-and-found.theory-of-mars.workers.dev';

/** Photon and the OSRM demo server refuse stock library agents and ask for one that leads to the app's website. */
export const APP_AGENT = `LitAndFound/1.0 (+${SITE})`;

/** `fetch` for the free outside services; browsers send their own agent and a changed one could start a CORS preflight. */
export function outsideFetch(url: string, init: { signal?: AbortSignal }) {
  return fetch(url, Platform.OS === 'web' ? init : { ...init, headers: { 'User-Agent': APP_AGENT } });
}
