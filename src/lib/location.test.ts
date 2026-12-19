import { act, renderHook } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { Platform } from 'react-native';

import { useLocation } from './location';

type Success = (p: { coords: { longitude: number; latitude: number } }) => void;

function fakeGeolocation() {
  const calls: { ok: Success; fail: () => void }[] = [];
  const geo = { getCurrentPosition: jest.fn((ok: Success, fail: () => void) => calls.push({ ok, fail })) };
  Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true });
  return { geo, calls };
}

/** The hook's 20 s wait timers that have neither fired nor been cleared; React's own timers are left out. */
function watchWaitTimers() {
  const running = new Set<unknown>();
  const set = globalThis.setTimeout;
  const clear = globalThis.clearTimeout;
  jest.spyOn(globalThis, 'setTimeout').mockImplementation(((run: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const id = set(() => {
      running.delete(id);
      run(...args);
    }, ms);
    if (ms === 20_000) running.add(id);
    return id;
  }) as typeof setTimeout);
  jest.spyOn(globalThis, 'clearTimeout').mockImplementation((id) => {
    running.delete(id);
    clear(id);
  });
  return running;
}

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));

const phone = Location as jest.Mocked<typeof Location>;

afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true });
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe('useLocation', () => {
  it('asks at start when auto is set and reports the point', async () => {
    const { calls } = fakeGeolocation();
    const { result } = await renderHook(() => useLocation(true));
    expect(result.current.located.state).toBe('asking');
    await act(() => calls[0].ok({ coords: { longitude: -93.2, latitude: 44.97 } }));
    expect(result.current.located).toEqual({ state: 'on', point: { lng: -93.2, lat: 44.97 } });
  });

  it('does not ask at start without auto, and asks on request', async () => {
    const { geo, calls } = fakeGeolocation();
    const { result } = await renderHook(() => useLocation(false));
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
    expect(result.current.located.state).toBe('off');
    await act(() => result.current.ask());
    await act(() => calls[0].fail());
    expect(result.current.located).toEqual({ state: 'refused', point: null });
  });

  it('keeps the known point while asking again', async () => {
    const { calls } = fakeGeolocation();
    const { result } = await renderHook(() => useLocation(true));
    await act(() => calls[0].ok({ coords: { longitude: 1, latitude: 2 } }));
    await act(() => result.current.ask());
    expect(result.current.located).toEqual({ state: 'on', point: { lng: 1, lat: 2 } });
  });

  it('stops waiting on a prompt nobody answers, and still takes a late answer', async () => {
    jest.useFakeTimers();
    const { calls } = fakeGeolocation();
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTime(19_000));
    expect(result.current.located.state).toBe('asking');
    await act(() => jest.advanceTimersByTime(2_000));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    await act(() => calls[0].ok({ coords: { longitude: -93.2, latitude: 44.97 } }));
    expect(result.current.located).toEqual({ state: 'on', point: { lng: -93.2, lat: 44.97 } });
    jest.useRealTimers();
  });

  it('keeps waiting past the limit once the person has allowed, since the fix itself is still coming', async () => {
    jest.useFakeTimers();
    const { calls } = fakeGeolocation();
    const query = jest.fn().mockResolvedValue({ state: 'granted' });
    Object.defineProperty(navigator, 'permissions', { value: { query }, configurable: true });
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(21_000));
    expect(query).toHaveBeenCalledWith({ name: 'geolocation' });
    expect(result.current.located.state).toBe('asking');
    await act(() => calls[0].ok({ coords: { longitude: -93.2, latitude: 44.97 } }));
    expect(result.current.located).toEqual({ state: 'on', point: { lng: -93.2, lat: 44.97 } });
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    jest.useRealTimers();
  });

  it('stops waiting 20 s later when an allowed fix never comes, as some location providers never answer', async () => {
    jest.useFakeTimers();
    fakeGeolocation();
    Object.defineProperty(navigator, 'permissions', { value: { query: jest.fn().mockResolvedValue({ state: 'granted' }) }, configurable: true });
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(39_000));
    expect(result.current.located.state).toBe('asking');
    await act(() => jest.advanceTimersByTimeAsync(2_000));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    jest.useRealTimers();
  });

  it('lets only the newest request end the wait, so an old unanswered prompt cannot refuse a new one', async () => {
    jest.useFakeTimers();
    fakeGeolocation();
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(15_000));
    await act(() => result.current.ask());
    await act(() => jest.advanceTimersByTimeAsync(6_000));
    expect(result.current.located.state).toBe('asking');
    await act(() => jest.advanceTimersByTimeAsync(15_000));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    jest.useRealTimers();
  });

  it('keeps waiting in the apps too once the phone has allowed location', async () => {
    jest.useFakeTimers();
    jest.replaceProperty(Platform, 'OS', 'android');
    phone.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
    phone.getForegroundPermissionsAsync.mockResolvedValue({ granted: true, status: 'granted' } as Location.LocationPermissionResponse);
    phone.getLastKnownPositionAsync.mockResolvedValue(null);
    phone.getCurrentPositionAsync.mockReturnValue(new Promise(() => {}));
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(21_000));
    expect(result.current.located.state).toBe('asking');
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    jest.useRealTimers();
  });

  it('keeps waiting in the apps while the phone prompt is still open, then stops 20 s later', async () => {
    jest.useFakeTimers();
    jest.replaceProperty(Platform, 'OS', 'ios');
    phone.requestForegroundPermissionsAsync.mockReturnValue(new Promise(() => {}));
    phone.getForegroundPermissionsAsync.mockResolvedValue({ granted: false, status: 'undetermined' } as Location.LocationPermissionResponse);
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(21_000));
    expect(result.current.located.state).toBe('asking');
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    jest.useRealTimers();
  });

  it('stops waiting at 20 s in the apps once the phone reports location denied', async () => {
    jest.useFakeTimers();
    jest.replaceProperty(Platform, 'OS', 'android');
    phone.requestForegroundPermissionsAsync.mockReturnValue(new Promise(() => {}));
    phone.getForegroundPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied' } as Location.LocationPermissionResponse);
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(19_999));
    expect(result.current.located.state).toBe('asking');
    await act(() => jest.advanceTimersByTimeAsync(1));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    jest.useRealTimers();
  });

  it('waits 20 s more when the browser still says prompt, as Firefox does after a session-only Allow, then stops', async () => {
    jest.useFakeTimers();
    fakeGeolocation();
    Object.defineProperty(navigator, 'permissions', { value: { query: jest.fn().mockResolvedValue({ state: 'prompt' }) }, configurable: true });
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(21_000));
    expect(result.current.located.state).toBe('asking');
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    jest.useRealTimers();
  });

  it('stops waiting at 20 s once the browser reports location denied', async () => {
    jest.useFakeTimers();
    fakeGeolocation();
    Object.defineProperty(navigator, 'permissions', { value: { query: jest.fn().mockResolvedValue({ state: 'denied' }) }, configurable: true });
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(19_999));
    expect(result.current.located.state).toBe('asking');
    await act(() => jest.advanceTimersByTimeAsync(1));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    jest.useRealTimers();
  });

  it('leaves no timer running when the point arrives while the permission check is still pending', async () => {
    jest.useFakeTimers();
    const running = watchWaitTimers();
    const { calls } = fakeGeolocation();
    let reply!:(status: { state: string }) => void;
    const query = jest.fn(() => new Promise<{ state: string }>((resolve) => (reply = resolve)));
    Object.defineProperty(navigator, 'permissions', { value: { query }, configurable: true });
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(query).toHaveBeenCalledTimes(1);
    await act(() => calls[0].ok({ coords: { longitude: 1, latitude: 2 } }));
    await act(async () => reply({ state: 'granted' }));
    expect(running.size).toBe(0);
    expect(result.current.located).toEqual({ state: 'on', point: { lng: 1, lat: 2 } });
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    jest.useRealTimers();
  });

  it('stops its timer when the screen goes away', async () => {
    jest.useFakeTimers();
    const running = watchWaitTimers();
    fakeGeolocation();
    const { unmount } = await renderHook(() => useLocation(true));
    expect(running.size).toBe(1);
    await act(() => unmount());
    expect(running.size).toBe(0);
    jest.useRealTimers();
  });

  it('ignores a late answer to an older request, so a newer refusal is the one that counts', async () => {
    const { calls } = fakeGeolocation();
    const { result } = await renderHook(() => useLocation(true));
    await act(() => result.current.ask());
    await act(() => calls[0].ok({ coords: { longitude: 1, latitude: 2 } }));
    expect(result.current.located).toEqual({ state: 'asking', point: null });
    await act(() => calls[1].fail());
    expect(result.current.located).toEqual({ state: 'refused', point: null });
  });

  it('ignores a late failure of an older request once a newer one has the point', async () => {
    const { calls } = fakeGeolocation();
    const { result } = await renderHook(() => useLocation(true));
    await act(() => result.current.ask());
    await act(() => calls[1].ok({ coords: { longitude: 1, latitude: 2 } }));
    await act(() => calls[0].fail());
    expect(result.current.located).toEqual({ state: 'on', point: { lng: 1, lat: 2 } });
  });

  it('keeps the known point when asking again fails', async () => {
    const { calls } = fakeGeolocation();
    const { result } = await renderHook(() => useLocation(true));
    await act(() => calls[0].ok({ coords: { longitude: 1, latitude: 2 } }));
    await act(() => result.current.ask());
    await act(() => calls[1].fail());
    expect(result.current.located).toEqual({ state: 'on', point: { lng: 1, lat: 2 } });
  });

  it('counts a browser without location as refused from the first render', async () => {
    const seen: string[] = [];
    const { result } = await renderHook(() => {
      const location = useLocation(true);
      seen.push(location.located.state);
      return location;
    });
    expect(result.current.located.state).toBe('refused');
    expect(seen.every((state) => state === 'refused')).toBe(true);
  });

  it('refuses at once when asked in a browser without location, without starting a wait', async () => {
    jest.useFakeTimers();
    const running = watchWaitTimers();
    const { result } = await renderHook(() => useLocation(false));
    await act(() => result.current.ask());
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    expect(setTimeout).not.toHaveBeenCalledWith(expect.any(Function), 20_000);
    expect(running.size).toBe(0);
    jest.useRealTimers();
  });

  it('counts a page with no browser at all as refused', async () => {
    const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
    Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true });
    try {
      const { result } = await renderHook(() => useLocation(true));
      expect(result.current.located).toEqual({ state: 'refused', point: null });
    } finally {
      Object.defineProperty(globalThis, 'navigator', real);
    }
  });

  it('asks the browser for a quick position up to a minute old, within 15 s', async () => {
    const { geo } = fakeGeolocation();
    await renderHook(() => useLocation(true));
    expect(geo.getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), {
      enableHighAccuracy: false,
      maximumAge: 60_000,
      timeout: 15_000,
    });
  });

  it('stops waiting at 20 s when the browser permission check fails', async () => {
    jest.useFakeTimers();
    fakeGeolocation();
    Object.defineProperty(navigator, 'permissions', { value: { query: jest.fn().mockRejectedValue(new TypeError('not supported')) }, configurable: true });
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    jest.useRealTimers();
  });

  it('uses the phone position from the last minute when there is one', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    phone.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
    phone.getLastKnownPositionAsync.mockResolvedValue({ coords: { longitude: -93.3, latitude: 44.9 } } as Location.LocationObject);
    const { result } = await renderHook(() => useLocation(true));
    await act(async () => {});
    expect(phone.getLastKnownPositionAsync).toHaveBeenCalledWith({ maxAge: 60_000 });
    expect(phone.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(result.current.located).toEqual({ state: 'on', point: { lng: -93.3, lat: 44.9 } });
  });

  it('counts a phone location error as refused, without waiting for the limit', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    phone.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
    phone.getLastKnownPositionAsync.mockResolvedValue(null);
    phone.getCurrentPositionAsync.mockRejectedValue(new Error('Location services are disabled'));
    const { result } = await renderHook(() => useLocation(true));
    await act(async () => {});
    expect(result.current.located).toEqual({ state: 'refused', point: null });
  });

  it('reads the phone location in the apps, without the browser', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    phone.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
    phone.getLastKnownPositionAsync.mockResolvedValue(null);
    phone.getCurrentPositionAsync.mockResolvedValue({ coords: { longitude: -93.1, latitude: 45 } } as Location.LocationObject);
    const { result } = await renderHook(() => useLocation(true));
    await act(async () => {});
    expect(result.current.located).toEqual({ state: 'on', point: { lng: -93.1, lat: 45 } });
  });

  it('counts a refused phone permission as refused', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    phone.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false } as Location.LocationPermissionResponse);
    const { result } = await renderHook(() => useLocation(false));
    await act(() => result.current.ask());
    expect(result.current.located).toEqual({ state: 'refused', point: null });
  });
});
