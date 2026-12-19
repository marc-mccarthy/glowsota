import { act, renderHook } from '@testing-library/react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake, isAvailableAsync } from 'expo-keep-awake';
import { Platform } from 'react-native';

import { useAwake } from './awake';

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(),
  deactivateKeepAwake: jest.fn(),
  isAvailableAsync: jest.fn(),
}));

const activate = activateKeepAwakeAsync as jest.Mock;
const deactivate = deactivateKeepAwake as jest.Mock;
const available = isAvailableAsync as jest.Mock;

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => jest.restoreAllMocks());

beforeEach(() => {
  jest.clearAllMocks();
  available.mockResolvedValue(true);
  activate.mockResolvedValue(undefined);
});

describe('useAwake', () => {
  it('keeps the screen on while open and lets it go on close, under the same tag', async () => {
    const { unmount } = await renderHook(() => useAwake());
    await act(async () => {});
    expect(activate).toHaveBeenCalledTimes(1);
    const tag = activate.mock.calls[0][0];
    expect(tag).toMatch(/^drive-mode-[1-9]\d*$/);
    expect(deactivate).not.toHaveBeenCalled();
    await unmount();
    expect(deactivate).toHaveBeenCalledWith(tag);
  });

  it('does nothing when switched off', async () => {
    const { unmount } = await renderHook(() => useAwake(false));
    await act(async () => {});
    await unmount();
    expect(available).not.toHaveBeenCalled();
    expect(activate).not.toHaveBeenCalled();
    expect(deactivate).not.toHaveBeenCalled();
  });

  it('gives two open screens their own tags, so closing one keeps the other lock', async () => {
    const first = await renderHook(() => useAwake());
    const second = await renderHook(() => useAwake());
    await act(async () => {});
    const [[a], [b]] = activate.mock.calls;
    expect(a).not.toBe(b);
    await first.unmount();
    expect(deactivate).toHaveBeenCalledWith(a);
    expect(deactivate).not.toHaveBeenCalledWith(b);
    await second.unmount();
  });

  it('takes the lock again when the tab shows, as a browser drops it while hidden', async () => {
    const { unmount } = await renderHook(() => useAwake());
    await act(async () => {});
    await act(async () => setVisibility('hidden'));
    expect(activate).toHaveBeenCalledTimes(1);
    await act(async () => setVisibility('visible'));
    expect(activate).toHaveBeenCalledTimes(2);
    await unmount();
    await act(async () => setVisibility('visible'));
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it('lets go of a lock that arrives after the screen closed', async () => {
    let done: () => void = () => {};
    activate.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    const { unmount } = await renderHook(() => useAwake());
    await act(async () => {});
    await unmount();
    expect(deactivate).not.toHaveBeenCalled();
    await act(async () => done());
    expect(deactivate).toHaveBeenCalledWith(activate.mock.calls[0][0]);
  });

  it('carries on without the lock when it cannot be had', async () => {
    const warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const failure = new Error('denied');
    activate.mockRejectedValue(failure);
    const { unmount } = await renderHook(() => useAwake());
    await act(async () => {});
    await unmount();
    expect(warned).toHaveBeenCalledWith('Could not keep the screen on', failure);
    expect(deactivate).not.toHaveBeenCalled();
    warned.mockRestore();
  });

  it('lets go when switched off while open', async () => {
    const { rerender, unmount } = await renderHook(({ on }: { on: boolean }) => useAwake(on), { initialProps: { on: true } });
    await act(async () => {});
    await rerender({ on: false });
    expect(deactivate).toHaveBeenCalledWith(activate.mock.calls[0][0]);
    await unmount();
  });

  it('leaves the tab alone in the apps, where the lock lasts while the app is open', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const listen = jest.spyOn(document, 'addEventListener');
    const unlisten = jest.spyOn(document, 'removeEventListener');
    const { unmount } = await renderHook(() => useAwake());
    await act(async () => {});
    expect(listen).not.toHaveBeenCalledWith('visibilitychange', expect.anything());
    await unmount();
    expect(unlisten).not.toHaveBeenCalledWith('visibilitychange', expect.anything());
    listen.mockRestore();
    unlisten.mockRestore();
  });

  it('asks for nothing where the device has no lock', async () => {
    available.mockResolvedValue(false);
    const { unmount } = await renderHook(() => useAwake());
    await act(async () => {});
    await unmount();
    expect(activate).not.toHaveBeenCalled();
    expect(deactivate).not.toHaveBeenCalled();
  });
});
