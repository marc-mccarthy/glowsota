import AsyncStorage from '@react-native-async-storage/async-storage';
import { type Href, Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { ActionNote, type Note } from '@/components/ActionNote';
import { Button } from '@/components/Button';
import { commentNoteSpot } from '@/lib/display';
import { addComment, COMMENT_REPORTS, commentAuthor, deleteComment, profileHref, reportItem, setBlocked, threadComments } from '@/lib/social';
import { hasEmail, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import type { DisplayComment, DisplayDetail } from '@/lib/types';

type Props = {
  display: Pick<DisplayDetail, 'id' | 'status' | 'owner' | 'comments'>;
  /** Sends a visitor to sign in and returns true when posting needs an email account. */
  needEmail: () => boolean;
  /** Runs a write with the panel's busy state and note, then refreshes the display. */
  run: (name: string, fn: () => Promise<string | void>) => Promise<void>;
  busy: string | null;
  note: Note | null;
};

function TextLink({ text, label, onPress, disabled, expanded }: { text: string; label: string; onPress: () => void; disabled?: boolean; expanded?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-expanded={expanded}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: 44, minWidth: 44, justifyContent: 'center' }}>
      <Text style={[s.dim, { textDecorationLine: 'underline' }]}>{text}</Text>
    </Pressable>
  );
}

