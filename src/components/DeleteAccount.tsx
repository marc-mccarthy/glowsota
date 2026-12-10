import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { DELETE_FAILED, deleteAccount } from '@/lib/account';
import { supabase } from '@/lib/supabase';
import { c, s } from '@/lib/theme';

/** "Delete my account" on your own profile, with one clear confirm step. */
export function DeleteAccount({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(supabase, userId);
      qc.clear();
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : DELETE_FAILED);
      setBusy(false);
    }
  };

  if (!asking) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => setAsking(true)}
        style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Delete my account</Text>
      </Pressable>
    );
  }
  return (
    <View style={[s.card, { borderColor: c.danger }]}>
      <Text role="heading" style={s.h2}>Delete your account?</Text>
      <Text style={s.text}>
        This deletes your account and everything you posted: your displays and every photo on them, your photos,
        comments, stars, check-ins, tours, saves and home. Other people’s comments on your displays go too.
        A home you own stays on the map without your name,
        and a display you posted that its owner claimed stays with them. You cannot undo this.
      </Text>
      {error && <Text style={s.error} role="alert">{error}</Text>}
      <Button title="Delete everything" danger busy={busy} busyTitle="Deleting…" onPress={confirm} />
      <Button title="Cancel" ghost disabled={busy} onPress={() => { setAsking(false); setError(null); }} />
    </View>
  );
}
