import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { type PushDevice, pushUrl, withTimeout } from '@/lib/push';

export const pushSupported = true;

const TOKEN_WAIT_MS = 8000;

async function allowed(ask: boolean) {
  const now = await Notifications.getPermissionsAsync();
  if (now.granted) return true;
  if (!ask || !now.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

export const pushDevice: PushDevice = {
  platform: Platform.OS,
  async token(ask) {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) throw new Error('This build has no Expo project id, so it cannot get a push token');
    // Android shows its permission question only once a channel exists, and drops an alert whose channel is missing.
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('lights', { name: 'Lights you follow', importance: AndroidImportance.DEFAULT });
    }
    if (!(await allowed(ask))) return null;
    return (await withTimeout(Notifications.getExpoPushTokenAsync({ projectId }), TOKEN_WAIT_MS)).data;
  },
};

/** Calls `open` with the page of each alert the person taps, including the one that started the app. */
export function onAlertTap(open: (url: string) => void) {
  let opened: string | null = null;
  const handle = (response: Notifications.NotificationResponse) => {
    const url = pushUrl(response.notification.request.content.data);
    // The tap that started the app can arrive twice: as the last response and through the listener.
    if (!url || response.notification.request.identifier === opened) return;
    opened = response.notification.request.identifier;
    open(url);
    Notifications.clearLastNotificationResponse();
  };
  const last = Notifications.getLastNotificationResponse();
  if (last) handle(last);
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
