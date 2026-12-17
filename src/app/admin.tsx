import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { type Href, Link } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { REASON_WORDS, reportCard } from '@/lib/queue';
import { profileHref } from '@/lib/social';
import { hasEmail, photoUrl, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import type { QueueItem } from '@/lib/types';
import { useTabTitle } from '@/lib/tabTitle';

/** A report in words: the reason, what was reported, the reporter's note and, for a person, their profile. */
function ReportText({ it }: { it: QueueItem }) {
  const card = reportCard(it.target_type ?? '', it.detail);
  return (
    <>
      <Text style={s.h2}>{REASON_WORDS[it.title] ?? it.title}</Text>
      <Text style={s.text}>{card.what}</Text>
      {card.note && <Text style={s.text}>{card.note}</Text>}
      {card.handle && (
        <Link href={profileHref(card.handle) as Href} accessibilityLabel={`Open the profile of ${card.handle}`} style={[s.dim, { textDecorationLine: 'underline', minHeight: 44, paddingVertical: 12 }]}>
          Open profile
        </Link>
      )}
    </>
  );
}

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

/** Words that hold a display or comment for review. Links are always held. */
function BlockedWords({ onError }: { onError: (message: string | null) => void }) {
  const [word, setWord] = useState('');
  const words = useQuery({
    queryKey: ['admin-words'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_words');
      if (error) throw error;
      return data as string[];
    },
  });
  async function set(term: string, blocked: boolean) {
    onError(null);
    const { error } = await supabase.rpc('admin_set_word', { p_term: term, p_blocked: blocked });
    if (error) onError(error.message);
    else if (blocked) setWord('');
    await words.refetch();
  }
  return (
    <View style={s.card}>
      <Text style={s.h2}>Blocked words</Text>
      <Text style={s.dim}>A display or comment with one of these words, or with a link, waits here for review.</Text>
      {words.isError && <Text style={s.error} role="alert">Could not load the words.</Text>}
      {words.data?.map((w) => (
        <View key={w} style={[s.row, { alignItems: 'center' }]}>
          <Text style={[s.text, { flex: 1 }]}>{w}</Text>
          <Button title="Remove" ghost label={`Remove ${w}`} onPress={() => set(w, false)} />
        </View>
      ))}
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 1, minWidth: 160 }]} placeholder="Word or phrase" placeholderTextColor={c.dim}
          maxLength={60} value={word} onChangeText={setWord} accessibilityLabel="New blocked word" />
        <Button title="Add" disabled={word.trim().length < 2} onPress={() => set(word, true)} />
      </View>
    </View>
  );
}

export default function Admin() {
  useTabTitle('Moderation');
  const session = useSession();
  const [error, setError] = useState<string | null>(null);
  const [banning, setBanning] = useState<string | null>(null);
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

  /** Bans the person behind an item on the second tap. */
  function ban(it: QueueItem) {
    const key = `${it.kind}-${it.id}`;
    if (banning !== key) return setBanning(key);
    setBanning(null);
    return act('admin_ban', { p_kind: it.kind, p_id: it.id });
  }
  const banButton = (it: QueueItem) => (
    <Button title={banning === `${it.kind}-${it.id}` ? `Tap again to ban ${it.ban_name}` : `Ban ${it.ban_name}`}
      ghost onPress={() => ban(it)} />
  );

  if (!hasEmail(session)) return <View style={[s.screen, s.pad]}><Text style={s.text}>Sign in as a moderator.</Text></View>;
  if (q.isError) return <View style={[s.screen, s.pad]}><Text style={s.error} role="alert">{(q.error as { message?: string }).message ?? 'Moderators only'}</Text></View>;

  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Queue ({q.data?.length ?? 0})</Text>
      {error && <Text style={s.error} role="alert">{error}</Text>}
      {q.data?.length === 0 && <Text style={s.dim}>Nothing waiting.</Text>}
      {q.data?.map((it) => (
        <View key={`${it.kind}-${it.id}`} style={s.card}>
          <Text style={s.dim}>{it.kind.replace('_', ' ').toUpperCase()} · {it.kind === 'report' ? `from ${it.reporter}` : it.reporter} · {new Date(it.created_at).toLocaleString()}</Text>
          {it.kind === 'report' ? <ReportText it={it} /> : (
            <>
              <Text style={s.h2}>{it.title}</Text>
              <Text style={s.text}>{it.detail}</Text>
            </>
          )}
          {it.thumb && it.kind !== 'claim' && (
            <Image
              source={{ uri: photoUrl(it.thumb) }}
              accessibilityLabel={it.kind === 'report' ? `The reported photo of ${reportCard('photo', it.detail).name ?? 'a listing'}` : `Photo waiting for review on ${it.title}`}
              style={{ width: 240, height: 170, borderRadius: 8 }}
              contentFit="cover"
            />
          )}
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
            {it.kind === 'comment' && (
              <>
                <Button title="Approve" onPress={() => act('admin_set_comment', { p_comment: it.id, p_state: 'approved' })} />
                <Button title="Remove" ghost onPress={() => act('admin_set_comment', { p_comment: it.id, p_state: 'rejected' })} />
              </>
            )}
            {it.kind === 'report' && (
              <>
                {it.target_type === 'display' && it.display_id && (
                  <>
                    {/* Only the homeowner's own request blocks the address: a spam or wrong-address removal must not. */}
                    <Button title="Remove for good" onPress={() => act('admin_set_display', { p_display: it.display_id, p_status: 'removed', p_optout: it.title === 'my_home_remove' })} />
                    <Button title="Hide" ghost onPress={() => act('admin_set_display', { p_display: it.display_id, p_status: 'hidden' })} />
                    <Button title="Restore" ghost onPress={() => act('admin_set_display', { p_display: it.display_id, p_status: 'live' })} />
                  </>
                )}
                {it.target_type === 'photo' && it.thumb && (
                  <Button title="Remove photo" onPress={() => act('admin_set_photo', { p_photo: it.target_id, p_state: 'rejected' })} />
                )}
                {it.target_type === 'tour' && it.target_id && (
                  <>
                    <Link href={`/tour/${it.target_id}`} style={[s.dim, { textDecorationLine: 'underline', minHeight: 44, paddingVertical: 12 }]}>Open tour</Link>
                    <Button title="Remove tour" onPress={() => act('admin_remove_tour', { p_tour: it.target_id })} />
                  </>
                )}
                {it.target_type === 'comment' && it.slug && (
                  <Button title="Remove comment" onPress={() => act('admin_set_comment', { p_comment: it.target_id, p_state: 'rejected' })} />
                )}
                <Button title="Dismiss" ghost onPress={() => act('admin_resolve_report', { p_report: Number(it.id) })} />
              </>
            )}
            {/* A homeowner asking for removal is no sign the poster did wrong. */}
            {['display', 'photo', 'comment', 'report'].includes(it.kind) && it.ban_name && it.title !== 'my_home_remove' && banButton(it)}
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
      <BlockedWords onError={setError} />
    </ScrollView>
  );
}
