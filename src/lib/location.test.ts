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
    phone.getForegroundPermissionsAsync.mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
    phone.getLastKnownPositionAsync.mockResolvedValue(null);
    phone.getCurrentPositionAsync.mockReturnValue(new Promise(() => {}));
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(21_000));
    expect(result.current.located.state).toBe('asking');
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    jest.useRealTimers();
  });

  it('still stops waiting while the prompt is unanswered', async () => {
    jest.useFakeTimers();
    fakeGeolocation();
    Object.defineProperty(navigator, 'permissions', { value: { query: jest.fn().mockResolvedValue({ state: 'prompt' }) }, configurable: true });
    const { result } = await renderHook(() => useLocation(true));
    await act(() => jest.advanceTimersByTimeAsync(21_000));
    expect(result.current.located).toEqual({ state: 'refused', point: null });
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    jest.useRealTimers();
  });

  it('counts a browser without location as refused', async () => {
    const { result } = await renderHook(() => useLocation(true));
    expect(result.current.located.state).toBe('refused');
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
