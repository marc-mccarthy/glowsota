import { act, renderHook } from '@testing-library/react-native';

import { useNow } from '@/lib/clock';

describe('useNow', () => {
  beforeEach(() => jest.useFakeTimers({ now: new Date('2026-12-11T16:59:30') }));
  afterEach(() => jest.useRealTimers());

  it('gives a new time at the start of each minute, so a passed "Leave at" goes', async () => {
    const { result, unmount } = await renderHook(() => useNow());
    expect(result.current.getMinutes()).toBe(59);
    await act(async () => jest.advanceTimersByTime(29_000));
    expect(result.current.getMinutes()).toBe(59);
    await act(async () => jest.advanceTimersByTime(1_000));
    expect(result.current.getHours()).toBe(17);
    expect(result.current.getMinutes()).toBe(0);
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(result.current.getMinutes()).toBe(1);
    await unmount();
  });

  it('redraws once a minute, not more, and stops when the screen closes', async () => {
    const timers = jest.spyOn(globalThis, 'setTimeout');
    let renders = 0;
    const { unmount } = await renderHook(() => {
      renders += 1;
      return useNow();
    });
    const first = renders;
    await act(async () => jest.advanceTimersByTime(29_000));
    expect(renders).toBe(first);
    await act(async () => jest.advanceTimersByTime(1_000));
    expect(renders).toBe(first + 1);
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(renders).toBe(first + 2);
    // A tick that set its next one in the past would spin through thousands of timers a minute.
    expect(timers.mock.calls.length).toBeLessThan(20);
    await unmount();
    const atClose = timers.mock.calls.length;
    await act(async () => jest.advanceTimersByTime(120_000));
    expect(timers.mock.calls.length).toBe(atClose);
  });

  it('keeps to the start of the minute after the clock jumps, as when a phone wakes', async () => {
    const { result, unmount } = await renderHook(() => useNow());
    await act(async () => jest.advanceTimersByTime(30_000));
    jest.setSystemTime(new Date('2026-12-11T17:00:20'));
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(result.current.getMinutes()).toBe(1);
    await act(async () => jest.advanceTimersByTime(39_000));
    expect(result.current.getMinutes()).toBe(1);
    await act(async () => jest.advanceTimersByTime(1_000));
    expect(result.current.getMinutes()).toBe(2);
    await unmount();
  });
});
