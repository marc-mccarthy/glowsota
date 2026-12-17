import '@/global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, type Href, Link, router, Stack, ThemeProvider, useCanGoBack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { Crash } from '@/components/Crash';
import { onAlertTap } from '@/lib/pushDevice';
import { registerServiceWorker } from '@/lib/pwa';
import { useSignInLinks } from '@/lib/signin';
import { installErrorHandlers } from '@/lib/telemetry';
import { c, s } from '@/lib/theme';

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, primary: c.glow, background: c.bg, card: c.bg, text: c.text, border: c.line } };

// The app header already keeps 16 px from the edge; the web header does not.
const MAP_LINK_LEFT = Platform.OS === 'web' ? 16 : 0;

/** A page opened from a shared link has no history, so its header offers the map instead of a back arrow. */
function MapLink() {
  return (
    <Link href="/" accessibilityLabel="Back to the map" style={[s.text, { paddingLeft: MAP_LINK_LEFT, paddingRight: 16, paddingVertical: 12, minHeight: 44 }]}>
      ‹ Map
    </Link>
  );
}

export { Crash as ErrorBoundary };

export default function RootLayout() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } }));
  const canGoBack = useCanGoBack();
  useSignInLinks();
  useEffect(() => {
    installErrorHandlers();
    if (Platform.OS === 'web') void registerServiceWorker();
  }, []);
  useEffect(() => onAlertTap((url) => router.push(url as Href)), []);
  return (
    <QueryClientProvider client={client}>
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: c.bg },
            headerTintColor: c.text,
            contentStyle: { backgroundColor: c.bg },
            // The web header sizes its title for a 52 px back button; "‹ Map" is wider, so the title must shrink to fit.
            ...(canGoBack ? {} : { headerLeft: MapLink, headerTitleContainerStyle: { flexShrink: 1 } }),
          }}>
          <Stack.Screen name="index" options={{ headerShown: false, title: 'Lit & Found' }} />
          <Stack.Screen name="d/[slug]" options={{ title: 'Display' }} />
          <Stack.Screen name="tour/[id]" options={{ title: 'Lights tour' }} />
          <Stack.Screen name="u/[handle]" options={{ title: 'Profile' }} />
          <Stack.Screen name="[state]/[city]" options={{ title: 'Christmas lights' }} />
          <Stack.Screen name="me" options={{ title: 'Profile' }} />
          <Stack.Screen name="add" options={{ title: 'Add a display' }} />
          <Stack.Screen name="login" options={{ title: 'Sign in' }} />
          <Stack.Screen name="admin" options={{ title: 'Moderation' }} />
          <Stack.Screen name="about" options={{ title: 'About and rules' }} />
          <Stack.Screen name="drive" options={{ headerShown: false, title: 'Drive mode' }} />
          <Stack.Screen name="hunt" options={{ headerShown: false, title: 'Light hunt' }} />
          <Stack.Screen name="+not-found" options={{ title: 'Page not found' }} />
        </Stack>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
