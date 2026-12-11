import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Switch, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { useAnnounce } from '@/lib/announce';
import { loadPush, type PushPrefs, PushRefused, savePush } from '@/lib/push';
import { pushDevice } from '@/lib/pushDevice';
import { reportError } from '@/lib/telemetry';
import { c, s } from '@/lib/theme';

const ROWS: { key: keyof PushPrefs; label: string }[] = [
  { key: 'follows', label: 'A display I follow lights up' },
  { key: 'tours', label: 'Lights come on along a tour I saved or starred' },
];

const REFUSED = 'Alerts are turned off for Lit & Found in this phone’s settings.';
const FAILED = 'Could not change your alerts. Check your connection and try again.';

/** "Alerts on this phone" on your own profile, in the apps: two switches, both off until the person turns one on. */
export function Alerts({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const key = ['push', userId];
  const q = useQuery({ queryKey: key, queryFn: () => loadPush(pushDevice) });
  const [busy, setBusy] = useState<keyof PushPrefs | null>(null);
  const [problem, setProblem] = useState<'refused' | 'failed' | null>(null);

  useAnnounce(problem === 'refused' ? REFUSED : problem === 'failed' ? FAILED : null);

  const flip = async (which: keyof PushPrefs) => {
    if (!q.data || busy) return;
    const next = { ...q.data, [which]: !q.data[which] };
    setBusy(which);
    setProblem(null);
    try {
      await savePush(next, pushDevice);
      qc.setQueryData(key, next);
    } catch (e) {
      if (!(e instanceof PushRefused)) reportError(e);
      setProblem(e instanceof PushRefused ? 'refused' : 'failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 6 }} testID="alerts">
      <Text role="heading" style={s.h2}>Alerts on this phone</Text>
      {q.isLoading && <ActivityIndicator color={c.glow} />}
      {q.isError && (
        <>
          <Text style={s.error} role="alert">Could not load your alerts. Check your connection.</Text>
          <Button title="Try again" ghost onPress={() => q.refetch()} />
        </>
      )}
      {q.data && ROWS.map((row) => (
        <Pressable
          key={row.key}
          accessibilityRole="switch"
          accessibilityLabel={row.label}
          accessibilityState={{ checked: q.data[row.key], busy: busy === row.key }}
          onPress={() => flip(row.key)}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: busy === row.key ? 0.5 : 1 }}>
          <Text style={[s.text, { flex: 1 }]}>{row.label}</Text>
          {/* The row is the control; the switch only shows its state. */}
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Switch value={q.data[row.key]} trackColor={{ false: c.line, true: c.glow }} thumbColor={c.text} />
          </View>
        </Pressable>
      ))}
      {q.data && <Text style={s.dim}>At most one alert a night for each display or tour.</Text>}
      <View role="status" accessibilityLiveRegion="polite">
        {problem === 'refused' && (
          <View style={s.card}>
            <Text style={s.text}>{REFUSED}</Text>
            <Button title="Open settings" ghost onPress={() => Linking.openSettings()} />
          </View>
        )}
        {problem === 'failed' && <Text style={s.error} role="alert">{FAILED}</Text>}
      </View>
    </View>
  );
}
