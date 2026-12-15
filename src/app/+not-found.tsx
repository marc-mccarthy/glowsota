import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { s } from '@/lib/theme';

export default function NotFound() {
  return (
    <View style={[s.screen, s.pad]}>
      <Text style={s.text}>This page is not on Lit & Found. The link may be old or mistyped.</Text>
      <Button title="Back to the map" onPress={() => router.replace('/')} />
    </View>
  );
}
