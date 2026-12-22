import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, type ReactElement } from 'react';
import { type StyleProp, Text, type TextStyle, View, type ViewStyle } from 'react-native';

import type { Note } from '@/components/ActionNote';
import { Button } from '@/components/Button';
import { Comments } from '@/components/Comments';
import { addComment, deleteComment, reportItem, setBlocked } from '@/lib/social';
import { useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import type { DisplayComment, DisplayDetail } from '@/lib/types';
import { cleanup, press, render, settle, type } from '@/testing/web';

jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ useSession: jest.fn(), hasEmail: jest.requireActual('@/lib/supabase').hasEmail }));
jest.mock('@/lib/social', () => ({ ...jest.requireActual('@/lib/social'), addComment: jest.fn(), deleteComment: jest.fn(), reportItem: jest.fn(), setBlocked: jest.fn() }));

const storage = AsyncStorage as unknown as { getItem: jest.Mock; setItem: jest.Mock; removeItem: jest.Mock };
const session = useSession as jest.Mock;
const EMAIL = { user: { id: 'me', is_anonymous: false } };
const ANONYMOUS = { user: { id: 'guest', is_anonymous: true } };

const comment = (over: Partial<DisplayComment>): DisplayComment => ({
  id: 'c1', body: 'Lovely lights', created_at: '2026-12-20T18:00:00Z', handle: 'sam', user_id: 'u1', reply_to: null, mine: false, by_owner: false, ...over,
});
const SAM = comment({});
const PAT = comment({ id: 'c3', body: 'So bright', handle: 'pat', user_id: 'u3', created_at: '2026-12-19T18:00:00Z' });
const OWNER_REPLY = comment({ id: 'c2', body: 'Thank you', handle: null, user_id: null, reply_to: 'c1', by_owner: true, created_at: '2026-12-20T19:00:00Z' });
const LINK = 'min-height: 44px; min-width: 44px; justify-content: center;';

type Display = Pick<DisplayDetail, 'id' | 'status' | 'owner' | 'comments'>;
type Over = { display?: Partial<Display>; busy?: string | null; note?: Note | null; needsEmail?: boolean };

async function draw(over: Over = {}) {
  const outcomes: unknown[] = [];
  const run = jest.fn(async (_name: string, fn: () => Promise<string | void>) => void outcomes.push(await fn()));
  const needEmail = jest.fn(() => over.needsEmail ?? false);
  const ui = (more: Over = {}) => {
    const now = { ...over, ...more };
    const display = { id: 'd1', status: 'live', owner: false, comments: [SAM], ...over.display, ...more.display } as Display;
    return <Comments display={display} needEmail={needEmail} run={run} busy={now.busy ?? null} note={now.note ?? null} />;
  };
  const view = await render(ui());
  const root = view.container.firstElementChild as HTMLElement;
  const named = (label: string) => root.querySelector(`[aria-label="${label}"]`) as HTMLElement | null;
  return {
    ...view, root, named, run, needEmail, outcomes,
    again: (more: Over) => view.rerender(ui(more)),
    postArea: () => root.children[1] as HTMLElement,
    cards: () => [...root.children].slice(2) as HTMLElement[],
    input: () => named('Your comment') as HTMLInputElement,
    post: () => named('Your comment')!.nextElementSibling as HTMLElement,
    replyInput: () => named('Your reply') as HTMLInputElement | null,
  };
}

const look = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-') && !name.startsWith('r-cursor-')).sort();

/** Whether the element is drawn exactly as a plain element with this style would be. */
async function expectStyle(el: Element, style: StyleProp<ViewStyle & TextStyle>, text = false) {
  const { container } = await render(text ? <Text style={style}>x</Text> : <View style={style} />);
  const probe = container.firstElementChild!;
  expect(look(el)).toEqual(look(probe));
  expect(el.getAttribute('style')).toBe(probe.getAttribute('style'));
}

async function expectButton(el: Element, same: ReactElement) {
  const { container } = await render(same);
  expect(el.outerHTML).toBe(container.innerHTML);
}

