import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { SaveTour } from '@/components/SaveTour';
import type { PlannedRoute, RouteRequest } from '@/lib/route';
import { useSession } from '@/lib/supabase';
import { s } from '@/lib/theme';
import { saveTour } from '@/lib/tours';
import { cleanup, press, render, settle, submit, type } from '@/testing/web';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({
  supabase: {},
  useSession: jest.fn(),
  hasEmail: (session: { user: { is_anonymous: boolean } } | null | undefined) => !!session && !session.user.is_anonymous,
}));
jest.mock('@/lib/tours', () => ({ ...jest.requireActual('@/lib/tours'), saveTour: jest.fn() }));

const session = useSession as jest.Mock;
const save = saveTour as jest.Mock;
const push = router.push as jest.Mock;

const stop = (id: string, city: string) => ({ kind: 'display' as const, id, slug: id, title: id, city, lng: -93, lat: 45, displays: 1, lit: 1, popular: 1, lights: 1 });
const ROUTE = { stops: [stop('a', 'Edina'), stop('b', 'Edina'), stop('c', 'Hopkins')], seconds: 600, meters: 900, line: [], displays: 3, lit: 3, estimated: false } as unknown as PlannedRoute;
const REQ = { travel: 'walk', minutes: 60 } as unknown as RouteRequest;
const EMAIL = { user: { id: 'me', is_anonymous: false } };

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object, As: typeof Text | typeof View = Text) {
  const { container } = await render(<As style={style} />);
  return sheet(container.firstElementChild!);
}

const show = () => render(<SaveTour route={ROUTE} req={REQ} season="halloween" returnTo="/plan?m=60" />);
const button = (container: Element) => container.querySelector('[role="button"]')!;
const alertText = (container: Element) => container.querySelector('[role="alert"]')?.textContent;

beforeEach(() => {
  jest.clearAllMocks();
  session.mockReturnValue(EMAIL);
  save.mockResolvedValue('t-9');
});

afterEach(cleanup);

describe('SaveTour', () => {
  it.each([
    ['signed out', null],
    ['still loading', undefined],
    ['an anonymous visitor', { user: { id: 'anon', is_anonymous: true } }],
  ])('offers only sign-in to someone %s, and comes back to this page after', async (_who, who) => {
    session.mockReturnValue(who);
    const { container } = await show();
    expect(container.textContent).toBe('Sign in to save this tour');
    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(sheet(button(container))).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    await press(button(container));
    expect(push.mock.calls).toEqual([['/login?next=%2Fplan%3Fm%3D60']]);
    expect(save).not.toHaveBeenCalled();
  });

  it('shows a named group that says what saving shares, with a suggested name to start from', async () => {
    const { container } = await show();
    const group = container.querySelector('[role="group"]')!;
    expect(container.firstElementChild).toBe(group);
    expect(group.getAttribute('aria-label')).toBe('Save as a tour');
    expect(group.getAttribute('style')).toBe('gap: 8px;');
    const [title, about, input, saveButton] = [...group.children];
    expect(group.children).toHaveLength(4);
    expect(title.textContent).toBe('Save as a tour to share');
    expect(title.getAttribute('style')).toBe('font-weight: 600;');
    expect(sheet(title)).toEqual(await probe(s.dim));
    expect(about.textContent).toBe('Anyone with the link can see it, and people nearby find it under popular tours. Only the stops are saved, never where you start or finish.');
    expect(sheet(about)).toEqual(await probe(s.dim));
    expect(input.getAttribute('aria-label')).toBe('Tour name');
    expect(input.getAttribute('maxlength')).toBe('60');
    expect((input as HTMLInputElement).value).toBe('Edina lights, 60 min');
    expect(sheet(input)).toEqual(expect.arrayContaining(await probe(s.input)));
    expect(saveButton.textContent).toBe('Save tour');
    expect(saveButton.getAttribute('aria-busy')).toBe('false');
    expect(saveButton.querySelector('svg path')!.getAttribute('d')).toBe('M6.5 3.5h11v17l-5.5-4.2-5.5 4.2Z');
    expect(sheet(saveButton)).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('saves the typed name with the route, shows it is busy, then opens the new tour', async () => {
    let finish: (id: string) => void = () => {};
    save.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { container } = await show();
    await type(container.querySelector('input')!, 'Our walk');
    await press(button(container));
    expect(save.mock.calls).toEqual([['Our walk', 'walk', 'halloween', ROUTE]]);
    expect(button(container).getAttribute('aria-busy')).toBe('true');
    expect(push).not.toHaveBeenCalled();
    finish('t-9');
    await settle();
    expect(push.mock.calls).toEqual([['/tour/t-9']]);
    expect(button(container).getAttribute('aria-busy')).toBe('false');
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('saves when Enter is pressed in the name box', async () => {
    const { container } = await show();
    await submit(container.querySelector('input')!);
    expect(save.mock.calls).toEqual([['Edina lights, 60 min', 'walk', 'halloween', ROUTE]]);
    expect(push.mock.calls).toEqual([['/tour/t-9']]);
  });

  it('says why a name is too short and saves nothing', async () => {
    const { container } = await show();
    await type(container.querySelector('input')!, 'ab');
    await press(button(container));
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Give the tour a name of at least 3 letters.');
    expect(sheet(alert)).toEqual(await probe(s.error));
    expect(alert.nextElementSibling).toBe(button(container));
    expect(save).not.toHaveBeenCalled();
    expect(button(container).getAttribute('aria-busy')).toBe('false');
  });

  it('clears the last problem as soon as a good name is being saved', async () => {
    save.mockReturnValue(new Promise(() => {}));
    const { container } = await show();
    await type(container.querySelector('input')!, 'ab');
    await press(button(container));
    expect(alertText(container)).toBe('Give the tour a name of at least 3 letters.');
    await type(container.querySelector('input')!, 'abc');
    await press(button(container));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows why saving failed and lets the person try again', async () => {
    save.mockRejectedValue(new Error('You saved 20 tours today. Try again tomorrow.'));
    const { container } = await show();
    await press(button(container));
    expect(alertText(container)).toBe('You saved 20 tours today. Try again tomorrow.');
    expect(button(container).getAttribute('aria-busy')).toBe('false');
    expect(push).not.toHaveBeenCalled();
    save.mockResolvedValue('t-2');
    await press(button(container));
    expect(push.mock.calls).toEqual([['/tour/t-2']]);
  });
});
