import type { QueryClient } from '@tanstack/react-query';
import type { ComponentType, ReactNode } from 'react';
import { Platform, StyleSheet } from 'react-native';

import RootLayout, { ErrorBoundary } from '@/app/_layout';
import { Crash } from '@/components/Crash';
import { c, s } from '@/lib/theme';
import { cleanup, render } from '@/testing/web';

const mockTheme = jest.fn();
const mockStack = jest.fn();
const mockScreen = jest.fn();
const mockLink = jest.fn();
const mockStatusBar = jest.fn();
const mockPush = jest.fn();
const mockCanGoBack = jest.fn();
const mockClient = jest.fn();
const mockOnAlertTap = jest.fn();
const mockStopAlerts = jest.fn();
const mockRegister = jest.fn();
const mockSignInLinks = jest.fn();
const mockInstall = jest.fn();

jest.mock('expo-router', () => {
  const Stack = ({ children, ...props }: { children: ReactNode }) => {
    mockStack(props);
    return <div data-testid="stack">{children}</div>;
  };
  Stack.Screen = function Screen(props: object) {
    mockClient(jest.requireActual('@tanstack/react-query').useQueryClient());
    mockScreen(props);
    return null;
  };
  return {
    DarkTheme: { dark: true, colors: { primary: 'p', background: 'b', card: 'k', text: 't', border: 'o', notification: 'n' }, fonts: { regular: 'r' } },
    Link: ({ children, ...props }: { children: ReactNode }) => {
      mockLink(props);
      return <a data-testid="link">{children}</a>;
    },
    router: { push: (url: string) => mockPush(url) },
    Stack,
    ThemeProvider: ({ value, children }: { value: unknown; children: ReactNode }) => {
      mockTheme(value);
      return <div data-testid="theme">{children}</div>;
    },
    useCanGoBack: () => mockCanGoBack(),
  };
});
jest.mock('@/global.css', () => ({}));
jest.mock('expo-status-bar', () => ({
  StatusBar: (props: object) => {
    mockStatusBar(props);
    return <div data-testid="status-bar" />;
  },
}));
jest.mock('@/components/Crash', () => ({ Crash: () => null }));
jest.mock('@/lib/pushDevice', () => ({ onAlertTap: (...given: unknown[]) => mockOnAlertTap(...given) }));
jest.mock('@/lib/pwa', () => ({ registerServiceWorker: (...given: unknown[]) => mockRegister(...given) }));
jest.mock('@/lib/signin', () => ({ useSignInLinks: (...given: unknown[]) => mockSignInLinks(...given) }));
jest.mock('@/lib/telemetry', () => ({ installErrorHandlers: (...given: unknown[]) => mockInstall(...given) }));

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack.mockReturnValue(true);
  mockOnAlertTap.mockReturnValue(mockStopAlerts);
  mockRegister.mockResolvedValue(false);
});
afterEach(cleanup);

const PLAIN_HEADER = { headerStyle: { backgroundColor: c.bg }, headerTintColor: c.text, contentStyle: { backgroundColor: c.bg } };

