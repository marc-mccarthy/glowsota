import { type ErrorBoundaryProps, router } from 'expo-router';
import { useEffect } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { reportError } from '@/lib/telemetry';
import { c, s } from '@/lib/theme';

/** A screen that crashed: it is reported, and the family can try again or go back to the map instead of a blank page. */
export function Crash({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => reportError(error), [error]);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 16 }} testID="crash">
      <Text role="heading" style={[s.text, { fontSize: 20, fontWeight: '700', textAlign: 'center' }]}>
        Something went wrong
      </Text>
      <Text style={[s.text, { textAlign: 'center' }]}>Sorry, this screen stopped working. Try again, or go back to the map.</Text>
      <Button title="Try again" onPress={() => void retry()} />
      <Button ghost title="Back to the map" onPress={() => router.replace('/')} />
    </View>
  );
}
