import type { ComponentType } from 'react';

type Web = typeof import('@/testing/web');

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});

const before = process.env.EXPO_PUBLIC_CONTACT_EMAIL;
let web: Web;

// The contact address is read once when the screen's file loads, so each test loads a fresh copy.
function load(contact: string | undefined) {
  jest.resetModules();
  if (contact === undefined) delete process.env.EXPO_PUBLIC_CONTACT_EMAIL;
  else process.env.EXPO_PUBLIC_CONTACT_EMAIL = contact;
  web = jest.requireActual<Web>('@/testing/web');
  // The same copies the screen gets: Babel points `react-native` imports at these files.
  const ScrollView = jest.requireActual<{ default: typeof import('react-native').ScrollView }>('react-native-web/dist/exports/ScrollView').default;
  const Text = jest.requireActual<{ default: typeof import('react-native').Text }>('react-native-web/dist/exports/Text').default;
  const { s } = jest.requireActual<typeof import('@/lib/theme')>('@/lib/theme');
  const About = (jest.requireActual('@/app/about') as { default: ComponentType }).default;
  return { About, ScrollView, Text, s };
}

afterEach(() => {
  web.cleanup();
  if (before === undefined) delete process.env.EXPO_PUBLIC_CONTACT_EMAIL;
  else process.env.EXPO_PUBLIC_CONTACT_EMAIL = before;
});

describe('the About and rules page', () => {
  it('names the browser tab "About and rules"', async () => {
    const { About } = load(undefined);
    document.title = 'before';
    await web.render(<About />);
    expect(document.title).toBe('About and rules | Lit & Found');
  });

  it('is a named region that takes Tab, so a keyboard can scroll it', async () => {
    const { About } = load(undefined);
    const { container } = await web.render(<About />);
    const region = container.firstElementChild!;
    expect(region.getAttribute('role')).toBe('region');
    expect(region.getAttribute('aria-label')).toBe('About and rules');
    expect(region.getAttribute('tabindex')).toBe('0');
  });

  it('uses the screen style for the page and the padded column for its content', async () => {
    const { About, ScrollView, s } = load(undefined);
    const { container } = await web.render(<About />);
    const probe = await web.render(<ScrollView style={s.screen} contentContainerStyle={s.pad} />);
    const region = container.firstElementChild!;
    const expected = probe.container.firstElementChild!;
    expect(region.className).toBe(expected.className);
    expect(region.firstElementChild!.className).toBe(expected.firstElementChild!.className);
  });

  it('shows every section in order, each in its own text style', async () => {
    const { About, Text, s } = load(undefined);
    const { container } = await web.render(<About />);
    const probe = await web.render(
      <>
        <Text style={s.h1}>h1</Text>
        <Text style={s.h2}>h2</Text>
        <Text style={s.text}>text</Text>
        <Text style={s.dim}>dim</Text>
      </>,
    );
    const [h1, h2, text, dim] = [...probe.container.children].map((el) => el.className);
    const lines = [...container.firstElementChild!.firstElementChild!.children].map((el) => [el.className, el.textContent]);
    expect(lines).toEqual([
      [h1, 'Lit & Found beta'],
      [text, 'A shared map of holiday lights: find displays near you, plan a lights route, add the displays you know, and tap Lit tonight when you pass one.'],
      [h2, 'Rules'],
      [text, 'Post only light displays that are meant to be seen from the street. No photos of people, license plates or the inside of homes. No harassment, spam or offensive content: it is removed and the account is closed.'],
      [h2, 'Is your home listed and you want it gone?'],
      [text, 'Open the listing, choose Report this listing, then This is my home, remove it. It is hidden at once and stays off the map.'],
      [h2, 'Visiting'],
      [text, 'Stay on the street, keep driveways clear, and treat lights-off as closed.'],
      [h2, 'Privacy'],
      [text, 'Your email is used only to sign you in, and nobody else can see it. Check-in locations are never stored. To keep the map safe, new listings, photos and comments are checked automatically by the OpenAI moderation service, which sees only the post itself, never your email or account.'],
      [h2, 'Contact'],
      [text, 'Reports are reviewed within 24 hours. To delete your account and everything you posted, open your profile and choose Delete my account.'],
      [dim, 'Map data from OpenStreetMap, tiles by OpenFreeMap.'],
    ]);
    expect(new Set([h1, h2, text, dim]).size).toBe(4);
  });

  it('leads the Contact section with the contact address when one is set', async () => {
    const { About } = load('help@example.com');
    const { container } = await web.render(<About />);
    const lines = [...container.firstElementChild!.firstElementChild!.children].map((el) => el.textContent);
    expect(lines[11]).toBe('help@example.com. Reports are reviewed within 24 hours. To delete your account and everything you posted, open your profile and choose Delete my account.');
  });
});
