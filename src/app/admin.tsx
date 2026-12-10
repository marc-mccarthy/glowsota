import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { hasEmail, photoUrl, supabase, useSession } from '@/lib/supabase';
import { s } from '@/lib/theme';
import type { QueueItem } from '@/lib/types';

/** A claim photo from the private claims bucket, through a link that works for 10 minutes. */
function ClaimPhoto({ path }: { path: string }) {
  const url = useQuery({
    queryKey: ['claim-photo', path],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('claims').createSignedUrl(path, 600);
      if (error) throw error;
      return data.signedUrl;
    },
  });
  if (url.isError) return <Text style={s.error} role="alert">Could not load the claim photo.</Text>;
  if (!url.data) return <Text style={s.dim}>Loading the claim photo</Text>;
  return <Image source={{ uri: url.data }} accessibilityLabel="Claim photo: check it shows the code" style={{ width: 320, height: 240, borderRadius: 8 }} contentFit="contain" />;
}

export default function Admin() {
  const session = useSession();
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['admin-queue'],
    enabled: hasEmail(session),
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_queue');
      if (error) throw error;
      return data as QueueItem[];
    },
  });

  /** Runs a moderator action; photo paths it returns are deleted from the bucket. */
  async function act(fn: string, args: Record<string, unknown>, bucket = 'photos') {
    setError(null);
    const { data, error } = await supabase.rpc(fn, args);
    if (error) setError(error.message);
    else if (Array.isArray(data) && data.length > 0) {
      const removed = await supabase.storage.from(bucket).remove(data as string[]);
      if (removed.error) setError(`Photo files not deleted: ${removed.error.message}`);
    }
    await q.refetch();
  }

  if (!hasEmail(session)) return <View style={[s.screen, s.pad]}><Text style={s.text}>Sign in as a moderator.</Text></View>;
  if (q.isError) return <View style={[s.screen, s.pad]}><Text style={s.error} role="alert">{(q.error as { message?: string }).message ?? 'Moderators only'}</Text></View>;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Queue ({q.data?.length ?? 0})</Text>
      {error && <Text style={s.error} role="alert">{error}</Text>}
      {q.data?.length === 0 && <Text style={s.dim}>Nothing waiting.</Text>}
      {q.data?.map((it) => (
        <View key={`${it.kind}-${it.id}`} style={s.card}>
          <Text style={s.dim}>{it.kind.replace('_', ' ').toUpperCase()} · {it.reporter} · {new Date(it.created_at).toLocaleString()}</Text>
          <Text style={s.h2}>{it.title}</Text>
          <Text style={s.text}>{it.detail}</Text>
          {it.thumb && it.kind !== 'claim' && <Image source={{ uri: photoUrl(it.thumb) }} style={{ width: 240, height: 170, borderRadius: 8 }} contentFit="cover" />}
          {it.thumb && it.kind === 'claim' && <ClaimPhoto path={it.thumb} />}
          {it.slug && <Link href={`/d/${it.slug}`} style={[s.dim, { textDecorationLine: 'underline' }]}>Open listing</Link>}
          <View style={s.row}>
            {it.kind === 'display' && (
              <>
                <Button title="Approve" onPress={() => act('admin_set_display', { p_display: it.id, p_status: 'live' })} />
                <Button title="Reject" ghost onPress={() => act('admin_set_display', { p_display: it.id, p_status: 'removed' })} />
              </>
            )}
            {it.kind === 'photo' && (
              <>
                <Button title="Approve" onPress={() => act('admin_set_photo', { p_photo: it.id, p_state: 'approved' })} />
                <Button title="Reject" ghost onPress={() => act('admin_set_photo', { p_photo: it.id, p_state: 'rejected' })} />
              </>
            )}
            {it.kind === 'report' && (
              <>
                {it.display_id && <Button title="Remove for good" onPress={() => act('admin_set_display', { p_display: it.display_id, p_status: 'removed', p_optout: true })} />}
                {it.display_id && <Button title="Hide" ghost onPress={() => act('admin_set_display', { p_display: it.display_id, p_status: 'hidden' })} />}
                {it.display_id && <Button title="Restore" ghost onPress={() => act('admin_set_display', { p_display: it.display_id, p_status: 'live' })} />}
                <Button title="Dismiss" ghost onPress={() => act('admin_resolve_report', { p_report: Number(it.id) })} />
              </>
            )}
            {it.kind === 'claim' && (
              <>
                <Button title="Make them the owner" onPress={() => act('admin_set_claim', { p_claim: Number(it.id), p_approve: true }, 'claims')} />
                <Button title="Turn down" ghost onPress={() => act('admin_set_claim', { p_claim: Number(it.id), p_approve: false }, 'claims')} />
              </>
            )}
            {it.kind === 'claim_photo' && (
              <Button title="Delete photo" onPress={() => act('admin_clear_claim_photo', { p_claim: Number(it.id) }, 'claims')} />
            )}
            {it.kind === 'trash' && (
              <Button title="Delete files" onPress={() => act('admin_take_trash', { p_bucket: it.id }, it.id)} />
            )}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}
