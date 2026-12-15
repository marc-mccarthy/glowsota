import { useQuery } from '@tanstack/react-query';
import { type Href, Redirect } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { loginHref } from '@/lib/next';
import { profileHref } from '@/lib/social';
import { configured, hasEmail, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { useTabTitle } from '@/lib/tabTitle';

/** "Profile" on the map: your own profile page, after sign-in when needed. */
export default function MeScreen() {
  useTabTitle('Profile');
  const session = useSession();
  const userId = hasEmail(session) ? session.user.id : null;
  const q = useQuery({
    queryKey: ['my-handle', userId],
    enabled: configured && !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('handle').eq('id', userId!).single();
      if (error) throw error;
      return data.handle as string;
    },
  });
  if (session !== undefined && !userId) return <Redirect href={loginHref('/me') as Href} />;
  if (q.data) return <Redirect href={profileHref(q.data) as Href} />;
  return (
    <View style={[s.screen, s.pad]}>
      {q.isError ? (
        <>
          <Text style={s.error} role="alert">Could not load your profile. Check your connection.</Text>
          <Button title="Try again" onPress={() => q.refetch()} />
        </>
      ) : <ActivityIndicator color={c.glow} />}
    </View>
  );
}
