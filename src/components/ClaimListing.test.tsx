import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { act } from 'react';
import { Text, View } from 'react-native';

import type { Note } from '@/components/ActionNote';
import { ClaimListing } from '@/components/ClaimListing';
import { claimCode, claimListing } from '@/lib/claims';
import { supabase, useSession } from '@/lib/supabase';
import { s } from '@/lib/theme';
import type { DisplayDetail } from '@/lib/types';
import { uploadClaimPhoto } from '@/lib/upload';
import { cleanup, press, render, type } from '@/testing/web';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: { storage: { from: jest.fn() } }, useSession: jest.fn() }));
jest.mock('@/lib/upload', () => ({ uploadClaimPhoto: jest.fn() }));
jest.mock('@/lib/claims', () => ({ ...jest.requireActual('@/lib/claims'), claimCode: jest.fn(), claimListing: jest.fn() }));

const session = useSession as jest.Mock;
const code = claimCode as jest.Mock;
const claim = claimListing as jest.Mock;
const pick = ImagePicker.launchImageLibraryAsync as jest.Mock;
const upload = uploadClaimPhoto as jest.Mock;
const bucket = supabase.storage.from as jest.Mock;
const removeFiles = jest.fn();

type Display = Pick<DisplayDetail, 'id' | 'status' | 'owner_listed' | 'owner' | 'claim' | 'claimable'>;
const OPEN: Display = { id: 'd-1', status: 'live', owner_listed: false, owner: false, claim: null, claimable: true };
const WAITING = 'Your claim is waiting for review. We check claims within 24 hours.';
const REJECTED = 'Your last claim was not approved. You can send a new one with a clearer photo.';
const LINK = 'Is this your home or place? Claim it';
const PHOTO = { uri: 'file:///photo.jpg' };

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object, As: typeof Text | typeof View = Text) {
  const { container } = await render(<As style={style} />);
  return sheet(container.firstElementChild!);
}

const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function show(display: Display = OPEN, note: Note | null = null, busy: string | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const run = jest.fn();
  const needEmail = jest.fn(() => false);
  const out = await render(<QueryClientProvider client={client}><ClaimListing display={display} needEmail={needEmail} run={run} busy={busy} note={note} /></QueryClientProvider>);
  const buttons = () => [...out.container.querySelectorAll('[role="button"]')];
  const named = (name: string) => buttons().find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
  const form = () => out.container.querySelector('[data-testid="claim-form"]');
  return { ...out, client, run, needEmail, buttons, named, form };
}

async function opened(display: Display = OPEN, busy: string | null = null) {
  const view = await show(display, null, busy);
  await press(view.named(LINK));
  await tick();
  return view;
}

/** Presses send and runs the write it hands to `run`, as the display panel would. */
async function sent(view: Awaited<ReturnType<typeof show>>) {
  await press(view.named('Add the photo and send'));
  expect(view.run).toHaveBeenCalledTimes(1);
  const [action, write] = view.run.mock.calls[0];
  expect(action).toBe('claim');
  let result: unknown;
  await act(async () => {
    result = await write().catch((e: unknown) => e);
  });
  return result;
}

beforeEach(() => {
  jest.clearAllMocks();
  session.mockReturnValue({ user: { id: 'me' } });
  code.mockResolvedValue('AB12');
  claim.mockResolvedValue(1);
  pick.mockResolvedValue({ canceled: false, assets: [PHOTO, { uri: 'file:///other.jpg' }] });
  upload.mockResolvedValue('claims/me/d-1/photo.jpg');
  bucket.mockReturnValue({ remove: removeFiles });
  removeFiles.mockResolvedValue({ error: null });
});

afterEach(cleanup);

