import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act } from 'react';
import { Text, View } from 'react-native';

import { AddToTour } from '@/components/AddToTour';
import { supabase, useSession } from '@/lib/supabase';
import { s } from '@/lib/theme';
import { addToTour } from '@/lib/tours';
import { cleanup, press, render } from '@/testing/web';

jest.mock('expo-router', () => ({ Link: jest.requireActual('expo-router').Link, router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({
  configured: true,
  supabase: { from: jest.fn() },
  useSession: jest.fn(),
  hasEmail: (session: { user: { is_anonymous: boolean } } | null | undefined) => !!session && !session.user.is_anonymous,
}));
jest.mock('@/lib/tours', () => ({ ...jest.requireActual('@/lib/tours'), addToTour: jest.fn() }));

const session = useSession as jest.Mock;
const from = supabase.from as jest.Mock;
const add = addToTour as jest.Mock;
const push = router.push as jest.Mock;
const limit = jest.fn();

const TOURS = [
  { id: 't-1', name: 'Edina lights', stops: [1, 2, 3] },
  { id: 't-2', name: 'One house', stops: [1] },
];

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object, As: typeof Text | typeof View = Text) {
  const { container } = await render(<As style={style} />);
  return sheet(container.firstElementChild!);
}

const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const out = await render(<QueryClientProvider client={client}><AddToTour displayId="d-1" returnTo="/d/candy-lane" /></QueryClientProvider>);
  const box = out.container.firstElementChild!;
  const toggle = box.firstElementChild!;
  const group = () => box.querySelector('[role="group"]');
  const named = (name: string) => box.querySelector(`[aria-label="${name}"]`)!;
  const alerts = () => [...box.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
  return { ...out, invalidate, box, toggle, group, named, alerts };
}

async function opened() {
  const view = await show();
  await press(view.toggle);
  await tick();
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  session.mockReturnValue({ user: { id: 'me', is_anonymous: false } });
  from.mockReturnValue({ select: () => ({ eq: () => ({ order: () => ({ limit }) }) }) });
  limit.mockResolvedValue({ data: TOURS, error: null });
  add.mockResolvedValue(4);
});

afterEach(cleanup);

