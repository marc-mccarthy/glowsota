import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import Me from '@/app/me';
import { supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    Redirect: ({ href }: { href: string }) => <div data-testid="redirect" data-href={href} />,
    useFocusEffect: (run: () => void) => useEffect(run, [run]),
  };
});

let mockConfigured = true;
jest.mock('@/lib/supabase', () => ({
  get configured() {
    return mockConfigured;
  },
  hasEmail: jest.requireActual('@/lib/supabase').hasEmail,
  supabase: { from: jest.fn() },
  useSession: jest.fn(),
}));

const session = useSession as jest.Mock;
const from = supabase.from as jest.Mock;
const select = jest.fn();
const eq = jest.fn();
const single = jest.fn();

const EMAIL = { user: { id: 'me', is_anonymous: false } };
const GUEST = { user: { id: 'guest', is_anonymous: true } };

let client: QueryClient;

// React Query hands results over on a timer, so one turn of the timers lets a finished load reach the screen.
const loaded = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

async function open() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = await render(
    <QueryClientProvider client={client}>
      <Me />
    </QueryClientProvider>,
  );
  await loaded();
  return page;
}

const redirect = (container: Element) => container.querySelector('[data-testid="redirect"]')?.getAttribute('data-href') ?? null;

beforeEach(() => {
  jest.clearAllMocks();
  mockConfigured = true;
  from.mockReturnValue({ select });
  select.mockReturnValue({ eq });
  eq.mockReturnValue({ single });
  single.mockResolvedValue({ data: { handle: 'sparkle' }, error: null });
});
afterEach(cleanup);

describe('the "Profile" shortcut', () => {
  it('names the browser tab "Profile"', async () => {
    session.mockReturnValue(undefined);
    document.title = 'before';
    await open();
    expect(document.title).toBe('Profile | Lit & Found');
  });

  it('waits with a gold spinner on a padded screen, and asks for nothing, until the sign-in state is known', async () => {
    session.mockReturnValue(undefined);
    const { container } = await open();
    const probe = await render(
      <View style={[s.screen, s.pad]}>
        <ActivityIndicator color={c.glow} />
      </View>,
    );
    expect(container.innerHTML).toBe(probe.container.innerHTML);
    expect(container.querySelectorAll('[role="progressbar"]')).toHaveLength(1);
    expect(from).not.toHaveBeenCalled();
  });

  it('sends a signed-out visitor to sign in, and back here after', async () => {
    session.mockReturnValue(null);
    const { container } = await open();
    expect(redirect(container)).toBe('/login?next=%2Fme');
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });

  it('sends a guest without an email to sign in too', async () => {
    session.mockReturnValue(GUEST);
    const { container } = await open();
    expect(redirect(container)).toBe('/login?next=%2Fme');
    expect(from).not.toHaveBeenCalled();
  });

  it('looks up the signed-in person\'s handle and goes to their profile page', async () => {
    session.mockReturnValue(EMAIL);
    single.mockResolvedValue({ data: { handle: 'north pole' }, error: null });
    const { container } = await open();
    expect(from).toHaveBeenCalledWith('profiles');
    expect(select).toHaveBeenCalledWith('handle');
    expect(eq).toHaveBeenCalledWith('id', 'me');
    expect(single).toHaveBeenCalledTimes(1);
    expect(redirect(container)).toBe('/u/north%20pole');
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(client.getQueryData(['my-handle', 'me'])).toBe('north pole');
  });

  it('shows the spinner while the handle loads', async () => {
    session.mockReturnValue(EMAIL);
    single.mockReturnValue(new Promise(() => {}));
    const { container } = await open();
    expect(redirect(container)).toBeNull();
    expect(container.querySelectorAll('[role="progressbar"]')).toHaveLength(1);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[role="button"]')).toBeNull();
  });

  it('asks the database for nothing when the app has none set up', async () => {
    mockConfigured = false;
    session.mockReturnValue(EMAIL);
    const { container } = await open();
    expect(from).not.toHaveBeenCalled();
    expect(redirect(container)).toBeNull();
    expect(container.querySelectorAll('[role="progressbar"]')).toHaveLength(1);
  });

  it('says the profile could not load, as an alert, and loads it again on "Try again"', async () => {
    session.mockReturnValue(EMAIL);
    single.mockResolvedValue({ data: { handle: 'sparkle' }, error: { message: 'down' } });
    const { container } = await open();
    const probe = await render(
      <View style={[s.screen, s.pad]}>
        <Text style={s.error}>probe</Text>
      </View>,
    );
    const screen = container.firstElementChild!;
    expect(screen.className).toBe(probe.container.firstElementChild!.className);
    expect(redirect(container)).toBeNull();
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Could not load your profile. Check your connection.');
    expect(alert.className).toBe(probe.container.firstElementChild!.firstElementChild!.className);
    const buttons = container.querySelectorAll('[role="button"]');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toBe('Try again');
    expect(screen.textContent).toBe('Could not load your profile. Check your connection.Try again');

    single.mockResolvedValue({ data: { handle: 'sparkle' }, error: null });
    await press(buttons[0]);
    await loaded();
    expect(single).toHaveBeenCalledTimes(2);
    expect(redirect(container)).toBe('/u/sparkle');
  });
});