describe('ClaimListing', () => {
  it.each([
    ['already has its owner', { owner: true }],
    ['was listed by its owner', { owner_listed: true }],
    ['is not live', { status: 'pending' as const }],
    ['cannot be claimed by this person', { claimable: false }],
  ])('shows nothing for a listing that %s', async (_why, change) => {
    const { container } = await show({ ...OPEN, ...change });
    expect(container.innerHTML).toBe('');
  });

  it('offers a quiet underlined link to claim an open listing', async () => {
    const { container, named, buttons, form } = await show();
    const outer = container.firstElementChild!;
    expect(outer.children).toHaveLength(2);
    const box = outer.firstElementChild!;
    expect(box.getAttribute('style')).toBe('gap: 8px;');
    expect(box.children).toHaveLength(1);
    expect(container.textContent).toBe(LINK);
    const link = named(LINK);
    expect(buttons()).toEqual([link]);
    expect(link.getAttribute('aria-expanded')).toBe('false');
    expect(link.getAttribute('style')).toBe('min-height: 44px; justify-content: center; align-self: flex-start;');
    expect(link.firstElementChild!.getAttribute('style')).toBe('text-decoration: underline;');
    expect(sheet(link.firstElementChild!)).toEqual(await probe(s.dim));
    expect(form()).toBeNull();
    expect(code).not.toHaveBeenCalled();
  });

  it('says a claim is waiting, in a card, with no way to send another', async () => {
    const { container, buttons } = await show({ ...OPEN, claim: 'pending' });
    expect(container.textContent).toBe(WAITING);
    expect(buttons()).toEqual([]);
    const card = container.firstElementChild!.firstElementChild!.firstElementChild!;
    expect(card.textContent).toBe(WAITING);
    expect(sheet(card)).toEqual(await probe([s.card, s.text]));
  });

  it('says the last claim was not approved and offers to send a new one', async () => {
    const { container, named } = await show({ ...OPEN, claim: 'rejected' });
    expect(container.textContent).toBe(REJECTED + LINK);
    expect(named(LINK)).toBeDefined();
  });

  it('right after sending, shows only "Claim sent" in the status region, not the waiting note too', async () => {
    const { container } = await show({ ...OPEN, claim: 'pending' }, { text: 'Claim sent. We check claims within 24 hours.', spot: 'claim', error: false });
    expect(container.textContent).toBe('Claim sent. We check claims within 24 hours.');
    expect(container.firstElementChild!.firstElementChild!.children).toHaveLength(0);
    expect(container.firstElementChild!.lastElementChild!.querySelector('[role="status"]')!.textContent).toBe('Claim sent. We check claims within 24 hours.');
  });

  it('keeps the waiting note beside a claim error', async () => {
    const { container } = await show({ ...OPEN, claim: 'pending' }, { text: 'That did not work.', spot: 'claim', error: true });
    expect(container.textContent).toBe(`${WAITING}That did not work.`);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('That did not work.');
  });

  it('keeps the waiting note beside a note that belongs elsewhere on the page', async () => {
    const { container } = await show({ ...OPEN, claim: 'pending' }, { text: 'Hours saved.', spot: 'hours', error: false });
    expect(container.textContent).toBe(WAITING);
  });

  it('sends a visitor without an email account to sign in and keeps the form shut', async () => {
    const { needEmail, named, form } = await show();
    needEmail.mockReturnValue(true);
    await press(named(LINK));
    expect(needEmail).toHaveBeenCalledTimes(1);
    expect(form()).toBeNull();
    expect(named(LINK)).toBeDefined();
  });

  it('opens the form in place of the link, with the person’s code spelled out for a screen reader', async () => {
    const { container, form, named, client, needEmail } = await opened();
    expect(needEmail).toHaveBeenCalledTimes(1);
    expect(named(LINK)).toBeUndefined();
    expect(container.firstElementChild!.firstElementChild!.children).toHaveLength(1);
    expect(sheet(form()!)).toEqual(await probe(s.card, View));
    expect(form()!.children).toHaveLength(6);
    const [heading, how, shown, then, box, row] = [...form()!.children];
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.textContent).toBe('Claim this listing');
    expect(sheet(heading)).toEqual(await probe(s.h2));
    expect(how.textContent).toBe('Write this code on a sheet of paper and put it in a front window or on the door:');
    expect(sheet(how)).toEqual(await probe(s.text));
    expect(shown.textContent).toBe('AB12');
    expect(shown.getAttribute('aria-label')).toBe('Your code: A B 1 2');
    expect(shown.getAttribute('style')).toBe('color: rgb(238, 242, 255); font-size: 28px; font-weight: 700; letter-spacing: 4px;');
    expect(then.textContent).toBe(
      'Then take a photo from the street that shows the lights and the code. Only moderators see it, and it is deleted once they decide, usually within 24 hours. Once approved, you set the hours, switch the lights on or off each night and answer comments.',
    );
    expect(sheet(then)).toEqual(await probe(s.text));
    expect(box.tagName).toBe('TEXTAREA');
    expect(box.getAttribute('aria-label')).toBe('Anything that helps us check (optional)');
    expect(box.getAttribute('placeholder')).toBe('Anything that helps us check (optional)');
    expect(box.getAttribute('maxlength')).toBe('500');
    expect((box as HTMLTextAreaElement).value).toBe('');
    expect((box as HTMLElement).style.minHeight).toBe('44px');
    expect(sheet(box)).toEqual(expect.arrayContaining(await probe(s.input)));
    expect(sheet(row)).toEqual(await probe(s.row, View));
    expect([...row.children]).toEqual([named('Add the photo and send'), named('Cancel')]);
    expect(named('Add the photo and send').hasAttribute('disabled')).toBe(false);
    expect(named('Add the photo and send').getAttribute('aria-busy')).toBe('false');
    expect(sheet(named('Add the photo and send'))).not.toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(sheet(named('Cancel'))).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(code.mock.calls).toEqual([[supabase, 'd-1']]);
    expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([['claim-code', 'd-1', 'me']]);
  });

  it('says the code is on its way, quietly, and holds the send button until it is here', async () => {
    code.mockReturnValue(new Promise(() => {}));
    const { form, named } = await opened();
    const waiting = form()!.children[2];
    expect(waiting.textContent).toBe('Getting your code');
    expect(waiting.hasAttribute('role')).toBe(false);
    expect(sheet(waiting)).toEqual(await probe(s.dim));
    expect(named('Add the photo and send').hasAttribute('disabled')).toBe(true);
  });

  it('says so, as an alert, when the code cannot be fetched', async () => {
    code.mockRejectedValue(new Error('down'));
    const { form, named } = await opened();
    const failed = form()!.children[2];
    expect(failed.textContent).toBe('Could not get your code. Try again.');
    expect(failed.getAttribute('role')).toBe('alert');
    expect(sheet(failed)).toEqual(await probe(s.error));
    expect(named('Add the photo and send').hasAttribute('disabled')).toBe(true);
  });

  it('keeps the code apart from any other person’s, even before the session is known', async () => {
    session.mockReturnValue(null);
    const { client } = await opened();
    expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([['claim-code', 'd-1', undefined]]);
  });

  it('shows the send button busy only while the claim is being sent', async () => {
    const sending = await opened(OPEN, 'claim');
    expect(sending.named('Add the photo and send').getAttribute('aria-busy')).toBe('true');
    cleanup();
    const other = await opened(OPEN, 'hours');
    expect(other.named('Add the photo and send').getAttribute('aria-busy')).toBe('false');
  });

  it('goes back to the link on Cancel', async () => {
    const { form, named, run } = await opened();
    await press(named('Cancel'));
    expect(form()).toBeNull();
    expect(named(LINK).getAttribute('aria-expanded')).toBe('false');
    expect(run).not.toHaveBeenCalled();
  });

  it('sends the first picked photo and the typed note, closes the form and says the claim is sent', async () => {
    const view = await opened();
    await type(view.form()!.querySelector('textarea')!, 'Blue door');
    expect(await sent(view)).toBe('Claim sent. We check claims within 24 hours.');
    expect(pick.mock.calls).toEqual([[{ mediaTypes: ['images'], quality: 1 }]]);
    expect(upload.mock.calls).toEqual([['d-1', 'me', PHOTO]]);
    expect(claim.mock.calls).toEqual([[supabase, 'd-1', 'claims/me/d-1/photo.jpg', 'Blue door']]);
    expect(bucket).not.toHaveBeenCalled();
    expect(view.form()).toBeNull();
    expect(view.named(LINK)).toBeDefined();
  });

  it('sends nothing and stays open when the person picks no photo', async () => {
    pick.mockResolvedValue({ canceled: true, assets: null });
    const view = await opened();
    expect(await sent(view)).toBeUndefined();
    expect(upload).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
    expect(view.form()).not.toBeNull();
  });

  it('deletes the uploaded photo, stays open and passes the failure on when the claim is refused', async () => {
    const refused = new Error('You can send 3 claims a day. Try again tomorrow.');
    claim.mockRejectedValue(refused);
    const view = await opened();
    expect(await sent(view)).toBe(refused);
    expect(bucket.mock.calls).toEqual([['claims']]);
    expect(removeFiles.mock.calls).toEqual([[['claims/me/d-1/photo.jpg']]]);
    expect(view.form()).not.toBeNull();
  });
});
