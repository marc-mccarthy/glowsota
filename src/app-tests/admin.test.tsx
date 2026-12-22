import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import Admin from '@/app/admin';
import { supabase, useSession } from '@/lib/supabase';
import { useTabTitle } from '@/lib/tabTitle';
import { c, s } from '@/lib/theme';
import type { QueueItem } from '@/lib/types';
import { cleanup, press, render, type } from '@/testing/web';

// The stand-in passes every press on, disabled or not, and shows the props it was given.
jest.mock('@/components/Button', () => {
  const { createElement } = jest.requireActual('react');
  return {
    Button: ({ onPress, ...props }: { onPress?: () => void; title: string }) =>
      createElement('button', { 'data-button': props.title, 'data-props': JSON.stringify(props), onClick: onPress }, props.title),
  };
});
jest.mock('expo-image', () => {
  const { createElement } = jest.requireActual('react');
  const sheet = jest.requireActual('react-native-web/dist/exports/StyleSheet').default;
  return {
    Image: ({ style, ...props }: { style: unknown }) => createElement('img', { 'data-image': '', 'data-props': JSON.stringify({ ...props, style: sheet.flatten(style) }) }),
  };
});
jest.mock('expo-router', () => {
  const { createElement } = jest.requireActual('react');
  const sheet = jest.requireActual('react-native-web/dist/exports/StyleSheet').default;
  return {
    Link: ({ href, style, accessibilityLabel, children }: { href: string; style: unknown; accessibilityLabel?: string; children: unknown }) =>
      createElement('a', { href, 'aria-label': accessibilityLabel, 'data-style': JSON.stringify(sheet.flatten(style)) }, children),
  };
});
const mockBucket = { createSignedUrl: jest.fn(), remove: jest.fn() };
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: jest.fn(), storage: { from: jest.fn(() => mockBucket) } },
  useSession: jest.fn(),
  hasEmail: (session: { user: { is_anonymous?: boolean } } | null | undefined) => !!session && !session.user.is_anonymous,
  photoUrl: jest.fn((path: string) => `https://photos.test/${path}`),
}));
jest.mock('@/lib/tabTitle', () => ({ useTabTitle: jest.fn() }));

const rpc = supabase.rpc as jest.Mock;
const from = supabase.storage.from as jest.Mock;
const session = useSession as jest.Mock;

type Answer = { data: unknown; error: { message?: string } | null };
const EMAIL = { user: { id: 'mod', is_anonymous: false } };
const NOTHING: Answer = { data: null, error: null };
const WHEN = '2026-12-01T18:30:00Z';
const UNDERLINED = StyleSheet.flatten([s.dim, { textDecorationLine: 'underline' }]);
const TALL_LINK = StyleSheet.flatten([s.dim, { textDecorationLine: 'underline', minHeight: 44, paddingVertical: 12 }]);
let answers: Record<string, Answer | Promise<Answer>>;

function item(part: Partial<QueueItem>): QueueItem {
  return { kind: 'display', id: 'd1', display_id: null, created_at: WHEN, title: 'Elm Lights', detail: '12 Elm St', slug: null, thumb: null, reporter: 'ann', target_type: null, target_id: null, ban_name: null, ...part };
}
const report = (part: Partial<QueueItem>) => item({ kind: 'report', id: '42', title: 'spam', reporter: 'bob', ...part });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

const button = (root: Element, title: string) => root.querySelector(`[data-button="${title}"]`)!;
const props = (el: Element) => JSON.parse(el.getAttribute('data-props')!);
const leaf = (root: Element, words: string) => [...root.querySelectorAll('div')].find((el) => el.children.length === 0 && el.textContent === words);
const alerts = (root: Element) => [...root.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
const shell = (el: Element) => (el.cloneNode(false) as Element).outerHTML;
const column = (root: Element) => root.firstElementChild!.firstElementChild!;
const calls = (fn: string) => rpc.mock.calls.filter((call) => call[0] === fn);
const head = (kind: string, who: string) => `${kind} · ${who} · ${new Date(WHEN).toLocaleString()}`;
/** The queue cards: everything in the column between the heading and the blocked words. */
const cards = (root: Element) => [...column(root).children].slice(1, -1);
const wordsCard = (root: Element) => column(root).lastElementChild!;

/** A card as a list: each text, link and picture in order, then what its row of actions holds. */
function outline(card: Element): unknown[] {
  return [...card.children].map((el) => {
    if (el.tagName === 'A') return { link: el.getAttribute('href'), words: el.textContent };
    if (el.tagName === 'IMG') return { image: props(el) };
    if (el.tagName === 'BUTTON') return props(el);
    return el.children.length === 0 ? el.textContent : outline(el);
  });
}

// The query library hands results over on a timer, so resolved promises alone do not show them.
const rest = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));
async function tap(el: Element) {
  await press(el);
  await rest();
}

async function probe(ui: ReactElement) {
  return (await render(ui)).container.firstElementChild!;
}

