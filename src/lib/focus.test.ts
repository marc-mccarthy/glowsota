import { AccessibilityInfo, type HostInstance, Platform } from 'react-native';

import { moveFocus } from './focus';

// The web build of React Native has no sendAccessibilityEvent, so the app's one is put in place for these tests.
function fakeSend() {
  const send = jest.fn();
  Object.defineProperty(AccessibilityInfo, 'sendAccessibilityEvent', { value: send, configurable: true });
  return send;
}

afterEach(() => {
  jest.restoreAllMocks();
  delete (AccessibilityInfo as { sendAccessibilityEvent?: unknown }).sendAccessibilityEvent;
});

describe('moveFocus', () => {
  it('focuses the element on the web', () => {
    const el = { focus: jest.fn() };
    moveFocus(el as unknown as HostInstance);
    expect(el.focus).toHaveBeenCalledTimes(1);
  });

  it('asks the screen reader to move in the apps', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const send = fakeSend();
    const el = { focus: jest.fn() } as unknown as HostInstance;
    moveFocus(el);
    expect(send).toHaveBeenCalledWith(el, 'focus');
    expect((el as unknown as { focus: jest.Mock }).focus).not.toHaveBeenCalled();
  });

  it('does nothing when the control is gone', () => {
    const send = fakeSend();
    expect(() => moveFocus(null)).not.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
});
