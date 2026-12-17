import { Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';

import { DisplayView, useDisplay } from '@/components/DisplayView';
import { s } from '@/lib/theme';
import { useTabTitle } from '@/lib/tabTitle';

export default function DisplayScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const title = useDisplay(slug).data?.title;
  useTabTitle(title ?? 'Display');
  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={s.screen} contentContainerStyle={s.pad}>
      {title && <Stack.Screen options={{ title }} />}
      <DisplayView slug={slug} returnTo={`/d/${encodeURIComponent(slug)}`} />
    </ScrollView>
  );
}
