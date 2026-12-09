import { act, renderHook } from '@testing-library/react-native';

import { useLocation } from './location';

type Success = (p: { coords: { longitude: number; latitude: number } }) => void;

function fakeGeolocation() {
  const calls: { ok: Success; fail: () => void }[] = [];
  const geo = { getCurrentPosition: jest.fn((ok: Success, fail: () => void) => calls.push({ ok, fail })) };
  Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true });
  return { geo, calls };
}

afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true });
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

  it('counts a browser without location as refused', async () => {
    const { result } = await renderHook(() => useLocation(true));
    expect(result.current.located.state).toBe('refused');
  });
});
