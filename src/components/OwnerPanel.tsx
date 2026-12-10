import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { ActionNote, type Note } from '@/components/ActionNote';
import { Button } from '@/components/Button';
import { HOURS_MAX, removeMyListing, setHours, switchTonight } from '@/lib/claims';
import { supabase } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import type { DisplayDetail } from '@/lib/types';

type Props = {
  display: Pick<DisplayDetail, 'id' | 'status' | 'hours' | 'lit_state'>;
  /** Runs a write with the panel's busy state and note, then refreshes the display. */
  run: (name: string, fn: () => Promise<string | void>) => Promise<void>;
  busy: string | null;
  note: Note | null;
};

/** What the owner of a listing runs: tonight's switch, the hours and removal. */
export function OwnerPanel({ display: d, run, busy, note }: Props) {
  const [hours, setHoursText] = useState(d.hours ?? '');
  const [removing, setRemoving] = useState(false);
  const live = d.status === 'live';

  return (
    <View style={s.card} testID="owner-panel">
      <Text role="heading" style={s.h2}>Your listing</Text>
      {live && (
        <>
          <Text style={s.dim}>Tonight</Text>
          <View>
            <View style={[s.row, { flexWrap: 'nowrap' }]}>
              <Button title="On tonight" label="Lights on tonight" ghost pressed={d.lit_state === 'lit'} style={{ flex: 1 }} busy={busy === 'on'}
                onPress={() => run('on', () => switchTonight(supabase, d.id, true))} />
              <Button title="Off tonight" label="Lights off tonight" ghost pressed={d.lit_state === 'dark'} style={{ flex: 1 }} busy={busy === 'off'}
                onPress={() => run('off', () => switchTonight(supabase, d.id, false))} />
            </View>
            <ActionNote note={note} spot="tonight" />
          </View>
        </>
      )}
      <Text nativeID="owner-hours" style={s.dim}>Hours</Text>
      <TextInput
        aria-labelledby="owner-hours"
        accessibilityLabel="Hours"
        value={hours}
        onChangeText={setHoursText}
        placeholder="For example: 5 to 10 pm nightly"
        placeholderTextColor={c.dim}
        maxLength={HOURS_MAX}
        style={[s.input, { minHeight: 44 }]}
      />
      <View>
        <Button title="Save hours" ghost style={{ alignSelf: 'flex-start' }} busy={busy === 'hours'}
          onPress={() => run('hours', () => setHours(supabase, d.id, hours))} />
        <ActionNote note={note} spot="hours" />
      </View>
      {!removing ? (
        <Pressable accessibilityRole="button" onPress={() => setRemoving(true)} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={[s.dim, { textDecorationLine: 'underline' }]}>Remove my listing</Text>
        </Pressable>
      ) : (
        <View style={{ gap: 8 }}>
          <Text style={s.text}>This takes it off the map now. A moderator then removes it for good, with its photos, within 24 hours.</Text>
          <View style={s.row}>
            <Button title="Remove it" busy={busy === 'remove'} onPress={() => run('remove', () => removeMyListing(supabase, d.id))} />
            <Button title="Keep it" ghost onPress={() => setRemoving(false)} />
          </View>
        </View>
      )}
    </View>
  );
}
