import * as Location from 'expo-location';

import { supabase } from '@/lib/supabase';
import { track } from '@/lib/telemetry';

/** What check_in did: a dark report from one stranger waits until more people agree; a lit one never overrules the owner's "off". */
export type CheckInResult = 'lit' | 'dark' | 'dark_pending' | 'owner_off';

const MESSAGES: Record<CheckInResult, string> = {
  lit: 'Thanks: marked lit tonight.',
  dark: 'Thanks: marked dark tonight.',
  dark_pending: 'Thanks. It shows as dark once more people say so.',
  owner_off: 'Thanks. The owner switched these lights off tonight, so it shows as dark.',
};

export const checkInMessage = (result: CheckInResult) => MESSAGES[result];

const ERRORS: Record<string, string> = {
  'too far from display': 'Check in when you are at the display. Your location shows you more than 500 feet away; if you are there, wait a moment for it to settle and try again.',
  'already checked in': 'You already checked in here in the last 6 hours.',
};

export const checkInError = (message: string) => ERRORS[message] ?? message;

/** Checks in from where the phone is; the database refuses one more than 150 m from the display. Returns the thanks to show. */
export async function sendCheckIn(displayId: string, state: 'lit' | 'dark'): Promise<string> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) throw new Error('Location is needed to check in: you have to be at the display.');
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  const { data, error } = await supabase.rpc('check_in', { p_display: displayId, p_lng: pos.coords.longitude, p_lat: pos.coords.latitude, p_state: state });
  if (error) throw new Error(checkInError(error.message));
  track('checked_in', { state });
  return checkInMessage(data as CheckInResult);
}
