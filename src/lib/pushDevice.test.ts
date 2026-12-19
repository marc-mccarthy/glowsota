import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'project-1' } } } } }));
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  getLastNotificationResponse: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(),
  clearLastNotificationResponse: jest.fn(),
}));

// The web build resolves `./pushDevice` to the web file; these tests are for the apps' one.
const { pushDevice, pushSupported, onAlertTap } = jest.requireActual('./pushDevice.ts') as typeof import('./pushDevice');
const Constants = jest.requireMock<{ default: { expoConfig: unknown; easConfig?: unknown } }>('expo-constants').default;
const n = Notifications as jest.Mocked<typeof Notifications>;

function tap(id: string, url: unknown) {
  return { notification: { request: { identifier: id, content: { data: { url } } } } } as unknown as Notifications.NotificationResponse;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(Platform, 'OS', 'android');
  n.getExpoPushTokenAsync.mockResolvedValue({ type: 'expo', data: 'ExponentPushToken[x]' });
  n.addNotificationResponseReceivedListener.mockReturnValue({ remove: jest.fn() } as never);
  n.getLastNotificationResponse.mockReturnValue(null);
});

afterEach(() => jest.restoreAllMocks());

describe('pushDevice.token', () => {
  it('sets up the Android alert channel, then gets the token once alerts are allowed', async () => {
    n.getPermissionsAsync.mockResolvedValue({ granted: true } as never);
    await expect(pushDevice.token(false)).resolves.toBe('ExponentPushToken[x]');
    expect(n.setNotificationChannelAsync).toHaveBeenCalledWith('lights', { name: 'Lights you follow', importance: 3 });
    expect(n.setNotificationChannelAsync.mock.invocationCallOrder[0]).toBeLessThan(n.getPermissionsAsync.mock.invocationCallOrder[0]);
    expect(n.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('makes no channel on iPhone', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    n.getPermissionsAsync.mockResolvedValue({ granted: true } as never);
    await pushDevice.token(false);
    expect(n.setNotificationChannelAsync).not.toHaveBeenCalled();
  });

  it('asks the person only when told to, and gets the token on a yes', async () => {
    n.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true } as never);
    await expect(pushDevice.token(false)).resolves.toBeNull();
    expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
    n.requestPermissionsAsync.mockResolvedValue({ granted: true } as never);
    await expect(pushDevice.token(true)).resolves.toBe('ExponentPushToken[x]');
  });

  it('gives no token on a no, or when the phone will not ask again', async () => {
    n.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true } as never);
    n.requestPermissionsAsync.mockResolvedValue({ granted: false } as never);
    await expect(pushDevice.token(true)).resolves.toBeNull();
    n.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false } as never);
    n.requestPermissionsAsync.mockClear();
    await expect(pushDevice.token(true)).resolves.toBeNull();
    expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(n.getExpoPushTokenAsync).not.toHaveBeenCalled();
  });

  it('refuses a build with no Expo project id', async () => {
    const config = Constants.expoConfig;
    Constants.expoConfig = {};
    try {
      await expect(pushDevice.token(true)).rejects.toThrow('This build has no Expo project id, so it cannot get a push token');
    } finally {
      Constants.expoConfig = config;
    }
  });

  it.each([null, {}, { extra: {} }, { extra: { eas: {} } }])('uses the EAS project id when the app config %p has none', async (expoConfig) => {
    const config = Constants.expoConfig;
    Constants.expoConfig = expoConfig;
    Constants.easConfig = { projectId: 'project-2' };
    n.getPermissionsAsync.mockResolvedValue({ granted: true } as never);
    try {
      await expect(pushDevice.token(false)).resolves.toBe('ExponentPushToken[x]');
      expect(n.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'project-2' });
    } finally {
      Constants.expoConfig = config;
      delete Constants.easConfig;
    }
  });

  it('prefers the app config project id over the EAS one', async () => {
    Constants.easConfig = { projectId: 'project-2' };
    n.getPermissionsAsync.mockResolvedValue({ granted: true } as never);
    try {
      await pushDevice.token(false);
      expect(n.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'project-1' });
    } finally {
      delete Constants.easConfig;
    }
  });
});

it('says the apps can get alerts', () => {
  expect(pushSupported).toBe(true);
});

describe('onAlertTap', () => {
  it('opens the page of an alert the person taps', () => {
    const open = jest.fn();
    onAlertTap(open);
    const handle = n.addNotificationResponseReceivedListener.mock.calls[0][0];
    handle(tap('a', '/d/candy-lane'));
    expect(open).toHaveBeenCalledWith('/d/candy-lane');
    expect(n.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
  });

  it('opens the alert that started the app once, though it arrives twice', () => {
    const open = jest.fn();
    n.getLastNotificationResponse.mockReturnValue(tap('start', '/tour/c5100009-0000-4000-a000-000000000009'));
    onAlertTap(open);
    n.addNotificationResponseReceivedListener.mock.calls[0][0](tap('start', '/tour/c5100009-0000-4000-a000-000000000009'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens the alert that started the app at once', () => {
    const open = jest.fn();
    n.getLastNotificationResponse.mockReturnValue(tap('start', '/d/candy-lane'));
    onAlertTap(open);
    expect(open).toHaveBeenCalledWith('/d/candy-lane');
  });

  it('opens nothing for an alert whose link is not one of the app\'s pages', () => {
    const open = jest.fn();
    onAlertTap(open);
    n.addNotificationResponseReceivedListener.mock.calls[0][0](tap('b', 'https://evil.example'));
    expect(open).not.toHaveBeenCalled();
    expect(n.clearLastNotificationResponse).not.toHaveBeenCalled();
  });

  it('stops listening when closed', () => {
    const remove = jest.fn();
    n.addNotificationResponseReceivedListener.mockReturnValue({ remove } as never);
    onAlertTap(jest.fn())();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
