import type { SupabaseClient } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import { reportError } from '@/lib/telemetry';

/** This phone's alert switches: a followed display lights up, lights come on along a saved or starred tour. */
export type PushPrefs = { follows: boolean; tours: boolean };

export const NO_PUSH: PushPrefs = { follows: false, tours: false };

/** The phone's side of alerts (Expo notifications in the apps, a fake in tests). */
export type PushDevice = {
  platform: string;
  /** The phone's push token, or null when alerts are not allowed for the app. `ask` may show the phone's permission question. */
  token: (ask: boolean) => Promise<string | null>;
};

/** Thrown when the person has refused alerts for the app in the phone's settings. */
export class PushRefused extends Error {}

/** The switches as saved for this phone and account; both off when the phone does not allow alerts. */
export async function loadPush(device: PushDevice, client: SupabaseClient = supabase): Promise<PushPrefs> {
  const token = await device.token(false);
  if (!token) return NO_PUSH;
  const { data, error } = await client.rpc('my_push', { p_token: token });
  if (error) throw error;
  return data as PushPrefs;
}

/** Saves the switches for this phone. Switching one on asks the phone's permission first. */
export async function savePush(prefs: PushPrefs, device: PushDevice, client: SupabaseClient = supabase) {
  const on = prefs.follows || prefs.tours;
  const token = await device.token(on);
  if (!token) {
    if (on) throw new PushRefused();
    return;
  }
  const { error } = await client.rpc('set_push', { p_token: token, p_platform: device.platform, p_follows: prefs.follows, p_tours: prefs.tours });
  if (error) throw error;
}

/** The page an alert opens when tapped: only a display or a tour inside the app, never an outside link. */
export function pushUrl(data: unknown): string | null {
  const url = (data as { url?: unknown } | null | undefined)?.url;
  return typeof url === 'string' && /^\/(d|tour)\/[A-Za-z0-9-]+$/.test(url) ? url : null;
}

/** The promise's result, or a failure when it takes longer than `ms`: a phone with no signal must not wait for ever. */
export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer after ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export const SIGN_OUT_WAIT_MS = 5000;

/** Signs out, first switching this phone's alerts off so the next person to use it never gets them. */
export async function signOut(device: PushDevice, client: SupabaseClient = supabase) {
  try {
    await withTimeout(savePush(NO_PUSH, device, client), SIGN_OUT_WAIT_MS);
  } catch (e) {
    // Signing out must still work offline or on a stalled connection; the phone's alerts then stay until an account switches them on there.
    reportError(e);
  }
  const { error } = await client.auth.signOut();
  if (error) throw error;
}
