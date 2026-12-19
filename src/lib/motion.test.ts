import { act, renderHook } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { useReducedMotion } from './motion';

afterEach(() => jest.restoreAllMocks());

function fakeSetting(start: Promise<boolean>) {
  const remove = jest.fn();
  let changed: (on: boolean) => void = () => {};
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockReturnValue(start);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((name: string, run: (on: boolean) => void) => {
    if (name === 'reduceMotionChanged') changed = run;
    return { remove };
  }) as never);
  return { remove, change: (on: boolean) => changed(on) };
}

describe('useReducedMotion', () => {
  it('reads the setting, follows changes while open, and stops listening when closed', async () => {
    const setting = fakeSetting(Promise.resolve(true));
    const { result, unmount } = await renderHook(() => useReducedMotion());
    await act(async () => {});
    expect(result.current).toBe(true);
    await act(async () => setting.change(false));
    expect(result.current).toBe(false);
    expect(setting.remove).not.toHaveBeenCalled();
    await unmount();
    expect(setting.remove).toHaveBeenCalledTimes(1);
  });

  it('keeps full motion and logs it when the setting cannot be read', async () => {
    const failure = new Error('no setting');
    fakeSetting(Promise.reject(failure));
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = await renderHook(() => useReducedMotion());
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(logged).toHaveBeenCalledWith('Could not read the reduced motion setting', failure);
  });
});
