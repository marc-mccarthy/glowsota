import { Link, router, useLocalSearchParams } from 'expo-router';
import { act } from 'react';
import { Text, TextInput, View } from 'react-native';

import Login from '@/app/login';
import { Button } from '@/components/Button';
import { signOut } from '@/lib/push';
import { pushDevice } from '@/lib/pushDevice';
import { sendSignInLink, signInRedirect } from '@/lib/signin';
import { useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { cleanup, press, render, submit, type } from '@/testing/web';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  const Words = jest.requireActual('react-native-web/dist/exports/Text').default;
  return {
    Link: ({ href, style, children }: { href: string; style: object; children: unknown }) => <Words href={href} style={style}>{children}</Words>,
    Redirect: ({ href }: { href: string }) => <div data-testid="redirect" data-href={href} />,
    router: { replace: jest.fn() },
    useFocusEffect: (run: () => void) => useEffect(run, [run]),
    useLocalSearchParams: jest.fn(),
  };
});
jest.mock('@/lib/push', () => ({ signOut: jest.fn() }));
jest.mock('@/lib/pushDevice', () => ({ pushDevice: { platform: 'test-device' } }));
jest.mock('@/lib/signin', () => ({ sendSignInLink: jest.fn(), signInRedirect: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ hasEmail: jest.requireActual('@/lib/supabase').hasEmail, useSession: jest.fn() }));

const params = useLocalSearchParams as jest.Mock;
const session = useSession as jest.Mock;
const send = sendSignInLink as jest.Mock;
const redirectFor = signInRedirect as jest.Mock;

const EMAIL = { user: { id: 'me', is_anonymous: false, email: 'me@example.com' } };
const GUEST = { user: { id: 'guest', is_anonymous: true } };

const box = (container: Element) => container.querySelector('input')!;
const sendButton = (container: Element) => container.querySelector('[role="button"]')!;
const alert = (container: Element) => container.querySelector('[role="alert"]');
const redirect = (container: Element) => container.querySelector('[data-testid="redirect"]')?.getAttribute('data-href') ?? null;

beforeEach(() => {
  jest.clearAllMocks();
  params.mockReturnValue({});
  session.mockReturnValue(null);
  send.mockResolvedValue(undefined);
  redirectFor.mockImplementation((next: string) => `https://app.test${next}`);
});
afterEach(cleanup);

const html = async (ui: React.ReactElement) => (await render(ui)).container.innerHTML;