async function mount(items: QueueItem[] | null = [], client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  if (items) answers.admin_queue = { data: items, error: null };
  const view = await render(<QueryClientProvider client={client}><Admin /></QueryClientProvider>);
  await rest();
  await rest();
  return { ...view, client };
}

beforeEach(() => {
  jest.clearAllMocks();
  session.mockReturnValue(EMAIL);
  answers = { admin_words: { data: [], error: null } };
  rpc.mockImplementation((fn: string) => Promise.resolve(answers[fn] ?? NOTHING));
  mockBucket.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://signed.test/claim' }, error: null });
  mockBucket.remove.mockResolvedValue({ error: null });
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('who may see the queue', () => {
  it('names the browser tab "Moderation"', async () => {
    await mount();
    expect(useTabTitle).toHaveBeenCalledWith('Moderation');
  });

  it.each([
    ['is signed out', null],
    ['has a guest account without an email', { user: { id: 'guest', is_anonymous: true } }],
    ['is not known yet', undefined],
  ])('asks for a moderator sign-in, and asks the database nothing, when the visitor %s', async (_case, who) => {
    session.mockReturnValue(who);
    const { container } = await mount();
    const expected = await probe(<View style={[s.screen, s.pad]}><Text style={s.text}>Sign in as a moderator.</Text></View>);
    expect(container.innerHTML).toBe(expected.outerHTML);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('shows the database\'s refusal alone on the screen', async () => {
    answers.admin_queue = { data: null, error: { message: 'not a moderator' } };
    const { container } = await mount(null);
    const expected = await probe(<View style={[s.screen, s.pad]}><Text style={s.error} role="alert">not a moderator</Text></View>);
    expect(container.innerHTML).toBe(expected.outerHTML);
  });

  it('says "Moderators only" when the refusal has no message', async () => {
    answers.admin_queue = { data: null, error: {} };
    const { container } = await mount(null);
    expect(alerts(container)).toEqual(['Moderators only']);
  });
});

describe('the queue', () => {
  it('asks the database for the queue once, and keeps it under the name "admin-queue"', async () => {
    const queue = [item({})];
    const { client } = await mount(queue);
    expect(calls('admin_queue')).toEqual([['admin_queue']]);
    expect(client.getQueryData(['admin-queue'])).toBe(queue);
  });

  it('shows a count of 0 and the blocked words while the queue loads', async () => {
    answers.admin_queue = deferred<Answer>().promise;
    const { container } = await mount(null);
    const expected = await probe(<ScrollView keyboardShouldPersistTaps="handled" style={s.screen} contentContainerStyle={s.pad} />);
    expect(shell(container.firstElementChild!)).toBe(shell(expected));
    expect(shell(column(container))).toBe(shell(expected.firstElementChild!));
    expect(column(container).firstElementChild!.outerHTML).toBe((await probe(<Text style={s.h1}>Queue (0)</Text>)).outerHTML);
    expect(column(container).children).toHaveLength(2);
    expect(leaf(wordsCard(container), 'Blocked words')).toBeDefined();
    expect(alerts(container)).toEqual([]);
  });

  it('says "Nothing waiting." when the queue is empty', async () => {
    const { container } = await mount([]);
    expect(column(container).children).toHaveLength(3);
    expect(column(container).children[0].textContent).toBe('Queue (0)');
    expect(column(container).children[1].outerHTML).toBe((await probe(<Text style={s.dim}>Nothing waiting.</Text>)).outerHTML);
  });

  it('counts the items and shows a card for each, with no empty note and no duplicate React keys', async () => {
    const complaints = jest.spyOn(console, 'error');
    const { container } = await mount([item({ id: 'd1' }), item({ id: 'd2', title: 'Oak Lights' })]);
    expect(column(container).children[0].textContent).toBe('Queue (2)');
    expect(leaf(container, 'Nothing waiting.')).toBeUndefined();
    expect(cards(container)).toHaveLength(2);
    for (const card of cards(container)) expect(shell(card)).toBe(shell(await probe(<View style={s.card} />)));
    expect(complaints).not.toHaveBeenCalled();
  });

});

describe('a display waiting for review', () => {
  const waiting = item({ slug: 'elm-lights', ban_name: 'ann' });

  it('shows who posted it and when, its name, its address, a link to it and the actions', async () => {
    const { container } = await mount([waiting]);
    const [card] = cards(container);
    expect(outline(card)).toEqual([
      head('DISPLAY', 'ann'),
      'Elm Lights',
      '12 Elm St',
      { link: '/d/elm-lights', words: 'Open listing' },
      [{ title: 'Approve' }, { title: 'Reject', ghost: true }, { title: 'Ban ann', ghost: true }],
    ]);
    expect(card.children[0].outerHTML).toBe((await probe(<Text style={s.dim}>{head('DISPLAY', 'ann')}</Text>)).outerHTML);
    expect(card.children[1].outerHTML).toBe((await probe(<Text style={s.h2}>Elm Lights</Text>)).outerHTML);
    expect(card.children[2].outerHTML).toBe((await probe(<Text style={s.text}>12 Elm St</Text>)).outerHTML);
    expect(JSON.parse(card.children[3].getAttribute('data-style')!)).toEqual(UNDERLINED);
    expect(shell(card.children[4])).toBe(shell(await probe(<View style={s.row} />)));
  });

  it('has no picture, no link and no ban button when it has no photo, no page and nobody to ban', async () => {
    const { container } = await mount([item({})]);
    expect(outline(cards(container)[0])).toEqual([head('DISPLAY', 'ann'), 'Elm Lights', '12 Elm St', [{ title: 'Approve' }, { title: 'Reject', ghost: true }]]);
  });

  it.each([
    ['Approve', 'live'],
    ['Reject', 'removed'],
  ])('%s sets it to "%s" and reads the queue again', async (title, status) => {
    const { container } = await mount([waiting]);
    await tap(button(container, title));
    expect(calls('admin_set_display')).toEqual([['admin_set_display', { p_display: 'd1', p_status: status }]]);
    expect(calls('admin_queue')).toHaveLength(2);
    expect(from).not.toHaveBeenCalled();
    expect(alerts(container)).toEqual([]);
  });
});

describe('a photo waiting for review', () => {
  const waiting = item({ kind: 'photo', id: 'p1', thumb: 'd1/a.jpg', slug: 'elm-lights', ban_name: 'ann' });

  it('shows the picture, named after the display it is on', async () => {
    const { container } = await mount([waiting]);
    expect(outline(cards(container)[0])).toEqual([
      head('PHOTO', 'ann'),
      'Elm Lights',
      '12 Elm St',
      { image: { source: { uri: 'https://photos.test/d1/a.jpg' }, accessibilityLabel: 'Photo waiting for review on Elm Lights', contentFit: 'cover', style: { width: 240, height: 170, borderRadius: 8 } } },
      { link: '/d/elm-lights', words: 'Open listing' },
      [{ title: 'Approve' }, { title: 'Reject', ghost: true }, { title: 'Ban ann', ghost: true }],
    ]);
    expect(mockBucket.createSignedUrl).not.toHaveBeenCalled();
  });

  it.each([
    ['Approve', 'approved'],
    ['Reject', 'rejected'],
  ])('%s marks it "%s"', async (title, state) => {
    const { container } = await mount([waiting]);
    await tap(button(container, title));
    expect(calls('admin_set_photo')).toEqual([['admin_set_photo', { p_photo: 'p1', p_state: state }]]);
    expect(calls('admin_queue')).toHaveLength(2);
  });
});

describe('a comment waiting for review', () => {
  const waiting = item({ kind: 'comment', id: 'c1', detail: 'So bright!', ban_name: 'ann' });

  it('offers Approve, Remove and a ban', async () => {
    const { container } = await mount([waiting]);
    expect(outline(cards(container)[0])).toEqual([head('COMMENT', 'ann'), 'Elm Lights', 'So bright!', [{ title: 'Approve' }, { title: 'Remove', ghost: true }, { title: 'Ban ann', ghost: true }]]);
  });

  it.each([
    ['Approve', 'approved'],
    ['Remove', 'rejected'],
  ])('%s marks it "%s"', async (title, state) => {
    const { container } = await mount([waiting]);
    await tap(button(cards(container)[0], title));
    expect(calls('admin_set_comment')).toEqual([['admin_set_comment', { p_comment: 'c1', p_state: state }]]);
    expect(calls('admin_queue')).toHaveLength(2);
  });
});

describe('a report', () => {
  it('about a listing: says the reason in words, what was reported and the note, and offers the three listing actions', async () => {
    const { container } = await mount([report({ target_type: 'display', display_id: 'd9', target_id: 'd9', detail: 'display: Elm Lights\nIt is an ad', slug: 'elm-lights', ban_name: 'ann' })]);
    const [card] = cards(container);
    expect(outline(card)).toEqual([
      head('REPORT', 'from bob'),
      'Spam',
      'Listing: Elm Lights',
      'It is an ad',
      { link: '/d/elm-lights', words: 'Open listing' },
      [{ title: 'Remove for good' }, { title: 'Hide', ghost: true }, { title: 'Restore', ghost: true }, { title: 'Dismiss', ghost: true }, { title: 'Ban ann', ghost: true }],
    ]);
    expect(card.children[1].outerHTML).toBe((await probe(<Text style={s.h2}>Spam</Text>)).outerHTML);
    expect(card.children[2].outerHTML).toBe((await probe(<Text style={s.text}>Listing: Elm Lights</Text>)).outerHTML);
    expect(card.children[3].outerHTML).toBe((await probe(<Text style={s.text}>It is an ad</Text>)).outerHTML);
  });

  it.each([
    ['Remove for good', { p_display: 'd9', p_status: 'removed', p_optout: false }],
    ['Hide', { p_display: 'd9', p_status: 'hidden' }],
    ['Restore', { p_display: 'd9', p_status: 'live' }],
  ])('about a listing: %s changes the reported display, not the report', async (title, args) => {
    const { container } = await mount([report({ target_type: 'display', display_id: 'd9', detail: 'display: Elm Lights' })]);
    await tap(button(container, title));
    expect(calls('admin_set_display')).toEqual([['admin_set_display', args]]);
    expect(calls('admin_queue')).toHaveLength(2);
  });

  it('from a homeowner: removing for good also blocks the address, and nobody can be banned', async () => {
    const { container } = await mount([report({ title: 'my_home_remove', target_type: 'display', display_id: 'd9', detail: 'display: Elm Lights', ban_name: 'ann' })]);
    expect(outline(cards(container)[0])).toEqual([
      head('REPORT', 'from bob'),
      'Homeowner asks to remove their home',
      'Listing: Elm Lights',
      [{ title: 'Remove for good' }, { title: 'Hide', ghost: true }, { title: 'Restore', ghost: true }, { title: 'Dismiss', ghost: true }],
    ]);
    await tap(button(container, 'Remove for good'));
    expect(calls('admin_set_display')).toEqual([['admin_set_display', { p_display: 'd9', p_status: 'removed', p_optout: true }]]);
  });

  it('with a reason the app has no words for shows the reason as it is', async () => {
    const { container } = await mount([report({ title: 'something_new', target_type: 'display', display_id: 'd9', detail: 'display: Elm Lights' })]);
    expect(outline(cards(container)[0])[1]).toBe('something_new');
  });

  it('about a listing that is gone offers only Dismiss, which closes the report by its number', async () => {
    const { container } = await mount([report({ target_type: 'display', display_id: null, detail: 'gone' })]);
    expect(outline(cards(container)[0])).toEqual([head('REPORT', 'from bob'), 'Spam', 'Listing, no longer there', [{ title: 'Dismiss', ghost: true }]]);
    await tap(button(container, 'Dismiss'));
    expect(calls('admin_resolve_report')).toEqual([['admin_resolve_report', { p_report: 42 }]]);
    expect(calls('admin_queue')).toHaveLength(2);
  });

  it('about nothing known says only that it is no longer there', async () => {
    const { container } = await mount([report({ target_type: null, detail: 'gone' })]);
    expect(outline(cards(container)[0])).toEqual([head('REPORT', 'from bob'), 'Spam', ', no longer there', [{ title: 'Dismiss', ghost: true }]]);
  });

  it('about a photo: shows the reported picture named after its listing, and can remove the photo', async () => {
    const { container } = await mount([report({ target_type: 'photo', target_id: 'p7', display_id: 'd1', thumb: 'd1/a.jpg', detail: 'photo: Elm Lights' })]);
    expect(outline(cards(container)[0])).toEqual([
      head('REPORT', 'from bob'),
      'Spam',
      'Photo on Elm Lights',
      { image: { source: { uri: 'https://photos.test/d1/a.jpg' }, accessibilityLabel: 'The reported photo of Elm Lights', contentFit: 'cover', style: { width: 240, height: 170, borderRadius: 8 } } },
      [{ title: 'Remove photo' }, { title: 'Dismiss', ghost: true }],
    ]);
    await tap(button(container, 'Remove photo'));
    expect(calls('admin_set_photo')).toEqual([['admin_set_photo', { p_photo: 'p7', p_state: 'rejected' }]]);
  });

  it('about a photo whose listing is not named calls it "a listing"', async () => {
    const { container } = await mount([report({ target_type: 'photo', target_id: 'p7', thumb: 'd1/a.jpg', detail: 'gone' })]);
    expect(props(cards(container)[0].querySelector('img')!).accessibilityLabel).toBe('The reported photo of a listing');
  });

  it('about a photo that is gone offers only Dismiss', async () => {
    const { container } = await mount([report({ target_type: 'photo', target_id: 'p7', thumb: null, detail: 'photo: Elm Lights' })]);
    expect(outline(cards(container)[0]).at(-1)).toEqual([{ title: 'Dismiss', ghost: true }]);
  });

  it('about a tour: links to the tour and can remove it', async () => {
    const { container } = await mount([report({ target_type: 'tour', target_id: 't3', detail: 'tour: North loop' })]);
    const [card] = cards(container);
    expect(outline(card)).toEqual([
      head('REPORT', 'from bob'),
      'Spam',
      'Tour: North loop',
      [{ link: '/tour/t3', words: 'Open tour' }, { title: 'Remove tour' }, { title: 'Dismiss', ghost: true }],
    ]);
    expect(JSON.parse(card.querySelector('a')!.getAttribute('data-style')!)).toEqual(TALL_LINK);
    await tap(button(container, 'Remove tour'));
    expect(calls('admin_remove_tour')).toEqual([['admin_remove_tour', { p_tour: 't3' }]]);
    expect(calls('admin_queue')).toHaveLength(2);
  });

  it('about a tour that is gone offers only Dismiss', async () => {
    const { container } = await mount([report({ target_type: 'tour', target_id: null, detail: 'gone' })]);
    expect(outline(cards(container)[0]).at(-1)).toEqual([{ title: 'Dismiss', ghost: true }]);
  });

  it('about a comment: can remove the comment while its listing is still there', async () => {
    const { container } = await mount([report({ target_type: 'comment', target_id: 'c5', display_id: 'd1', slug: 'elm-lights', detail: 'comment: So rude' })]);
    expect(outline(cards(container)[0])).toEqual([
      head('REPORT', 'from bob'),
      'Spam',
      'Comment: So rude',
      { link: '/d/elm-lights', words: 'Open listing' },
      [{ title: 'Remove comment' }, { title: 'Dismiss', ghost: true }],
    ]);
    await tap(button(container, 'Remove comment'));
    expect(calls('admin_set_comment')).toEqual([['admin_set_comment', { p_comment: 'c5', p_state: 'rejected' }]]);
  });

  it('about a comment whose listing is gone offers only Dismiss', async () => {
    const { container } = await mount([report({ target_type: 'comment', target_id: 'c5', slug: null, detail: 'comment: So rude' })]);
    expect(outline(cards(container)[0]).at(-1)).toEqual([{ title: 'Dismiss', ghost: true }]);
  });

  it('about a person: links to their profile by name', async () => {
    const { container } = await mount([report({ target_type: 'user', target_id: 'u1', detail: 'user: sam b', ban_name: 'sam b' })]);
    const [card] = cards(container);
    expect(outline(card)).toEqual([
      head('REPORT', 'from bob'),
      'Spam',
      'Person: sam b',
      { link: '/u/sam%20b', words: 'Open profile' },
      [{ title: 'Dismiss', ghost: true }, { title: 'Ban sam b', ghost: true }],
    ]);
    const link = card.querySelector('a')!;
    expect(link.getAttribute('aria-label')).toBe('Open the profile of sam b');
    expect(JSON.parse(link.getAttribute('data-style')!)).toEqual(TALL_LINK);
  });
});

describe('a claim', () => {
  const claim = item({ kind: 'claim', id: '7', title: 'Elm Lights', detail: 'Code 4821', thumb: 'u1/claim.jpg', ban_name: 'ann' });

  it('shows the claim photo through a 10-minute link from the private bucket, and no ban', async () => {
    const { container, client } = await mount([claim]);
    expect(from.mock.calls).toEqual([['claims']]);
    expect(mockBucket.createSignedUrl.mock.calls).toEqual([['u1/claim.jpg', 600]]);
    expect(client.getQueryData(['claim-photo', 'u1/claim.jpg'])).toBe('https://signed.test/claim');
    expect(outline(cards(container)[0])).toEqual([
      head('CLAIM', 'ann'),
      'Elm Lights',
      'Code 4821',
      { image: { source: { uri: 'https://signed.test/claim' }, accessibilityLabel: 'Claim photo: check it shows the code', contentFit: 'contain', style: { width: 320, height: 240, borderRadius: 8 } } },
      [{ title: 'Make them the owner' }, { title: 'Turn down', ghost: true }],
    ]);
  });

  it('says the claim photo is loading until the link arrives', async () => {
    mockBucket.createSignedUrl.mockReturnValue(deferred().promise);
    const { container } = await mount([claim]);
    expect(cards(container)[0].children[3].outerHTML).toBe((await probe(<Text style={s.dim}>Loading the claim photo</Text>)).outerHTML);
    expect(container.querySelector('img')).toBeNull();
  });

  it('says so when the claim photo cannot be loaded', async () => {
    mockBucket.createSignedUrl.mockResolvedValue({ data: null, error: { message: 'gone' } });
    const { container } = await mount([claim]);
    const note = cards(container)[0].children[3];
    expect(note.textContent).toBe('Could not load the claim photo.');
    expect(note.getAttribute('role')).toBe('alert');
    expect(note.className).toBe((await probe(<Text style={s.error} />)).className);
    expect(container.querySelector('img')).toBeNull();
  });

  it('gives each claim its own photo', async () => {
    mockBucket.createSignedUrl.mockImplementation(async (path: string) => ({ data: { signedUrl: `https://signed.test/${path}` }, error: null }));
    const { container } = await mount([claim, item({ kind: 'claim', id: '8', thumb: 'u2/claim.jpg' })]);
    expect([...container.querySelectorAll('img')].map((img) => props(img).source.uri)).toEqual(['https://signed.test/u1/claim.jpg', 'https://signed.test/u2/claim.jpg']);
  });

  it('does not ask for a new link when the screen opens again within five minutes', async () => {
    const first = await mount([claim]);
    cleanup();
    await new Promise((done) => setTimeout(done, 20));
    const again = await mount([claim], first.client);
    expect(again.container.querySelector('img')).not.toBeNull();
    expect(mockBucket.createSignedUrl).toHaveBeenCalledTimes(1);
  });

  it('shows no photo when the claim has none', async () => {
    const { container } = await mount([item({ kind: 'claim', id: '7', thumb: null })]);
    expect(outline(cards(container)[0])).toEqual([head('CLAIM', 'ann'), 'Elm Lights', '12 Elm St', [{ title: 'Make them the owner' }, { title: 'Turn down', ghost: true }]]);
    expect(from).not.toHaveBeenCalled();
  });

  it.each([
    ['Make them the owner', true],
    ['Turn down', false],
  ])('%s answers the claim by its number and deletes the returned files from the claims bucket', async (title, approve) => {
    answers.admin_set_claim = { data: ['u1/claim.jpg', 'u1/old.jpg'], error: null };
    const { container } = await mount([item({ kind: 'claim', id: '7' })]);
    await tap(button(container, title));
    expect(calls('admin_set_claim')).toEqual([['admin_set_claim', { p_claim: 7, p_approve: approve }]]);
    expect(from.mock.calls).toEqual([['claims']]);
    expect(mockBucket.remove.mock.calls).toEqual([[['u1/claim.jpg', 'u1/old.jpg']]]);
    expect(calls('admin_queue')).toHaveLength(2);
    expect(alerts(container)).toEqual([]);
  });
});

describe('leftover files', () => {
  it('a leftover claim photo is shown like any picture and deleted from the claims bucket', async () => {
    answers.admin_clear_claim_photo = { data: ['u1/claim.jpg'], error: null };
    const { container } = await mount([item({ kind: 'claim_photo', id: '9', thumb: 'u1/claim.jpg', ban_name: 'ann' })]);
    expect(outline(cards(container)[0])).toEqual([
      head('CLAIM PHOTO', 'ann'),
      'Elm Lights',
      '12 Elm St',
      { image: { source: { uri: 'https://photos.test/u1/claim.jpg' }, accessibilityLabel: 'Photo waiting for review on Elm Lights', contentFit: 'cover', style: { width: 240, height: 170, borderRadius: 8 } } },
      [{ title: 'Delete photo' }],
    ]);
    expect(mockBucket.createSignedUrl).not.toHaveBeenCalled();
    await tap(button(container, 'Delete photo'));
    expect(calls('admin_clear_claim_photo')).toEqual([['admin_clear_claim_photo', { p_claim: 9 }]]);
    expect(from.mock.calls).toEqual([['claims']]);
    expect(mockBucket.remove.mock.calls).toEqual([[['u1/claim.jpg']]]);
  });

  it('trash is taken from, and deleted in, the bucket the item names', async () => {
    answers.admin_take_trash = { data: ['x/1.jpg'], error: null };
    const { container } = await mount([item({ kind: 'trash', id: 'attic', ban_name: 'ann' })]);
    expect(outline(cards(container)[0])).toEqual([head('TRASH', 'ann'), 'Elm Lights', '12 Elm St', [{ title: 'Delete files' }]]);
    await tap(button(container, 'Delete files'));
    expect(calls('admin_take_trash')).toEqual([['admin_take_trash', { p_bucket: 'attic' }]]);
    expect(from.mock.calls).toEqual([['attic']]);
    expect(mockBucket.remove.mock.calls).toEqual([[['x/1.jpg']]]);
  });
});

describe('what an action does after the database answers', () => {
  const waiting = item({ ban_name: 'ann' });

  it('deletes the photo files the database hands back from the photos bucket', async () => {
    answers.admin_set_display = { data: ['d1/a.jpg'], error: null };
    const { container } = await mount([waiting]);
    await tap(button(container, 'Reject'));
    expect(from.mock.calls).toEqual([['photos']]);
    expect(mockBucket.remove.mock.calls).toEqual([[['d1/a.jpg']]]);
    expect(alerts(container)).toEqual([]);
    expect(calls('admin_queue')).toHaveLength(2);
  });

  it.each([
    ['an empty list', []],
    ['nothing', null],
    ['something that is not a list', 'done'],
  ])('deletes no files when the database hands back %s', async (_case, data) => {
    answers.admin_set_display = { data, error: null };
    const { container } = await mount([waiting]);
    await tap(button(container, 'Reject'));
    expect(from).not.toHaveBeenCalled();
    expect(mockBucket.remove).not.toHaveBeenCalled();
    expect(calls('admin_queue')).toHaveLength(2);
    expect(alerts(container)).toEqual([]);
  });

  it('shows the database\'s error above the queue, deletes nothing and still reads the queue again', async () => {
    answers.admin_set_display = { data: ['d1/a.jpg'], error: { message: 'not allowed' } };
    const { container } = await mount([waiting]);
    await tap(button(container, 'Approve'));
    expect(column(container).children[1].outerHTML).toBe((await probe(<Text style={s.error} role="alert">not allowed</Text>)).outerHTML);
    expect(alerts(container)).toEqual(['not allowed']);
    expect(from).not.toHaveBeenCalled();
    expect(calls('admin_queue')).toHaveLength(2);
  });

  it('says which files stayed behind when the bucket refuses', async () => {
    answers.admin_set_display = { data: ['d1/a.jpg'], error: null };
    mockBucket.remove.mockResolvedValue({ error: { message: 'bucket locked' } });
    const { container } = await mount([waiting]);
    await tap(button(container, 'Reject'));
    expect(alerts(container)).toEqual(['Photo files not deleted: bucket locked']);
    expect(calls('admin_queue')).toHaveLength(2);
  });

  it('clears the last error as soon as the next action starts', async () => {
    answers.admin_set_display = { data: null, error: { message: 'not allowed' } };
    const { container } = await mount([waiting]);
    await tap(button(container, 'Approve'));
    expect(alerts(container)).toEqual(['not allowed']);
    const slow = deferred<Answer>();
    answers.admin_set_display = slow.promise;
    await tap(button(container, 'Approve'));
    expect(alerts(container)).toEqual([]);
    expect(calls('admin_queue')).toHaveLength(2);
    await act(async () => slow.resolve(NOTHING));
    await rest();
    expect(calls('admin_queue')).toHaveLength(3);
  });
});

describe('banning', () => {
  it.each(['display', 'photo', 'comment', 'report'] as const)('a %s item bans its poster on the second tap, never the first', async (kind) => {
    const { container } = await mount([item({ kind, id: '5', ban_name: 'ann' })]);
    expect(props(button(container, 'Ban ann'))).toEqual({ title: 'Ban ann', ghost: true });
    await tap(button(container, 'Ban ann'));
    expect(calls('admin_ban')).toEqual([]);
    expect(calls('admin_queue')).toHaveLength(1);
    expect(container.querySelector('[data-button="Ban ann"]')).toBeNull();
    expect(props(button(container, 'Tap again to ban ann'))).toEqual({ title: 'Tap again to ban ann', ghost: true });
    await tap(button(container, 'Tap again to ban ann'));
    expect(calls('admin_ban')).toEqual([['admin_ban', { p_kind: kind, p_id: '5' }]]);
    expect(calls('admin_queue')).toHaveLength(2);
    expect(container.querySelector('[data-button="Tap again to ban ann"]')).toBeNull();
    expect(button(container, 'Ban ann')).not.toBeNull();
    expect(from).not.toHaveBeenCalled();
  });

  it.each(['claim', 'claim_photo', 'trash'] as const)('a %s item has no ban button', async (kind) => {
    const { container } = await mount([item({ kind, id: '5', ban_name: 'ann' })]);
    expect(container.querySelector('[data-button^="Ban"]')).toBeNull();
  });

  it('arms one person at a time: tapping another card moves the warning and bans nobody', async () => {
    const { container } = await mount([item({ id: 'd1', ban_name: 'ann' }), item({ kind: 'comment', id: 'd1', ban_name: 'cy' }), item({ id: 'd2', ban_name: 'dee' })]);
    await tap(button(container, 'Ban ann'));
    expect([...container.querySelectorAll('[data-button*="an "]')].map((el) => el.textContent)).toEqual(['Tap again to ban ann', 'Ban cy', 'Ban dee']);
    await tap(button(container, 'Ban cy'));
    expect([...container.querySelectorAll('[data-button*="an "]')].map((el) => el.textContent)).toEqual(['Ban ann', 'Tap again to ban cy', 'Ban dee']);
    await tap(button(container, 'Ban dee'));
    expect([...container.querySelectorAll('[data-button*="an "]')].map((el) => el.textContent)).toEqual(['Ban ann', 'Ban cy', 'Tap again to ban dee']);
    expect(calls('admin_ban')).toEqual([]);
  });
});

describe('blocked words', () => {
  const INTRO = 'A display or comment with one of these words, or with a link, waits here for review.';

  it('asks for the words once and keeps them under the name "admin-words"', async () => {
    const words = ['casino'];
    answers.admin_words = { data: words, error: null };
    const { client } = await mount();
    expect(calls('admin_words')).toEqual([['admin_words']]);
    expect(client.getQueryData(['admin-words'])).toBe(words);
  });

  it('is a card with its heading, what it is for, and a box to add a word', async () => {
    const { container } = await mount();
    const card = wordsCard(container);
    expect(shell(card)).toBe(shell(await probe(<View style={s.card} />)));
    expect(card.children).toHaveLength(3);
    expect(card.children[0].outerHTML).toBe((await probe(<Text style={s.h2}>Blocked words</Text>)).outerHTML);
    expect(card.children[1].outerHTML).toBe((await probe(<Text style={s.dim}>{INTRO}</Text>)).outerHTML);
    const row = card.children[2];
    expect(shell(row)).toBe(shell(await probe(<View style={s.row} />)));
    const expected = await probe(
      <TextInput style={[s.input, { flex: 1, minWidth: 160 }]} placeholder="Word or phrase" placeholderTextColor={c.dim} maxLength={60} value="" onChangeText={() => {}} accessibilityLabel="New blocked word" />,
    );
    expect(row.children[0].outerHTML).toBe(expected.outerHTML);
    expect((row.children[0] as HTMLInputElement).value).toBe('');
    expect(props(row.children[1])).toEqual({ title: 'Add', disabled: true });
  });

  it('lists each word with a button to remove it by name', async () => {
    answers.admin_words = { data: ['casino', 'free money'], error: null };
    const { container } = await mount();
    const card = wordsCard(container);
    expect(card.children).toHaveLength(5);
    const row = card.children[3];
    expect(shell(row)).toBe(shell(await probe(<View style={[s.row, { alignItems: 'center' }]} />)));
    expect(row.children[0].outerHTML).toBe((await probe(<Text style={[s.text, { flex: 1 }]}>free money</Text>)).outerHTML);
    expect(props(row.children[1])).toEqual({ title: 'Remove', ghost: true, label: 'Remove free money' });
    expect(card.children[2].children[0].textContent).toBe('casino');
    expect(alerts(container)).toEqual([]);
  });

  it('says so when the words cannot be loaded', async () => {
    answers.admin_words = { data: null, error: { message: 'down' } };
    const { container } = await mount();
    const card = wordsCard(container);
    expect(card.children[2].outerHTML).toBe((await probe(<Text style={s.error} role="alert">Could not load the words.</Text>)).outerHTML);
    expect(alerts(container)).toEqual(['Could not load the words.']);
  });

  it.each([
    ['', true],
    ['a', true],
    [' a ', true],
    ['ab', false],
    [' ab ', false],
  ])('with "%s" typed, Add is switched off: %s', async (typed, disabled) => {
    const { container } = await mount();
    await type(container.querySelector('[aria-label="New blocked word"]')!, typed);
    expect(props(button(container, 'Add')).disabled).toBe(disabled);
  });

  it('adds the typed word, empties the box and reads the words again', async () => {
    const { container } = await mount();
    const box = container.querySelector('[aria-label="New blocked word"]') as HTMLInputElement;
    await type(box, 'casino');
    expect(box.value).toBe('casino');
    await tap(button(container, 'Add'));
    expect(calls('admin_set_word')).toEqual([['admin_set_word', { p_term: 'casino', p_blocked: true }]]);
    expect(box.value).toBe('');
    expect(calls('admin_words')).toHaveLength(2);
    expect(alerts(container)).toEqual([]);
  });

  it('shows the error above the queue and keeps the typed word when adding fails', async () => {
    answers.admin_set_word = { data: null, error: { message: 'too short' } };
    const { container } = await mount();
    const box = container.querySelector('[aria-label="New blocked word"]') as HTMLInputElement;
    await type(box, 'casino');
    await tap(button(container, 'Add'));
    expect(alerts(container)).toEqual(['too short']);
    expect(column(container).children[1].textContent).toBe('too short');
    expect(box.value).toBe('casino');
    expect(calls('admin_words')).toHaveLength(2);
  });

  it('removes a word without touching what is being typed', async () => {
    answers.admin_words = { data: ['casino'], error: null };
    const { container } = await mount();
    const box = container.querySelector('[aria-label="New blocked word"]') as HTMLInputElement;
    await type(box, 'lottery');
    await tap(button(container, 'Remove'));
    expect(calls('admin_set_word')).toEqual([['admin_set_word', { p_term: 'casino', p_blocked: false }]]);
    expect(box.value).toBe('lottery');
    expect(calls('admin_words')).toHaveLength(2);
    expect(alerts(container)).toEqual([]);
  });

  it('clears the last error as soon as a word is added or removed', async () => {
    answers.admin_words = { data: ['casino'], error: null };
    answers.admin_set_word = { data: null, error: { message: 'too short' } };
    const { container } = await mount();
    await tap(button(container, 'Remove'));
    expect(alerts(container)).toEqual(['too short']);
    const slow = deferred<Answer>();
    answers.admin_set_word = slow.promise;
    await tap(button(container, 'Remove'));
    expect(alerts(container)).toEqual([]);
    expect(calls('admin_words')).toHaveLength(2);
    await act(async () => slow.resolve(NOTHING));
    await rest();
    expect(calls('admin_words')).toHaveLength(3);
  });
});

describe('keeping the queue fresh', () => {
  it('asks again every 60 seconds', async () => {
    jest.useFakeTimers();
    answers.admin_queue = { data: [], error: null };
    await render(<QueryClientProvider client={new QueryClient()}><Admin /></QueryClientProvider>);
    await act(async () => jest.advanceTimersByTimeAsync(10));
    expect(calls('admin_queue')).toHaveLength(1);
    await act(async () => jest.advanceTimersByTimeAsync(59_000));
    expect(calls('admin_queue')).toHaveLength(1);
    await act(async () => jest.advanceTimersByTimeAsync(1_500));
    expect(calls('admin_queue')).toHaveLength(2);
  });
});