const statusText = (box: Element) => box.querySelector('[role="status"]')!.textContent;

beforeEach(() => {
  jest.clearAllMocks();
  session.mockReturnValue(EMAIL);
  storage.getItem.mockResolvedValue(null);
  storage.setItem.mockResolvedValue(undefined);
  storage.removeItem.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Comments', () => {
  describe('the list', () => {
    it('counts the comments in its heading', async () => {
      const { root } = await draw({ display: { comments: [SAM, OWNER_REPLY, PAT] } });
      expect(root.getAttribute('style')).toBe('gap: 12px;');
      const heading = root.firstElementChild!;
      expect(heading.textContent).toBe('Comments (3)');
      await expectStyle(heading, s.h2, true);
    });

    it('says there are none yet and still offers the box', async () => {
      const { root, cards, input } = await draw({ display: { comments: [] } });
      expect(root.firstElementChild!.textContent).toBe('Comments (0)');
      expect(cards()).toHaveLength(0);
      expect(input()).not.toBeNull();
    });

    it('shows each comment in a card with a link to its writer, the date and the words', async () => {
      const { cards } = await draw({ display: { comments: [SAM, PAT] } });
      expect(cards()).toHaveLength(2);
      const [card] = cards();
      await expectStyle(card, s.card);
      const byline = card.children[0];
      await expectStyle(byline, [s.row, { gap: 8 }]);
      const who = byline.children[0];
      expect(who.tagName).toBe('A');
      expect(who.getAttribute('href')).toBe('/u/sam');
      expect(who.textContent).toBe('sam');
      await expectStyle(who, [s.dim, { textDecorationLine: 'underline', paddingVertical: 14, lineHeight: 16 }], true);
      expect(byline.children).toHaveLength(2);
      expect(byline.children[1].textContent).toBe('· 12/20/2026');
      await expectStyle(byline.children[1], s.dim, true);
      expect(card.children[1].textContent).toBe('Lovely lights');
      await expectStyle(card.children[1], s.text, true);
      expect(cards()[1].children[0].textContent).toBe('pat· 12/19/2026');
      expect(cards()[1].children[1].textContent).toBe('So bright');
    });

    it('calls a writer with a made-up handle a neighbor, still linked to their profile', async () => {
      const { cards, named } = await draw({ display: { comments: [comment({ handle: 'user_0123456789ab' })] } });
      const who = cards()[0].children[0].children[0];
      expect(who.textContent).toBe('A neighbor');
      expect(who.getAttribute('href')).toBe('/u/user_0123456789ab');
      expect(named('Report the comment from A neighbor')).not.toBeNull();
    });

    it.each([
      ['the owner\'s comment, even with a handle', comment({ by_owner: true })],
      ['a comment without a handle', comment({ handle: null })],
    ])('never names or links %s', async (_what, cm) => {
      const { cards } = await draw({ display: { comments: [cm] } });
      const who = cards()[0].children[0].children[0];
      expect(who.tagName).toBe('DIV');
      expect(who.textContent).toBe('The owner');
      expect(cards()[0].querySelector('a')).toBeNull();
      await expectStyle(who, [s.dim, { color: c.text, fontWeight: '600', paddingVertical: 14, lineHeight: 16 }], true);
    });

    it('marks a comment that waits for review', async () => {
      const { cards } = await draw({ display: { comments: [comment({ pending: true })] } });
      const byline = cards()[0].children[0];
      expect(byline.children).toHaveLength(3);
      expect(byline.children[2].textContent).toBe('· Waiting for review');
      await expectStyle(byline.children[2], s.dim, true);
    });

    it('puts the owner\'s reply under the comment it answers, set in from the left', async () => {
      const { cards } = await draw({ display: { comments: [SAM, OWNER_REPLY] } });
      expect(cards()).toHaveLength(1);
      const reply = cards()[0].lastElementChild!;
      expect(reply.getAttribute('style')).toBe('margin-left: 12px; padding-left: 12px; border-left-width: 2px; border-left-color: rgb(39, 48, 79); gap: 4px;');
      expect(reply.children[0].textContent).toBe('The owner· 12/20/2026');
      await expectStyle(reply.children[0], [s.row, { gap: 8 }]);
      expect(reply.children[1].textContent).toBe('Thank you');
      await expectStyle(reply.children[1], s.text, true);
      expect(reply.children[2].querySelector('[aria-label="Report the comment from the owner"]')).not.toBeNull();
    });
  });

  describe('what a reader may do', () => {
    const labels = (root: Element) => [...root.querySelectorAll('[role="button"][aria-label]')].map((el) => el.getAttribute('aria-label'));

    it('lets a visitor report and block someone else\'s comment, nothing more', async () => {
      const { root, named, cards } = await draw();
      expect(labels(cards()[0])).toEqual(['Report the comment from sam', 'Block sam']);
      const actions = cards()[0].children[2];
      await expectStyle(actions.children[0], [s.row, { gap: 16 }]);
      const report = named('Report the comment from sam')!;
      expect(report.textContent).toBe('Report');
      expect(report.getAttribute('aria-expanded')).toBe('false');
      expect(report.getAttribute('style')).toBe(LINK);
      await expectStyle(report.firstElementChild!, [s.dim, { textDecorationLine: 'underline' }], true);
      const block = named('Block sam')!;
      expect(block.textContent).toBe('Block');
      expect(block.getAttribute('aria-expanded')).toBeNull();
      expect(root.querySelectorAll('[role="button"][disabled]')).toHaveLength(1);
    });

    it('lets the writer delete their own comment, and not report or block themselves', async () => {
      const { named, cards } = await draw({ display: { comments: [comment({ mine: true, user_id: 'me' })] } });
      expect(labels(cards()[0])).toEqual(['Delete the comment from sam']);
      expect(named('Delete the comment from sam')!.textContent).toBe('Delete');
    });

    it('offers no block for a comment with no account behind it', async () => {
      const { cards } = await draw({ display: { comments: [comment({ user_id: null })] } });
      expect(labels(cards()[0])).toEqual(['Report the comment from sam']);
    });

    it('offers no block of yourself on a comment not marked as yours', async () => {
      const { cards } = await draw({ display: { comments: [comment({ user_id: 'me' })] } });
      expect(labels(cards()[0])).toEqual(['Report the comment from sam']);
    });

    it('still offers a signed-out visitor report and block', async () => {
      session.mockReturnValue(null);
      const { cards } = await draw();
      expect(labels(cards()[0])).toEqual(['Report the comment from sam', 'Block sam']);
    });

    it('lets the owner reply to, delete, report and block a visitor\'s comment', async () => {
      const { named, cards } = await draw({ display: { owner: true } });
      expect(labels(cards()[0])).toEqual(['Reply to sam', 'Delete the comment from sam', 'Report the comment from sam', 'Block sam']);
      expect(named('Reply to sam')!.textContent).toBe('Reply');
    });

    it('offers the owner no reply to their own comment', async () => {
      const { cards } = await draw({ display: { owner: true, comments: [comment({ by_owner: true, mine: true, user_id: 'me' })] } });
      expect(labels(cards()[0])).toEqual(['Delete the comment from the owner']);
    });

    it('offers no reply to a reply', async () => {
      const visitorReply = comment({ id: 'c5', reply_to: 'c1', handle: 'pat', user_id: 'u3' });
      const { cards } = await draw({ display: { owner: true, comments: [SAM, visitorReply] } });
      expect(labels(cards()[0].lastElementChild!)).toEqual(['Delete the comment from pat', 'Report the comment from pat', 'Block pat']);
    });

    it('offers no reply on a listing that is not live', async () => {
      const { cards } = await draw({ display: { owner: true, status: 'pending' } });
      expect(labels(cards()[0])).toEqual(['Delete the comment from sam', 'Report the comment from sam', 'Block sam']);
    });

    it('holds every action while something is being saved', async () => {
      const { root, again } = await draw({ display: { owner: true }, busy: 'follow' });
      const links = [...root.querySelectorAll('[role="button"][aria-label]')];
      expect(links).toHaveLength(4);
      for (const link of links) expect(link.hasAttribute('disabled')).toBe(true);
      await again({ busy: null });
      for (const link of links) expect(link.hasAttribute('disabled')).toBe(false);
    });
  });

  describe('posting', () => {
    it('offers a box and a Post button that waits for some words', async () => {
      const { postArea, input, post } = await draw();
      const row = postArea().firstElementChild!;
      await expectStyle(row, s.row);
      expect(row.children).toHaveLength(2);
      expect(input().tagName).toBe('INPUT');
      expect(input().getAttribute('placeholder')).toBe('Say something nice');
      expect(input().getAttribute('maxlength')).toBe('500');
      expect(input().value).toBe('');
      expect(input().style.getPropertyValue('--placeholderTextColor')).toBe(c.dim);
      expect(input().style.flex).toBe('1 1 0%');
      expect(input().style.minWidth).toBe('200px');
      const { container } = await render(<Text style={s.input}>x</Text>);
      expect(look(input()).filter((name) => !name.startsWith('r-placeholderTextColor-'))).toEqual(look(container.firstElementChild!));
      await expectButton(post(), <Button title="Post" busy={false} disabled />);
      await type(input(), '   ');
      expect(post().hasAttribute('disabled')).toBe(true);
      await type(input(), ' Nice ');
      expect(post().hasAttribute('disabled')).toBe(false);
      expect(post().style.opacity).toBe('');
    });

    it('has no box on a listing that is not live, but keeps the place for a message', async () => {
      const { postArea, named } = await draw({ display: { status: 'hidden' }, note: { text: 'Comment deleted.', spot: 'comment', error: false } });
      expect(named('Your comment')).toBeNull();
      expect(postArea().children).toHaveLength(1);
      expect(statusText(postArea())).toBe('Comment deleted.');
    });

    it('posts the comment for an email account and empties the box', async () => {
      const { input, post, run, needEmail, outcomes } = await draw();
      await type(input(), 'So pretty');
      await press(post());
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith('comment', expect.any(Function));
      expect(addComment).toHaveBeenCalledTimes(1);
      expect(addComment).toHaveBeenCalledWith('d1', 'me', 'So pretty');
      expect(outcomes).toEqual([undefined]);
      expect(input().value).toBe('');
      expect(needEmail).not.toHaveBeenCalled();
      expect(storage.setItem).not.toHaveBeenCalled();
    });

    it('keeps the words in the box when posting fails', async () => {
      (addComment as jest.Mock).mockRejectedValueOnce(new Error('You can post 30 comments an hour. Try again later.'));
      const { input, post, run } = await draw();
      run.mockImplementation(async (_name, fn) => void (await fn().catch(() => {})));
      await type(input(), 'So pretty');
      await press(post());
      expect(input().value).toBe('So pretty');
    });

    it.each([
      ['a guest account', ANONYMOUS],
      ['a signed-out visitor', null],
    ])('keeps the comment on the device and sends %s to sign in', async (_who, state) => {
      session.mockReturnValue(state);
      const { input, post, run, needEmail } = await draw();
      await type(input(), 'So pretty');
      await press(post());
      expect(storage.setItem).toHaveBeenCalledTimes(1);
      expect(storage.setItem).toHaveBeenCalledWith('comment-draft:d1', 'So pretty');
      expect(needEmail).toHaveBeenCalledTimes(1);
      expect(run).not.toHaveBeenCalled();
      expect(addComment).not.toHaveBeenCalled();
      expect(input().value).toBe('So pretty');
    });

    it('still sends the visitor to sign in when the device cannot keep the comment, and logs why', async () => {
      const log = jest.spyOn(console, 'error').mockImplementation(() => {});
      const failure = new Error('disk full');
      storage.setItem.mockRejectedValue(failure);
      session.mockReturnValue(null);
      const { input, post, needEmail } = await draw();
      await type(input(), 'So pretty');
      await press(post());
      expect(needEmail).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith('Could not keep the comment', failure);
    });

    it('shows Post as busy while the comment is sent, and not for other work', async () => {
      const { post, again } = await draw({ busy: 'comment' });
      expect(post().getAttribute('aria-busy')).toBe('true');
      await again({ busy: 'follow' });
      expect(post().getAttribute('aria-busy')).toBe('false');
    });
  });

  describe('a comment kept from before signing in', () => {
    it('comes back into the box once and is removed from the device', async () => {
      storage.getItem.mockResolvedValue('Typed before sign-in');
      const { input } = await draw();
      expect(storage.getItem).toHaveBeenCalledTimes(1);
      expect(storage.getItem).toHaveBeenCalledWith('comment-draft:d1');
      expect(input().value).toBe('Typed before sign-in');
      expect(storage.removeItem).toHaveBeenCalledTimes(1);
      expect(storage.removeItem).toHaveBeenCalledWith('comment-draft:d1');
    });

    it('leaves the box and the device alone when nothing was kept', async () => {
      const log = jest.spyOn(console, 'error').mockImplementation(() => {});
      const { input } = await draw();
      expect(input().value).toBe('');
      expect(storage.removeItem).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    });

    it('does not replace words typed while the device was answering', async () => {
      let answer: (kept: string) => void = () => {};
      storage.getItem.mockReturnValue(new Promise<string>((done) => (answer = done)));
      const { input } = await draw();
      await type(input(), 'Typed now');
      await act(async () => answer('Typed before'));
      expect(input().value).toBe('Typed now');
      expect(storage.removeItem).toHaveBeenCalledWith('comment-draft:d1');
    });

    it('looks again for the display now shown', async () => {
      const { again } = await draw();
      await again({ display: { id: 'd1' } });
      expect(storage.getItem).toHaveBeenCalledTimes(1);
      await again({ display: { id: 'd2' } });
      expect(storage.getItem).toHaveBeenCalledTimes(2);
      expect(storage.getItem).toHaveBeenLastCalledWith('comment-draft:d2');
    });

    it.each([
      ['read', () => storage.getItem.mockRejectedValue(new Error('no storage'))],
      ['removed', () => (storage.getItem.mockResolvedValue('Kept'), storage.removeItem.mockRejectedValue(new Error('no storage')))],
    ])('logs why when it cannot be %s', async (_what, arrange) => {
      const log = jest.spyOn(console, 'error').mockImplementation(() => {});
      arrange();
      await draw();
      await settle();
      expect(log).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith('Could not read the kept comment', new Error('no storage'));
    });
  });

  describe('the owner\'s reply', () => {
    const owned = (more: Over = {}) => draw({ ...more, display: { owner: true, comments: [SAM, PAT], ...more.display } });

    it('opens a focused reply box under the comment, and closes it again', async () => {
      const { named, replyInput, cards } = await owned();
      expect(replyInput()).toBeNull();
      expect(cards()[0].children).toHaveLength(4);
      await press(named('Reply to sam')!);
      const input = replyInput()!;
      expect(input.getAttribute('placeholder')).toBe('Your reply as the owner');
      expect(input.getAttribute('maxlength')).toBe('500');
      expect(input.style.getPropertyValue('--placeholderTextColor')).toBe(c.dim);
      expect(input.style.flex).toBe('1 1 0%');
      expect(input.style.minWidth).toBe('200px');
      expect(look(input)).toEqual(look(named('Your comment')!));
      expect(document.activeElement).toBe(input);
      const row = input.parentElement!;
      expect(row).toBe(cards()[0].children[3]);
      await expectStyle(row, s.row);
      await expectButton(input.nextElementSibling!, <Button title="Reply" busy={false} disabled />);
      await type(input, '  ');
      expect(input.nextElementSibling!.hasAttribute('disabled')).toBe(true);
      await type(input, 'Thanks!');
      expect(input.nextElementSibling!.hasAttribute('disabled')).toBe(false);
      await press(named('Reply to sam')!);
      expect(replyInput()).toBeNull();
    });

    it('moves the reply box to the comment last chosen', async () => {
      const { named, replyInput, cards } = await owned();
      await press(named('Reply to sam')!);
      await press(named('Reply to pat')!);
      expect(replyInput()!.parentElement!.parentElement).toBe(cards()[1]);
      expect(cards()[0].querySelector('[aria-label="Your reply"]')).toBeNull();
    });

    it('posts the reply to that comment, then empties and closes the box', async () => {
      const { named, replyInput, run, outcomes, needEmail } = await owned();
      await press(named('Reply to sam')!);
      await type(replyInput()!, 'Thanks, Sam');
      await press(replyInput()!.nextElementSibling!);
      expect(needEmail).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith('reply-c1', expect.any(Function));
      expect(addComment).toHaveBeenCalledWith('d1', 'me', 'Thanks, Sam', 'c1');
      expect(outcomes).toEqual([undefined]);
      expect(replyInput()).toBeNull();
      await press(named('Reply to sam')!);
      expect(replyInput()!.value).toBe('');
    });

    it('sends nothing when the owner must sign in with email first', async () => {
      const { named, replyInput, run } = await owned({ needsEmail: true });
      await press(named('Reply to sam')!);
      await type(replyInput()!, 'Thanks, Sam');
      await press(replyInput()!.nextElementSibling!);
      expect(run).not.toHaveBeenCalled();
      expect(replyInput()!.value).toBe('Thanks, Sam');
    });

    it('shows the reply button as busy only for the comment being answered', async () => {
      const { named, replyInput, again } = await owned();
      await press(named('Reply to sam')!);
      await again({ busy: 'reply-c1' });
      expect(replyInput()!.nextElementSibling!.getAttribute('aria-busy')).toBe('true');
      await again({ busy: 'reply-c3' });
      expect(replyInput()!.nextElementSibling!.getAttribute('aria-busy')).toBe('false');
    });
  });

  describe('deleting', () => {
    const mine = (more: Over = {}) => draw({ ...more, display: { comments: [comment({ mine: true }), comment({ id: 'c3', handle: 'pat', mine: true })] } });

    it('asks for a second tap, then deletes the comment', async () => {
      const { named, run, outcomes, needEmail } = await mine();
      await press(named('Delete the comment from sam')!);
      expect(run).not.toHaveBeenCalled();
      expect(needEmail).toHaveBeenCalledTimes(1);
      const armed = named('Tap again to delete')!;
      expect(armed.textContent).toBe('Tap again to delete');
      expect(named('Delete the comment from sam')).toBeNull();
      expect(named('Delete the comment from pat')!.textContent).toBe('Delete');
      await press(armed);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith('delete-c1', expect.any(Function));
      expect(deleteComment).toHaveBeenCalledTimes(1);
      expect(deleteComment).toHaveBeenCalledWith('c1');
      expect(outcomes).toEqual(['Comment deleted.']);
      expect(named('Tap again to delete')).toBeNull();
      expect(named('Delete the comment from sam')!.textContent).toBe('Delete');
    });

    it('arms only the comment last tapped', async () => {
      const { named, run, root } = await mine();
      await press(named('Delete the comment from sam')!);
      await press(named('Delete the comment from pat')!);
      expect(run).not.toHaveBeenCalled();
      expect(root.querySelectorAll('[aria-label="Tap again to delete"]')).toHaveLength(1);
      expect(named('Delete the comment from sam')).not.toBeNull();
      expect(named('Delete the comment from pat')).toBeNull();
    });

    it('does nothing when the visitor must sign in with email first', async () => {
      const { named, run } = await mine({ needsEmail: true });
      await press(named('Delete the comment from sam')!);
      expect(named('Tap again to delete')).toBeNull();
      expect(run).not.toHaveBeenCalled();
    });

    it('disarms after 4 seconds, counted from the last tap', async () => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate'] });
      const { named, run } = await mine();
      const idle = jest.getTimerCount();
      await press(named('Delete the comment from sam')!);
      expect(jest.getTimerCount()).toBe(idle + 1);
      await act(async () => jest.advanceTimersByTime(3000));
      await press(named('Delete the comment from pat')!);
      expect(jest.getTimerCount()).toBe(idle + 1);
      await act(async () => jest.advanceTimersByTime(3999));
      expect(named('Delete the comment from pat')).toBeNull();
      expect(named('Tap again to delete')).not.toBeNull();
      await act(async () => jest.advanceTimersByTime(1));
      expect(named('Tap again to delete')).toBeNull();
      expect(jest.getTimerCount()).toBe(idle);
      await press(named('Delete the comment from pat')!);
      expect(run).not.toHaveBeenCalled();
      expect(named('Tap again to delete')).not.toBeNull();
    });

    it('sets no timer until a delete is armed, and drops it when the list goes away', async () => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate'] });
      const before = jest.getTimerCount();
      const { named, unmount } = await mine();
      expect(jest.getTimerCount()).toBe(before);
      await press(named('Delete the comment from sam')!);
      expect(jest.getTimerCount()).toBe(before + 1);
      unmount();
      expect(jest.getTimerCount()).toBe(before);
    });
  });

  describe('reporting', () => {
    const two = (more: Over = {}) => draw({ ...more, display: { comments: [SAM, PAT] } });

    it('opens the reasons under the comment and closes them again', async () => {
      const { named, cards } = await two();
      const report = named('Report the comment from sam')!;
      const actions = cards()[0].children[2];
      expect(actions.children).toHaveLength(2);
      await press(report);
      expect(report.getAttribute('aria-expanded')).toBe('true');
      expect(named('Report the comment from pat')!.getAttribute('aria-expanded')).toBe('false');
      expect(actions.children).toHaveLength(3);
      const panel = actions.children[1];
      await expectStyle(panel, s.card);
      expect([...panel.children].map((el) => el.textContent)).toEqual(['Offensive', 'Spam', 'Safety concern']);
      for (const [i, title] of ['Offensive', 'Spam', 'Safety concern'].entries()) await expectButton(panel.children[i], <Button title={title} ghost busy={false} />);
      await press(report);
      expect(report.getAttribute('aria-expanded')).toBe('false');
      expect(actions.children).toHaveLength(2);
    });

    it('moves the reasons to the comment last chosen', async () => {
      const { named, cards } = await two();
      await press(named('Report the comment from sam')!);
      await press(named('Report the comment from pat')!);
      expect(named('Report the comment from sam')!.getAttribute('aria-expanded')).toBe('false');
      expect(named('Report the comment from pat')!.getAttribute('aria-expanded')).toBe('true');
      expect(cards()[0].children[2].children).toHaveLength(2);
      expect(cards()[1].children[2].children).toHaveLength(3);
    });

    it.each([
      [0, 'offensive'],
      [1, 'spam'],
      [2, 'safety'],
    ])('sends the report with reason %i as %s, thanks the reader and closes the reasons', async (at, reason) => {
      const { named, cards, run, outcomes } = await two();
      await press(named('Report the comment from sam')!);
      await press(cards()[0].children[2].children[1].children[at]);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith('report-c1', expect.any(Function));
      expect(reportItem).toHaveBeenCalledTimes(1);
      expect(reportItem).toHaveBeenCalledWith('comment', 'c1', reason);
      expect(outcomes).toEqual(['Thanks: we review reports within 24 hours.']);
      expect(named('Report the comment from sam')!.getAttribute('aria-expanded')).toBe('false');
      expect(cards()[0].children[2].children).toHaveLength(2);
    });

    it('shows the reasons as busy only for the comment being reported', async () => {
      const { named, cards, again } = await two();
      await press(named('Report the comment from sam')!);
      const reasons = () => [...cards()[0].children[2].children[1].children];
      await again({ busy: 'report-c1' });
      expect(reasons().map((el) => el.getAttribute('aria-busy'))).toEqual(['true', 'true', 'true']);
      await again({ busy: 'report-c3' });
      expect(reasons().map((el) => el.getAttribute('aria-busy'))).toEqual(['false', 'false', 'false']);
    });

    it('does not open the reasons when the visitor must sign in with email first', async () => {
      const { named, needEmail } = await two({ needsEmail: true });
      await press(named('Report the comment from sam')!);
      expect(needEmail).toHaveBeenCalledTimes(1);
      expect(named('Report the comment from sam')!.getAttribute('aria-expanded')).toBe('false');
    });
  });

  describe('blocking', () => {
    it('blocks the writer and says what that hides', async () => {
      const { named, run, outcomes, needEmail } = await draw();
      await press(named('Block sam')!);
      expect(needEmail).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith('block-c1', expect.any(Function));
      expect(setBlocked).toHaveBeenCalledTimes(1);
      expect(setBlocked).toHaveBeenCalledWith('u1', 'me', true);
      expect(outcomes).toEqual(['Blocked sam. You will no longer see their displays, photos, comments or tours. You can unblock them from your profile.']);
    });

    it('does nothing when the visitor must sign in with email first', async () => {
      const { named, run } = await draw({ needsEmail: true });
      await press(named('Block sam')!);
      expect(run).not.toHaveBeenCalled();
      expect(setBlocked).not.toHaveBeenCalled();
    });
  });

  describe('messages', () => {
    const noteAt = (spot: Note['spot'], error = false): Note => ({ text: 'It worked.', spot, error });
    const threaded = (note: Note | null) => draw({ note, display: { comments: [SAM, OWNER_REPLY, PAT] } });
    const texts = (root: Element) => [...root.querySelectorAll('[role="status"]')].map((el) => el.textContent);

    it('shows nothing without a message', async () => {
      const { root } = await threaded(null);
      expect(texts(root)).toEqual(['', '', '', '', '', '']);
      expect(root.textContent).not.toContain('It worked.');
    });

    it('reads a posting message out under the Post row', async () => {
      const { root, postArea } = await threaded(noteAt('comment'));
      expect(texts(root)).toEqual(['It worked.', '', '', '', '', '']);
      expect(postArea().lastElementChild!.children).toHaveLength(1);
    });

    it('shows a message about a comment under that comment\'s actions', async () => {
      const { root, cards } = await threaded(noteAt('comment-c1'));
      expect(texts(root)).toEqual(['', 'It worked.', '', '', '', '']);
      expect(statusText(cards()[0].children[2].lastElementChild!)).toBe('It worked.');
    });

    it('shows a message about a reply under the reply\'s actions', async () => {
      const { root, cards } = await threaded(noteAt('comment-c2'));
      expect(texts(root)).toEqual(['', '', '', 'It worked.', '', '']);
      expect(statusText(cards()[0].lastElementChild!.children[2])).toBe('It worked.');
    });

    it('shows a posted reply\'s message under the comment it answers, outside the reply box', async () => {
      const { root, cards } = await threaded(noteAt('reply-c1'));
      expect(texts(root)).toEqual(['', '', 'It worked.', '', '', '']);
      expect(statusText(cards()[0].children[3])).toBe('It worked.');
    });

    it('shows a failure at a comment as an alert', async () => {
      const { root, cards } = await threaded(noteAt('comment-c3', true));
      const alert = root.querySelector('[role="alert"]')!;
      expect(alert.textContent).toBe('It worked.');
      expect(cards()[1].children[2].contains(alert)).toBe(true);
    });

    it.each(['comment-gone', 'reply-gone'] as const)('shows a message about a comment that is gone (%s) under the Post row, without reading it out again', async (spot) => {
      const { root, postArea } = await threaded(noteAt(spot));
      expect(texts(root)).toEqual(['', '', '', '', '', '']);
      const box = postArea().lastElementChild!;
      expect(box.children).toHaveLength(2);
      expect(box.children[1].textContent).toBe('It worked.');
    });

    it('leaves a message for another part of the panel alone', async () => {
      const { root } = await threaded(noteAt('photo'));
      expect(root.textContent).not.toContain('It worked.');
    });
  });
});
