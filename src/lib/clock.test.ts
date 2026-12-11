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
});
