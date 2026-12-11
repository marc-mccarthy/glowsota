import { renderHook } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { useAnnounce } from '@/lib/announce';

describe('useAnnounce', () => {
  let spoken: jest.SpyInstance;
  beforeEach(() => {
    spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('reads each new message out on iPhone', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const { rerender } = await renderHook(({ m }: { m: string | null }) => useAnnounce(m), { initialProps: { m: null as string | null } });
    expect(spoken).not.toHaveBeenCalled();
    await rerender({ m: 'Your lights route is ready' });
    await rerender({ m: 'Your lights route is ready' });
    await rerender({ m: null });
    await rerender({ m: 'Planning your route…' });
    expect(spoken.mock.calls).toEqual([['Your lights route is ready'], ['Planning your route…']]);
  });

  it('reads the same message again when its key changes', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const { rerender } = await renderHook(({ m, k }: { m: string; k: number }) => useAnnounce(m, k), { initialProps: { m: 'Anna got a line!', k: 1 } });
    await rerender({ m: 'Anna got a line!', k: 1 });
    await rerender({ m: 'Anna got a line!', k: 2 });
    expect(spoken.mock.calls).toEqual([['Anna got a line!'], ['Anna got a line!']]);
  });

  it('leaves the web and Android to their live regions', async () => {
    for (const os of ['web', 'android'] as const) {
      jest.replaceProperty(Platform, 'OS', os);
      const { rerender } = await renderHook(({ m }: { m: string | null }) => useAnnounce(m), { initialProps: { m: null as string | null } });
      await rerender({ m: 'Your lights route is ready' });
    }
    expect(spoken).not.toHaveBeenCalled();
  });
});
