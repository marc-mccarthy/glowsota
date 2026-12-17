import { Platform } from 'react-native';

/** The live site on the root domain the build carries; `scripts/projects.mjs` names the same host for deploys. */
export const siteFor = (root: string | undefined) => `https://lit-and-found.${root}`;

/** The public website: where links shared from the apps open. App builds refuse to go without the root domain. */
export const SITE = siteFor(process.env.EXPO_PUBLIC_ROOT_DOMAIN);

/** Photon and the OSRM demo server refuse stock library agents and ask for one that leads to the app's website. */
export const APP_AGENT = `LitAndFound/1.0 (+${SITE})`;

/** `fetch` for the free outside services; browsers send their own agent and a changed one could start a CORS preflight. */
export function outsideFetch(url: string, init: { signal?: AbortSignal }) {
  return fetch(url, Platform.OS === 'web' ? init : { ...init, headers: { 'User-Agent': APP_AGENT } });
}