describe('the app frame around every page', () => {
  it('shows a crashed page through the Crash screen', () => {
    expect(ErrorBoundary).toBe(Crash);
  });

  it('wraps the pages in the night theme, under a light status bar', async () => {
    const { container } = await render(<RootLayout />);
    expect(mockTheme).toHaveBeenCalledWith({
      dark: true,
      fonts: { regular: 'r' },
      colors: { primary: c.glow, background: c.bg, card: c.bg, text: c.text, border: c.line, notification: 'n' },
    });
    expect(mockStatusBar).toHaveBeenCalledWith({ style: 'light' });
    const theme = container.querySelector('[data-testid="theme"]')!;
    expect([...theme.children].map((el) => el.getAttribute('data-testid'))).toEqual(['status-bar', 'stack']);
  });

  it('gives every page one shared data cache: fresh for 30 seconds, one retry', async () => {
    const { rerender } = await render(<RootLayout />);
    const client = mockClient.mock.calls[0][0] as QueryClient;
    expect(client.getDefaultOptions()).toEqual({ queries: { staleTime: 30_000, retry: 1 } });
    await rerender(<RootLayout />);
    expect(new Set(mockClient.mock.calls.map(([seen]) => seen))).toEqual(new Set([client]));
  });

  it('lists every page with its header title, hiding the header on the map, drive mode and the light hunt', async () => {
    await render(<RootLayout />);
    expect(mockScreen.mock.calls.map(([props]) => props)).toEqual([
      { name: 'index', options: { headerShown: false, title: 'Lit & Found' } },
      { name: 'd/[slug]', options: { title: 'Display' } },
      { name: 'tour/[id]', options: { title: 'Lights tour' } },
      { name: 'u/[handle]', options: { title: 'Profile' } },
      { name: '[state]/[city]', options: { title: 'Christmas lights' } },
      { name: 'me', options: { title: 'Profile' } },
      { name: 'add', options: { title: 'Add a display' } },
      { name: 'login', options: { title: 'Sign in' } },
      { name: 'admin', options: { title: 'Moderation' } },
      { name: 'about', options: { title: 'About and rules' } },
      { name: 'drive', options: { headerShown: false, title: 'Drive mode' } },
      { name: 'hunt', options: { headerShown: false, title: 'Light hunt' } },
      { name: '+not-found', options: { title: 'Page not found' } },
    ]);
  });

  it('keeps the usual back arrow, on night colors, when there is a page to go back to', async () => {
    await render(<RootLayout />);
    expect(mockStack).toHaveBeenCalledTimes(1);
    expect(mockStack).toHaveBeenCalledWith({ screenOptions: PLAIN_HEADER });
  });

  it('offers the map in place of the back arrow when a page was opened from a shared link', async () => {
    mockCanGoBack.mockReturnValue(false);
    await render(<RootLayout />);
    const { screenOptions } = mockStack.mock.calls[0][0] as { screenOptions: { headerLeft: ComponentType } };
    expect(screenOptions).toEqual({ ...PLAIN_HEADER, headerLeft: expect.any(Function), headerTitleContainerStyle: { flexShrink: 1 } });

    const HeaderLeft = screenOptions.headerLeft;
    const { container } = await render(<HeaderLeft />);
    expect(container.textContent).toBe('‹ Map');
    expect(mockLink).toHaveBeenCalledTimes(1);
    const { style, ...link } = mockLink.mock.calls[0][0];
    expect(link).toEqual({ href: '/', accessibilityLabel: 'Back to the map' });
    expect(style).toEqual([s.text, { paddingLeft: 16, paddingRight: 16, paddingVertical: 12, minHeight: 44 }]);
    expect(StyleSheet.flatten(style)).toEqual({ color: c.text, fontSize: 15, lineHeight: 21, paddingLeft: 16, paddingRight: 16, paddingVertical: 12, minHeight: 44 });
  });

  it('starts error reporting, sign-in links and, on the web, the offline shell, once', async () => {
    const { rerender } = await render(<RootLayout />);
    await rerender(<RootLayout />);
    expect(mockInstall).toHaveBeenCalledTimes(1);
    expect(mockInstall).toHaveBeenCalledWith();
    expect(mockRegister).toHaveBeenCalledTimes(1);
    expect(mockRegister).toHaveBeenCalledWith();
    expect(mockSignInLinks).toHaveBeenCalledTimes(2);
    expect(mockSignInLinks).toHaveBeenCalledWith();
  });

  it('opens the page a tapped alert names, and stops listening when the app closes', async () => {
    const { rerender, unmount } = await render(<RootLayout />);
    await rerender(<RootLayout />);
    expect(mockOnAlertTap).toHaveBeenCalledTimes(1);
    const open = mockOnAlertTap.mock.calls[0][0] as (url: string) => void;
    expect(mockPush).not.toHaveBeenCalled();
    open('/d/candy-cane-lane');
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/d/candy-cane-lane');
    expect(mockStopAlerts).not.toHaveBeenCalled();
    unmount();
    expect(mockStopAlerts).toHaveBeenCalledTimes(1);
  });
});

describe('the app frame in the phone apps', () => {
  it('still reports errors but has no offline shell to start', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await render(<RootLayout />);
    expect(mockInstall).toHaveBeenCalledTimes(1);
    expect(mockRegister).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it('puts the map link flush left, as the app header already keeps its own margin', async () => {
    jest.resetModules();
    const os = jest.requireActual('react-native-web/dist/exports/Platform').default;
    const fresh = jest.replaceProperty(os, 'OS', 'android');
    const web = jest.requireActual<typeof import('@/testing/web')>('@/testing/web');
    const Layout = jest.requireActual<{ default: ComponentType }>('@/app/_layout').default;
    mockCanGoBack.mockReturnValue(false);
    await web.render(<Layout />);
    const HeaderLeft = (mockStack.mock.calls[0][0] as { screenOptions: { headerLeft: ComponentType } }).screenOptions.headerLeft;
    await web.render(<HeaderLeft />);
    expect(mockLink.mock.calls[0][0].style[1]).toEqual({ paddingLeft: 0, paddingRight: 16, paddingVertical: 12, minHeight: 44 });
    web.cleanup();
    fresh.restore();
  });
});
