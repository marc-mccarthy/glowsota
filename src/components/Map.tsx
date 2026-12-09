import { Text, View } from 'react-native';

import type { MapProps } from './Map.types';
import { s } from '@/lib/theme';

/** Native placeholder. The iPhone and Android map (MapLibre React Native) comes after the web beta. */
export default function Map(_props: MapProps) {
  return (
    <View style={[s.screen, { alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
      <Text style={s.text}>The map runs on the web for the beta. Native apps are next.</Text>
    </View>
  );
}
