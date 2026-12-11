import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { ActionNote, type Note } from '@/components/ActionNote';
import { Button } from '@/components/Button';
import { LightsTimes } from '@/components/LightsTimes';
import { HOURS_MAX, removeMyListing, setHours, setLightsTimes, switchTonight } from '@/lib/claims';
import { shortTime, type Times } from '@/lib/nightly';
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
  const saved = useQuery({
    queryKey: ['lights-times', d.id],
    queryFn: async (): Promise<Times> => {
      const { data, error } = await supabase.from('displays').select('lights_on, lights_off').eq('id', d.id).single();
      if (error) throw error;
      return { on: shortTime(data.lights_on), off: shortTime(data.lights_off) };
    },
  });
  const [picked, setPicked] = useState<Times | null>(null);
  const times = picked ?? saved.data ?? null;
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
      <Text style={s.dim}>Tonight&apos;s routes skip your lights when they are off. Not sure counts as dusk to 10 pm.</Text>
      {times ? (
        <>
          <LightsTimes value={times} onChange={setPicked} />
          <View>
            <Button title="Save times" ghost style={{ alignSelf: 'flex-start' }} busy={busy === 'times'}
              onPress={() => run('times', () => setLightsTimes(supabase, d.id, times.on, times.off))} />
            <ActionNote note={note} spot="times" />
          </View>
        </>
      ) : saved.isError ? (
        <View style={[s.row, { flexWrap: 'nowrap' }]}>
          <Text role="alert" style={[s.error, { flexShrink: 1 }]}>Could not load your lights times.</Text>
          <Button title="Try again" ghost onPress={() => saved.refetch()} />
        </View>
      ) : null}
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
