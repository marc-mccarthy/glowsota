import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { DeleteAccount } from '@/components/DeleteAccount';
import { deleteAccount } from '@/lib/account';
import { supabase } from '@/lib/supabase';
import { s } from '@/lib/theme';
import { cleanup, press, render, settle } from '@/testing/web';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: { name: 'the client' } }));
jest.mock('@/lib/account', () => ({ ...jest.requireActual('@/lib/account'), deleteAccount: jest.fn() }));

const remove = deleteAccount as jest.Mock;
const replace = router.replace as jest.Mock;

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object, As: typeof Text | typeof View = Text) {
  const { container } = await render(<As style={style} />);
  return sheet(container.firstElementChild!);
}

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const clear = jest.spyOn(client, 'clear');
  const out = await render(<QueryClientProvider client={client}><DeleteAccount userId="u-1" /></QueryClientProvider>);
  const buttons = () => [...out.container.querySelectorAll('[role="button"]')];
  const named = (name: string) => buttons().find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
  return { ...out, clear, buttons, named };
}

async function asked() {
  const view = await show();
  await press(view.named('Delete my account'));
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  remove.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe('DeleteAccount', () => {
  it('starts as one quiet underlined link, big enough to tap', async () => {
    const { container, buttons } = await show();
    expect(container.textContent).toBe('Delete my account');
    expect(buttons()).toHaveLength(1);
    expect(container.firstElementChild).toBe(buttons()[0]);
    expect(buttons()[0].getAttribute('style')).toBe('min-height: 44px; justify-content: center; align-self: flex-start;');
    const words = buttons()[0].firstElementChild!;
    expect(words.getAttribute('style')).toBe('text-decoration: underline;');
    expect(sheet(words)).toEqual(await probe(s.dim));
    expect(container.querySelector('[role="heading"]')).toBeNull();
  });

  it('asks first, in a red card that says everything that goes', async () => {
    const { container, buttons } = await asked();
    const card = container.firstElementChild!;
    expect(sheet(card)).toEqual(await probe([s.card, { borderColor: '#ff6b6b' }], View));
    expect(card.getAttribute('style')).toBe('border-top-color: rgb(255, 107, 107); border-right-color: rgb(255, 107, 107); border-bottom-color: rgb(255, 107, 107); border-left-color: rgb(255, 107, 107);');
    expect(card.children).toHaveLength(4);
    const [heading, about, yes, no] = [...card.children];
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.textContent).toBe('Delete your account?');
    expect(sheet(heading)).toEqual(await probe(s.h2));
    expect(about.textContent).toBe(
      'This deletes your account and everything you posted: your displays and every photo on them, your photos, comments, stars, check-ins, tours, saves and home. Other people’s comments on your displays go too. A home you own stays on the map without your name, and a display you posted that its owner claimed stays with them. You cannot undo this.',
    );
    expect(sheet(about)).toEqual(await probe(s.text));
    expect(buttons()).toEqual([yes, no]);
    expect(yes.textContent).toBe('Delete everything');
    expect(yes.getAttribute('aria-busy')).toBe('false');
    expect(sheet(yes)).toEqual(expect.arrayContaining(await probe(s.btnDanger, View)));
    expect(no.textContent).toBe('Cancel');
    expect(no.hasAttribute('disabled')).toBe(false);
    expect(sheet(no)).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(remove).not.toHaveBeenCalled();
  });

  it('deletes the account, forgets everything it had loaded and goes to the map', async () => {
    let finish: () => void = () => {};
    remove.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const { container, clear, buttons, named } = await asked();
    await press(named('Delete everything'));
    expect(remove.mock.calls).toEqual([[supabase, 'u-1']]);
    const [yes, no] = buttons();
    expect(yes.getAttribute('aria-busy')).toBe('true');
    expect(yes.getAttribute('aria-label')).toBe('Deleting…');
    expect(yes.textContent).toBe('Deleting…');
    expect(no.hasAttribute('disabled')).toBe(true);
    expect(clear).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    finish();
    await settle();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls).toEqual([['/']]);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('says why it failed, keeps the account signed in and lets the person try again', async () => {
    remove.mockRejectedValue(new Error('The files would not go.'));
    const { container, clear, buttons, named } = await asked();
    await press(named('Delete everything'));
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('The files would not go.');
    expect(sheet(alert)).toEqual(await probe(s.error));
    expect(alert.nextElementSibling).toBe(buttons()[0]);
    expect(buttons()[0].getAttribute('aria-busy')).toBe('false');
    expect(buttons()[1].hasAttribute('disabled')).toBe(false);
    expect(clear).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();

    remove.mockReturnValue(new Promise(() => {}));
    await press(named('Delete everything'));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it('uses its plain message when the failure is not an error', async () => {
    remove.mockRejectedValue('nope');
    const { container, named } = await asked();
    await press(named('Delete everything'));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Could not delete your account. Check your connection and try again.');
  });

  it('goes back to the link on Cancel and forgets the last failure', async () => {
    remove.mockRejectedValue(new Error('The files would not go.'));
    const { container, named } = await asked();
    await press(named('Delete everything'));
    await press(named('Cancel'));
    expect(container.textContent).toBe('Delete my account');
    await press(named('Delete my account'));
    expect(container.querySelector('[role="heading"]')!.textContent).toBe('Delete your account?');
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