describe('AddToTour', () => {
  it('starts as one closed ghost button and loads nothing yet', async () => {
    const { container, box, toggle } = await show();
    await tick();
    expect(container.textContent).toBe('Add to tour');
    expect(box.getAttribute('style')).toBe('gap: 8px;');
    expect(box.children).toHaveLength(1);
    expect(toggle.getAttribute('role')).toBe('button');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(sheet(toggle)).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(from).not.toHaveBeenCalled();
  });

  it.each([
    ['signed out', null],
    ['an anonymous visitor', { user: { id: 'anon', is_anonymous: true } }],
  ])('sends someone %s to sign in and back to this page', async (_who, who) => {
    session.mockReturnValue(who);
    const { toggle, group } = await show();
    await press(toggle);
    expect(push.mock.calls).toEqual([['/login?next=%2Fd%2Fcandy-lane']]);
    expect(group()).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(from).not.toHaveBeenCalled();
  });

  it('opens a card with a spinner while the person’s tours load', async () => {
    limit.mockReturnValue(new Promise(() => {}));
    const { toggle, group } = await opened();
    expect(push).not.toHaveBeenCalled();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(group()!.getAttribute('aria-label')).toBe('Your tours');
    expect(sheet(group()!)).toEqual(await probe(s.card, View));
    expect(group()!.children).toHaveLength(1);
    expect(group()!.querySelector('[role="progressbar"] circle')!.getAttribute('style')).toContain('stroke: #ffd166');
  });

  it('lists each tour as a button that says where the display goes', async () => {
    const { group, alerts } = await opened();
    const buttons = [...group()!.children];
    expect(buttons.map((b) => b.textContent)).toEqual(['Edina lights · 3 stops', 'One house · 1 stop']);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Add to Edina lights', 'Add to One house']);
    expect(buttons.map((b) => b.getAttribute('aria-busy'))).toEqual(['false', 'false']);
    expect(sheet(buttons[0])).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(alerts()).toEqual([]);
  });

  it('closes again on a second press', async () => {
    const { toggle, group, box } = await opened();
    await press(toggle);
    expect(group()).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(box.children).toHaveLength(1);
  });

  it('says so when the tours cannot be loaded', async () => {
    limit.mockResolvedValue({ data: null, error: new Error('down') });
    const { group, alerts } = await opened();
    expect(alerts()).toEqual(['Could not load your tours. Try again.']);
    expect(group()!.children).toHaveLength(1);
    expect(sheet(group()!.firstElementChild!)).toEqual(await probe(s.error));
  });

  it('tells someone with no tours how to make one', async () => {
    limit.mockResolvedValue({ data: [], error: null });
    const { group } = await opened();
    expect(group()!.children).toHaveLength(1);
    expect(group()!.textContent).toBe('You have no tours yet. Plan a lights route on the map and save it, then add displays to it here.');
    expect(sheet(group()!.firstElementChild!)).toEqual(await probe(s.text));
  });

  it('adds the display, shows which button is busy, then closes with the stop number and a link', async () => {
    let finish: (stop: number) => void = () => {};
    add.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { box, toggle, group, named, invalidate } = await opened();
    await press(named('Add to Edina lights'));
    expect(add.mock.calls).toEqual([['t-1', 'd-1']]);
    expect([...group()!.children].map((b) => b.getAttribute('aria-busy'))).toEqual(['true', 'false']);
    expect(box.querySelector('[role="status"]')).toBeNull();
    finish(4);
    await tick();
    await tick();
    expect(group()).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    const status = box.querySelector('[role="status"]')!;
    expect(box.children).toHaveLength(2);
    expect(sheet(status)).toEqual(await probe([s.card, s.row], View));
    expect(status.firstElementChild!.textContent).toBe('Added to Edina lights as stop 4.');
    expect(sheet(status.firstElementChild!)).toEqual(await probe(s.text));
    const link = status.querySelector('a')!;
    expect(link.textContent).toBe('Open the tour');
    expect(link.getAttribute('href')).toBe('/tour/t-1');
    expect(link.getAttribute('style')).toBe('padding-top: 12px; padding-bottom: 12px;');
    expect(sheet(link)).toEqual(expect.arrayContaining(await probe(s.link)));
    expect(from).toHaveBeenCalledTimes(2);
    expect(invalidate.mock.calls).toEqual([[{ queryKey: ['tour', 't-1'] }]]);
  });

  it('hides the result while the card is open again, with no button left busy', async () => {
    const { box, toggle, group, named } = await opened();
    await press(named('Add to One house'));
    await tick();
    expect(box.querySelector('[role="status"]')!.firstElementChild!.textContent).toBe('Added to One house as stop 4.');
    await press(toggle);
    expect(box.querySelector('[role="status"]')).toBeNull();
    expect([...group()!.children].map((b) => b.getAttribute('aria-busy'))).toEqual(['false', 'false']);
  });

  it('says when the display was already on the tour', async () => {
    add.mockResolvedValue(null);
    const { box, named } = await opened();
    await press(named('Add to Edina lights'));
    await tick();
    expect(box.querySelector('[role="status"]')!.firstElementChild!.textContent).toBe('Already on Edina lights.');
  });

  it('shows why adding failed under the tours, and clears it on the next try', async () => {
    add.mockRejectedValue(new Error('A tour has at most 25 stops. Take one off first.'));
    const { box, group, named, alerts, invalidate } = await opened();
    await press(named('Add to Edina lights'));
    expect(alerts()).toEqual(['A tour has at most 25 stops. Take one off first.']);
    expect(group()!.lastElementChild!.getAttribute('role')).toBe('alert');
    expect(sheet(group()!.lastElementChild!)).toEqual(await probe(s.error));
    expect(group()!.children).toHaveLength(3);
    expect(named('Add to Edina lights').getAttribute('aria-busy')).toBe('false');
    expect(box.querySelector('[role="status"]')).toBeNull();
    expect(invalidate).not.toHaveBeenCalled();
    expect(from).toHaveBeenCalledTimes(1);

    add.mockReturnValue(new Promise(() => {}));
    await press(named('Add to One house'));
    expect(alerts()).toEqual([]);
  });
});
