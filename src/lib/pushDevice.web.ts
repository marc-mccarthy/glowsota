import type { PushDevice } from '@/lib/push';

/** Alerts go through Expo's push service, which reaches phones only: the website has none. */
export const pushSupported = false;

export const pushDevice: PushDevice = { platform: 'web', token: async () => null };

export function onAlertTap(_open: (url: string) => void) {
  return () => {};
}
