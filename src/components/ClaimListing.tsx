import { useQuery } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { ActionNote, type Note } from '@/components/ActionNote';
import { Button } from '@/components/Button';
import { claimCode, claimListing, claimState } from '@/lib/claims';
import { supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import type { DisplayDetail } from '@/lib/types';
import { uploadClaimPhoto } from '@/lib/upload';

type Props = {
  display: Pick<DisplayDetail, 'id' | 'status' | 'owner_listed' | 'owner' | 'claim' | 'claimable'>;
  /** Sends a visitor to sign in and returns true when posting needs an email account. */
  needEmail: () => boolean;
  /** Runs a write with the panel's busy state and note, then refreshes the display. */
  run: (name: string, fn: () => Promise<string | void>) => Promise<void>;
  busy: string | null;
  note: Note | null;
};

/** The claim form: a photo from the street that shows the person's code, for a moderator to check. */
function ClaimForm({ displayId, run, busy, close }: { displayId: string; run: Props['run']; busy: string | null; close: () => void }) {
  const session = useSession();
  const [note, setNote] = useState('');
  const code = useQuery({ queryKey: ['claim-code', displayId, session?.user.id], queryFn: () => claimCode(supabase, displayId) });

  const send = () =>
    run('claim', async () => {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (res.canceled) return;
      const path = await uploadClaimPhoto(displayId, session!.user.id, res.assets[0]);
      try {
        await claimListing(supabase, displayId, path, note);
      } catch (e) {
        await supabase.storage.from('claims').remove([path]);
        throw e;
      }
      close();
      return 'Claim sent. We check claims within 24 hours.';
    });

  return (
    <View style={s.card} testID="claim-form">
      <Text role="heading" style={s.h2}>Claim this listing</Text>
      <Text style={s.text}>Write this code on a sheet of paper and put it in a front window or on the door:</Text>
      {code.data ? (
        <Text accessibilityLabel={`Your code: ${code.data.split('').join(' ')}`} style={{ color: c.text, fontSize: 28, fontWeight: '700', letterSpacing: 4 }}>{code.data}</Text>
      ) : (
        <Text style={code.isError ? s.error : s.dim} role={code.isError ? 'alert' : undefined}>{code.isError ? 'Could not get your code. Try again.' : 'Getting your code'}</Text>
      )}
      <Text style={s.text}>
        Then take a photo from the street that shows the lights and the code. Only moderators see it, and it is deleted once
        they decide, usually within 24 hours. Once approved, you set the hours, switch the lights on or off each night and
        answer comments.
      </Text>
      <TextInput
        accessibilityLabel="Anything that helps us check (optional)"
        value={note}
        onChangeText={setNote}
        placeholder="Anything that helps us check (optional)"
        placeholderTextColor={c.dim}
        maxLength={500}
        multiline
        style={[s.input, { minHeight: 44 }]}
      />
      <View style={s.row}>
        <Button title="Add the photo and send" busy={busy === 'claim'} disabled={!code.data} onPress={send} />
        <Button title="Cancel" ghost onPress={close} />
      </View>
    </View>
  );
}

/** "Is this your place?": shows the person's last claim and opens the claim form. */
export function ClaimListing({ display: d, needEmail, run, busy, note }: Props) {
  const [open, setOpen] = useState(false);
  const state = claimState(d);
  // Right after sending, "Claim sent" says it; the waiting note would say the same again.
  const justSent = note?.spot === 'claim' && !note.error;
  if (!state.canClaim && !state.text) return null;

  return (
    <View>
      <View style={{ gap: 8 }}>
        {state.text && !justSent && <Text style={[s.card, s.text]}>{state.text}</Text>}
        {state.canClaim && !open && (
          <Pressable
            accessibilityRole="button"
            aria-expanded={false}
            onPress={() => !needEmail() && setOpen(true)}
            style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
            <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Is this your home or place? Claim it</Text>
          </Pressable>
        )}
        {state.canClaim && open && <ClaimForm displayId={d.id} run={run} busy={busy} close={() => setOpen(false)} />}
      </View>
      <ActionNote note={note} spot="claim" />
    </View>
  );
}
