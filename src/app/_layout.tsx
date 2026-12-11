import '@/global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Link, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { Crash } from '@/components/Crash';
import { registerServiceWorker } from '@/lib/pwa';
import { installErrorHandlers } from '@/lib/telemetry';
import { c, s } from '@/lib/theme';

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, primary: c.glow, background: c.bg, card: c.bg, text: c.text, border: c.line } };

/** A page opened from a shared link has no history, so its header offers the map instead of a back arrow. */
function MapLink() {
  return (
    <Link href="/" accessibilityLabel="Back to the map" style={[s.text, { paddingHorizontal: 16, paddingVertical: 12, minHeight: 44 }]}>
      ‹ Map
    </Link>
  );
}

export { Crash as ErrorBoundary };

export default function RootLayout() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } }));
  useEffect(() => {
    installErrorHandlers();
    if (Platform.OS === 'web') void registerServiceWorker();
  }, []);
  return (
    <QueryClientProvider client={client}>
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <Stack
          screenOptions={({ navigation }) => ({
            headerStyle: { backgroundColor: c.bg },
            headerTintColor: c.text,
            contentStyle: { backgroundColor: c.bg },
            ...(navigation.canGoBack() ? {} : { headerLeft: MapLink }),
          })}>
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
        </Stack>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
