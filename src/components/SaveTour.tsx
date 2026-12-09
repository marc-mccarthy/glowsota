import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import type { Season } from '@/lib/filters';
import { loginHref } from '@/lib/next';
import type { PlannedRoute, RouteRequest } from '@/lib/route';
import { hasEmail, useSession } from '@/lib/supabase';
import { s } from '@/lib/theme';
import { NAME_MAX, nameProblem, saveTour, suggestName } from '@/lib/tours';

type Props = { route: PlannedRoute; req: RouteRequest; season: Season; returnTo: string };

/** Names a planned route and saves it as a tour page that can be shared. */
export function SaveTour({ route, req, season, returnTo }: Props) {
  const session = useSession();
  const [name, setName] = useState(() => suggestName(route, req.minutes));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!hasEmail(session)) {
    return <Button ghost title="Sign in to save this tour" onPress={() => router.push(loginHref(returnTo) as Href)} />;
  }

  const save = async () => {
    const problem = nameProblem(name);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      const id = await saveTour(name, req.travel, season, route);
      router.push(`/tour/${id}` as Href);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 8 }} role="group" aria-label="Save as a tour">
      <Text style={[s.dim, { fontWeight: '600' }]}>Save as a tour to share</Text>
      <Text style={s.dim}>Anyone with the link can see it, and people nearby find it under popular tours. Only the stops are saved, never where you start or finish.</Text>
      <TextInput
        style={s.input}
        accessibilityLabel="Tour name"
        maxLength={NAME_MAX}
        value={name}
        onChangeText={setName}
        onSubmitEditing={save}
      />
      {error ? <Text style={s.error} role="alert">{error}</Text> : null}
      <Button ghost icon="save" title="Save tour" busy={busy} onPress={save} />
    </View>
  );
}
