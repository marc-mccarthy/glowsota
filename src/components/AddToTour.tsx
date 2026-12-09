import { useQueryClient } from '@tanstack/react-query';
import { type Href, Link, router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { useMyTours } from '@/components/PopularTours';
import { loginHref } from '@/lib/next';
import { hasEmail, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { addedText, addToTour, type MyTour, stopCount } from '@/lib/tours';

/** The display panel's "Add to tour": picks one of the person's saved tours. */
export function AddToTour({ displayId, returnTo }: { displayId: string; returnTo: string }) {
  const session = useSession();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<{ tour: MyTour; stop: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const userId = hasEmail(session) ? session.user.id : null;

  const mine = useMyTours(open);

  const add = async (tour: MyTour) => {
    setBusy(tour.id);
    setError(null);
    try {
      setDone({ tour, stop: await addToTour(tour.id, displayId) });
      setOpen(false);
      await Promise.all([mine.refetch(), qc.invalidateQueries({ queryKey: ['tour', tour.id] })]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 8 }}>
      <Button
        ghost
        title="Add to tour"
        label="Add to one of your tours"
        pressed={open}
        onPress={() => (userId ? setOpen((v) => !v) : router.push(loginHref(returnTo) as Href))}
      />
      {done && !open ? (
        <View style={[s.card, s.row]} role="status">
          <Text style={s.text}>{addedText(done.tour.name, done.stop)}</Text>
          <Link href={`/tour/${done.tour.id}` as Href} style={{ color: c.glow, textDecorationLine: 'underline', paddingVertical: 12 }}>Open the tour</Link>
        </View>
      ) : null}
      {open ? (
        <View style={s.card} role="group" aria-label="Your tours">
          {mine.isLoading ? <ActivityIndicator color={c.glow} /> : null}
          {mine.isError ? <Text style={s.error} role="alert">Could not load your tours. Try again.</Text> : null}
          {mine.data && !mine.data.length ? (
            <Text style={s.text}>You have no tours yet. Plan a lights route on the map and save it, then add displays to it here.</Text>
          ) : null}
          {mine.data?.map((t) => (
            <Button key={t.id} ghost title={`${t.name} · ${stopCount(t.stops.length)}`} label={`Add to ${t.name}`} busy={busy === t.id} onPress={() => add(t)} />
          ))}
          {error ? <Text style={s.error} role="alert">{error}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
