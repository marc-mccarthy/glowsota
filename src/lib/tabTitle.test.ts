import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { tabTitle, useTabTitle } from './tabTitle';

// Like the router's, it runs again when the screen hands it a new callback.
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});

afterEach(() => jest.restoreAllMocks());

describe('tabTitle', () => {
  it('names the screen, then the app', () => {
    expect(tabTitle('Sign in')).toBe('Sign in | Lit & Found');
  });

  it('is the app name alone for the map, or when there is no name yet', () => {
    expect(tabTitle('Lit & Found')).toBe('Lit & Found');
    expect(tabTitle(undefined)).toBe('Lit & Found');
    expect(tabTitle(null)).toBe('Lit & Found');
    expect(tabTitle('')).toBe('Lit & Found');
  });
});

describe('useTabTitle', () => {
  it('names the browser tab after the screen in front', async () => {
    document.title = 'before';
    await renderHook(() => useTabTitle('Moderation'));
    expect(document.title).toBe('Moderation | Lit & Found');
  });

  it('follows a name that arrives after the screen opens', async () => {
    const { rerender } = await renderHook(({ name }: { name?: string }) => useTabTitle(name), { initialProps: { name: undefined } });
    expect(document.title).toBe('Lit & Found');
    await rerender({ name: 'Candy Cane Lane' });
    expect(document.title).toBe('Candy Cane Lane | Lit & Found');
  });

  it('leaves the document alone in the apps', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    document.title = 'before';
    await renderHook(() => useTabTitle('Moderation'));
    expect(document.title).toBe('before');
  });
});