/** The display's comments: the owner's replies sit under the comment they answer. */
export function Comments({ display: d, needEmail, run, busy, note: panelNote }: Props) {
  const session = useSession();
  const me = session?.user.id;
  const shownIds = d.comments.map((cm) => cm.id);
  const note = panelNote && { ...panelNote, spot: commentNoteSpot(panelNote.spot, shownIds) };
  const [comment, setComment] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  // An armed delete disarms after a few seconds, so a later tap never deletes by surprise.
  useEffect(() => {
    if (!deleting) return;
    const timer = setTimeout(() => setDeleting(null), 4000);
    return () => clearTimeout(timer);
  }, [deleting]);

  // A comment typed before signing in waits on this device, so the sign-in round trip does not lose it.
  const draftKey = `comment-draft:${d.id}`;
  useEffect(() => {
    AsyncStorage.getItem(draftKey)
      .then((kept) => {
        if (!kept) return;
        setComment((now) => now || kept);
        return AsyncStorage.removeItem(draftKey);
      })
      .catch((e) => console.error('Could not read the kept comment', e));
  }, [draftKey]);
  const post = () =>
    run('comment', async () => {
      await addComment(d.id, me!, comment);
      setComment('');
    });
  const postOrSignIn = () => {
    if (hasEmail(session)) return post();
    AsyncStorage.setItem(draftKey, comment).catch((e) => console.error('Could not keep the comment', e));
    needEmail();
  };
  const postReply = (to: string) =>
    run(`reply-${to}`, async () => {
      await addComment(d.id, me!, reply, to);
      setReply('');
      setReplyTo(null);
    });
  const remove = (cm: DisplayComment) => {
    if (deleting !== cm.id) return setDeleting(cm.id);
    setDeleting(null);
    return run(`delete-${cm.id}`, async () => {
      await deleteComment(cm.id);
      return 'Comment deleted.';
    });
  };
  const block = (cm: DisplayComment, userId: string) =>
    run(`block-${cm.id}`, async () => {
      await setBlocked(userId, me!, true);
      return `Blocked ${commentAuthor(cm)}. You will no longer see their displays, photos, comments or tours. You can unblock them from your profile.`;
    });

  const report = (cm: DisplayComment, reason: string) =>
    run(`report-${cm.id}`, async () => {
      await reportItem('comment', cm.id, reason);
      setReporting(null);
      return 'Thanks: we review reports within 24 hours.';
    });

  const actions = (cm: DisplayComment, top: boolean) => {
    const name = commentAuthor(cm);
    const canReply = top && d.owner && !cm.by_owner && d.status === 'live';
    const canDelete = cm.mine || d.owner;
    return (
      <View>
        <View style={[s.row, { gap: 16 }]}>
          {canReply && <TextLink text="Reply" label={`Reply to ${name}`} disabled={busy !== null} onPress={() => (replyTo === cm.id ? setReplyTo(null) : setReplyTo(cm.id))} />}
          {canDelete && (
            <TextLink
              text={deleting === cm.id ? 'Tap again to delete' : 'Delete'}
              label={deleting === cm.id ? 'Tap again to delete' : `Delete the comment from ${name}`}
              disabled={busy !== null}
              onPress={() => !needEmail() && remove(cm)}
            />
          )}
          {!cm.mine && (
            <TextLink
              text="Report"
              label={`Report the comment from ${name}`}
              expanded={reporting === cm.id}
              disabled={busy !== null}
              onPress={() => !needEmail() && setReporting(reporting === cm.id ? null : cm.id)}
            />
          )}
          {cm.user_id && cm.user_id !== me && (
            <TextLink text="Block" label={`Block ${name}`} disabled={busy !== null} onPress={() => !needEmail() && block(cm, cm.user_id!)} />
          )}
        </View>
        {reporting === cm.id && (
          <View style={s.card}>
            {COMMENT_REPORTS.map((r) => <Button key={r.key} title={r.label} ghost busy={busy === `report-${cm.id}`} onPress={() => report(cm, r.key)} />)}
          </View>
        )}
        <ActionNote note={note} spot={`comment-${cm.id}`} />
      </View>
    );
  };

  const byline = (cm: DisplayComment) => (
    <View style={[s.row, { gap: 8 }]}>
      {/* The owner stays unnamed, so a name never leads to their home. */}
      {cm.by_owner || !cm.handle ? (
        <Text style={[s.dim, { color: c.text, fontWeight: '600', paddingVertical: 14, lineHeight: 16 }]}>The owner</Text>
      ) : (
        <Link href={profileHref(cm.handle) as Href} style={[s.dim, { textDecorationLine: 'underline', paddingVertical: 14, lineHeight: 16 }]}>{commentAuthor(cm)}</Link>
      )}
      <Text style={s.dim}>· {new Date(cm.created_at).toLocaleDateString()}</Text>
      {cm.pending && <Text style={s.dim}>· Waiting for review</Text>}
    </View>
  );

  return (
    <View style={{ gap: 12 }}>
      <Text style={s.h2}>Comments ({d.comments.length})</Text>
      <View>
        {d.status === 'live' && (
          <View style={s.row}>
            <TextInput style={[s.input, { flex: 1, minWidth: 200 }]} placeholder="Say something nice" placeholderTextColor={c.dim} maxLength={500} value={comment} onChangeText={setComment} accessibilityLabel="Your comment" />
            <Button title="Post" busy={busy === 'comment'} disabled={!comment.trim()} onPress={postOrSignIn} />
          </View>
        )}
        <ActionNote note={note} spot="comment" quiet={note?.spot !== panelNote?.spot} />
      </View>
      {threadComments(d.comments).map((cm) => (
        <View key={cm.id} style={s.card}>
          {byline(cm)}
          <Text style={s.text}>{cm.body}</Text>
          {actions(cm, true)}
          {replyTo === cm.id && (
            <View style={s.row}>
              <TextInput style={[s.input, { flex: 1, minWidth: 200 }]} placeholder="Your reply as the owner" placeholderTextColor={c.dim} maxLength={500} value={reply} onChangeText={setReply} accessibilityLabel="Your reply" autoFocus />
              <Button title="Reply" busy={busy === `reply-${cm.id}`} disabled={!reply.trim()} onPress={() => !needEmail() && postReply(cm.id)} />
            </View>
          )}
          {/* Outside the reply box, which closes once the reply is posted. */}
          <ActionNote note={note} spot={`reply-${cm.id}`} />
          {cm.replies.map((r) => (
            <View key={r.id} style={{ marginLeft: 12, paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: c.line, gap: 4 }}>
              {byline(r)}
              <Text style={s.text}>{r.body}</Text>
              {actions(r, false)}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