// A browser's email box drops spaces at the ends by itself; the phone apps hand them over, as this does.
function typeAsPhone(el: HTMLInputElement, text: string) {
  return act(async () => {
    Object.defineProperty(el, 'value', { configurable: true, get: () => text, set: () => {} });
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function typed(email: string) {
  const page = await render(<Login />);
  if (email.trim() === email) await type(box(page.container), email);
  else await typeAsPhone(box(page.container), email);
  return page;
}

describe('the sign-in page for a visitor', () => {
  it('names the browser tab "Sign in"', async () => {
    document.title = 'before';
    await render(<Login />);
    expect(document.title).toBe('Sign in | Lit & Found');
  });

  it('explains why to sign in, on a padded screen', async () => {
    const { container } = await render(<Login />);
    const screen = container.firstElementChild!;
    const probe = await render(
      <View style={[s.screen, s.pad]}>
        <Text style={s.h1}>Sign in to post</Text>
        <Text style={s.dim}>Browsing, stars and check-ins need no account. To add lights, photos or comments, we email you a sign-in link. No password.</Text>
      </View>,
    );
    const expected = probe.container.firstElementChild!;
    expect(screen.className).toBe(expected.className);
    expect(screen.children).toHaveLength(5);
    expect(screen.children[0].outerHTML).toBe(expected.children[0].outerHTML);
    expect(screen.children[1].outerHTML).toBe(expected.children[1].outerHTML);
    expect(redirect(container)).toBeNull();
    expect(alert(container)).toBeNull();
  });

  it('shows "Your email" above an email box that carries the same name', async () => {
    const { container } = await render(<Login />);
    const group = container.firstElementChild!.children[2];
    expect(group.outerHTML).toBe(
      await html(
        <View style={{ gap: 4 }}>
          <Text aria-hidden style={[s.text, { fontWeight: '600' }]}>Your email</Text>
          <TextInput accessibilityLabel="Your email" style={s.input} placeholder="you@example.com" placeholderTextColor={c.dim} autoCapitalize="none" keyboardType="email-address" value="" />
        </View>,
      ),
    );
    expect(group.getAttribute('style')).toBe('gap: 4px;');
    const label = group.children[0];
    expect(label.textContent).toBe('Your email');
    expect(label.getAttribute('aria-hidden')).toBe('true');
    expect(label.getAttribute('style')).toBe('font-weight: 600;');
    const input = box(container);
    expect(input.getAttribute('aria-label')).toBe('Your email');
    expect(input.getAttribute('placeholder')).toBe('you@example.com');
    expect(input.getAttribute('autocapitalize')).toBe('none');
    expect(input.getAttribute('type')).toBe('email');
    expect(input.getAttribute('style')).toBe(`--placeholderTextColor: ${c.dim};`);
    expect(input.value).toBe('');
  });

  it('shows what was typed in the box', async () => {
    const { container } = await typed('me@example.com');
    expect(box(container).value).toBe('me@example.com');
  });

  it('ends with the rules link and the age limit', async () => {
    const { container } = await render(<Login />);
    const line = container.firstElementChild!.children[4];
    expect(line.textContent).toBe('By signing in you agree to the rules. You must be 13 or older.');
    expect(line.outerHTML).toBe(
      await html(
        <Text style={s.dim}>
          By signing in you agree to the <Link href="/about" style={s.link}>rules</Link>. You must be 13 or older.
        </Text>,
      ),
    );
    const link = line.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/about');
    expect(link.textContent).toBe('rules');
    expect(link.className).not.toBe('css-text-146c3p1');
  });

  it('offers one button, "Email me a link", that is off until an email is typed', async () => {
    const { container } = await render(<Login />);
    const buttons = container.querySelectorAll('[role="button"]');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].outerHTML).toBe(await html(<Button title="Email me a link" busy={false} disabled />));
    expect(buttons[0].textContent).toBe('Email me a link');
    expect(buttons[0].getAttribute('aria-disabled')).toBe('true');
    expect(buttons[0].getAttribute('aria-busy')).toBe('false');
  });

  it.each([
    ['a@b.c', true],
    ['ab@cd.ef', true],
    ['  me@example.com  ', true],
    ['', false],
    ['me@example', false],
    ['me@examplecom', false],
    ['me@exampleXcom', false],
    ['@example.com', false],
    ['me@.com', false],
    ['me@example.', false],
    ['meexample.com', false],
    ['my name@example.com', false],
    ['me@example.com then', false],
    ['me@exa mple.com', false],
    ['a@b', false],
    [' @ . ', false],
  ])('for "%s" the send button is on: %s', async (email, on) => {
    const { container } = await typed(email);
    expect(sendButton(container).getAttribute('aria-disabled')).toBe(on ? null : 'true');
  });

  it('sends the link to the trimmed email, returning to the map, for a signed-out visitor', async () => {
    const { container } = await typed('  me@example.com ');
    expect(send).not.toHaveBeenCalled();
    await press(sendButton(container));
    expect(redirectFor).toHaveBeenCalledWith('/');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('me@example.com', 'https://app.test/', null);
  });

  it('returns to the page that asked for the sign-in', async () => {
    params.mockReturnValue({ next: '/add?x=1' });
    const { container } = await typed('me@example.com');
    expect(redirect(container)).toBeNull();
    await press(sendButton(container));
    expect(send).toHaveBeenCalledWith('me@example.com', 'https://app.test/add?x=1', null);
  });

  it('never returns to another site', async () => {
    params.mockReturnValue({ next: 'https://evil.example/' });
    const { container } = await typed('me@example.com');
    await press(sendButton(container));
    expect(send).toHaveBeenCalledWith('me@example.com', 'https://app.test/', null);
  });

  it('passes a guest\'s own session along, so their stars stay theirs, and keeps the form up', async () => {
    session.mockReturnValue(GUEST);
    params.mockReturnValue({ next: '/add' });
    const { container } = await typed('me@example.com');
    expect(redirect(container)).toBeNull();
    expect(container.textContent).toContain('Sign in to post');
    await press(sendButton(container));
    expect(send).toHaveBeenCalledWith('me@example.com', 'https://app.test/add', GUEST);
  });

  it('sends on Enter in the email box', async () => {
    const { container } = await typed('me@example.com');
    await submit(box(container));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('me@example.com', 'https://app.test/', null);
  });

  it('is busy while the link is sent, and a second press sends nothing more', async () => {
    send.mockReturnValue(new Promise(() => {}));
    const { container } = await typed('me@example.com');
    await press(sendButton(container));
    expect(sendButton(container).getAttribute('aria-busy')).toBe('true');
    expect(sendButton(container).getAttribute('aria-label')).toBe('Email me a link');
    await press(sendButton(container));
    expect(send).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain('Check ');
  });

  it('says to check the trimmed email once the link is sent, in place of the form', async () => {
    const { container } = await typed(' me@example.com ');
    await press(sendButton(container));
    const screen = container.firstElementChild!;
    expect(screen.children).toHaveLength(3);
    expect(screen.children[0].textContent).toBe('Sign in to post');
    expect(screen.children[2].outerHTML).toBe(await html(<Text style={s.text}>Check me@example.com for your sign-in link, then come back to this tab.</Text>));
    expect(screen.children[2].textContent).toBe('Check me@example.com for your sign-in link, then come back to this tab.');
    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelector('[role="button"]')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
  });

  it('shows why the link could not be sent, as an alert between the box and the button, and lets the person try again', async () => {
    send.mockRejectedValue(new Error('Too many emails. Try again in a minute.'));
    const { container } = await typed('me@example.com');
    await press(sendButton(container));
    const screen = container.firstElementChild!;
    expect(screen.children).toHaveLength(6);
    expect(screen.children[3].outerHTML).toBe(await html(<Text style={s.error} role="alert">Too many emails. Try again in a minute.</Text>));
    expect(alert(container)!.textContent).toBe('Too many emails. Try again in a minute.');
    expect(container.textContent).not.toContain('Check ');
    expect(box(container).value).toBe('me@example.com');
    expect(sendButton(container).getAttribute('aria-busy')).toBe('false');

    send.mockReturnValue(new Promise(() => {}));
    await press(sendButton(container));
    expect(send).toHaveBeenCalledTimes(2);
    expect(alert(container)).toBeNull();
    expect(sendButton(container).getAttribute('aria-busy')).toBe('true');
  });

  it('shows a failure that is not an Error as its text', async () => {
    send.mockRejectedValue('offline');
    const { container } = await typed('me@example.com');
    await press(sendButton(container));
    expect(alert(container)!.textContent).toBe('offline');
  });

  it('shows the message of an Error, not its name', async () => {
    send.mockRejectedValue(new TypeError('Failed to fetch'));
    const { container } = await typed('me@example.com');
    await press(sendButton(container));
    expect(alert(container)!.textContent).toBe('Failed to fetch');
  });
});

describe('the sign-in page for someone already signed in with email', () => {
  beforeEach(() => session.mockReturnValue(EMAIL));

  it('goes straight to the page that asked for the sign-in', async () => {
    params.mockReturnValue({ next: '/add' });
    const { container } = await render(<Login />);
    expect(redirect(container)).toBe('/add');
    expect(container.textContent).toBe('');
  });

  it('goes to the map instead of another site', async () => {
    params.mockReturnValue({ next: '//evil.example' });
    const { container } = await render(<Login />);
    expect(redirect(container)).toBe('/');
  });

  it('says who is signed in when no page asked, without the form', async () => {
    const { container } = await render(<Login />);
    expect(redirect(container)).toBeNull();
    expect(container.querySelector('input')).toBeNull();
    expect(container.innerHTML).toBe(
      await html(
        <View style={[s.screen, s.pad]}>
          <Text style={s.text}>Signed in as me@example.com</Text>
          <Button title="Add a display" />
          <Button title="Sign out" ghost />
        </View>,
      ),
    );
    const screen = container.firstElementChild!;
    expect(screen.children[0].textContent).toBe('Signed in as me@example.com');
    expect([...container.querySelectorAll('[role="button"]')].map((b) => b.textContent)).toEqual(['Add a display', 'Sign out']);
  });

  it('opens the add page in place of this one from "Add a display"', async () => {
    const { container } = await render(<Login />);
    await press(container.querySelectorAll('[role="button"]')[0]);
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith('/add');
    expect(signOut).not.toHaveBeenCalled();
  });

  it('signs out, with this device\'s alerts, from "Sign out"', async () => {
    const { container } = await render(<Login />);
    await press(container.querySelectorAll('[role="button"]')[1]);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith(pushDevice);
    expect(router.replace).not.toHaveBeenCalled();
  });
});
