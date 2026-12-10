import '@/global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { registerServiceWorker } from '@/lib/pwa';
import { c } from '@/lib/theme';

export default function RootLayout() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } }));
  useEffect(() => {
    if (Platform.OS === 'web') void registerServiceWorker();
  }, []);
  return (
    <QueryClientProvider client={client}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.bg },
          headerTintColor: c.text,
          contentStyle: { backgroundColor: c.bg },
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
      </Stack>
    </QueryClientProvider>
  );
}
