import { useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';

import Display from '@/app/d/[slug]';
import { useDisplay } from '@/components/DisplayView';
import { s } from '@/lib/theme';
import { cleanup, render } from '@/testing/web';

const mockScreenOptions = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    Stack: {
      Screen: (props: { options: unknown }) => {
        mockScreenOptions(props.options);
        return null;
      },
    },
    useFocusEffect: (run: () => void) => useEffect(run, [run]),
    useLocalSearchParams: jest.fn(),
  };
});

jest.mock('@/components/DisplayView', () => ({
  DisplayView: (props: Record<string, unknown>) => <div data-testid="display-view" data-props={JSON.stringify(props)} />,
  useDisplay: jest.fn(),
}));

const mockScrollProps = jest.fn();
// The real scroll view, with its props written down on the way in.
jest.mock('react-native-web/dist/exports/ScrollView', () => {
  const Actual = jest.requireActual('react-native-web/dist/exports/ScrollView').default;
  const { createElement } = jest.requireActual('react');
  return {
    __esModule: true,
    default: (props: Record<string, unknown>) => {
      mockScrollProps(props);
      return createElement(Actual, props);
    },
  };
});

const params = useLocalSearchParams as jest.Mock;
const display = useDisplay as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  params.mockReturnValue({ slug: 'candy-cane-lane' });
  display.mockReturnValue({ data: undefined });
});
afterEach(cleanup);

const shown = (container: Element) => JSON.parse(container.querySelector('[data-testid="display-view"]')!.getAttribute('data-props')!);

describe('the page of one display', () => {
  it('loads the display named in the address and shows it, returning to this same page after sign-in', async () => {
    const { container } = await render(<Display />);
    expect(display).toHaveBeenCalledWith('candy-cane-lane');
    expect(shown(container)).toEqual({ slug: 'candy-cane-lane', returnTo: '/d/candy-cane-lane' });
  });

  it('encodes the display name in the return address', async () => {
    params.mockReturnValue({ slug: 'a b/c' });
    const { container } = await render(<Display />);
    expect(shown(container)).toEqual({ slug: 'a b/c', returnTo: '/d/a%20b%2Fc' });
  });

  it('is called "Display" and leaves the header alone while the display loads', async () => {
    document.title = 'before';
    const { container } = await render(<Display />);
    expect(document.title).toBe('Display | Lit & Found');
    expect(mockScreenOptions).not.toHaveBeenCalled();
    expect(container.textContent).toBe('');
  });

  it('is called "Display" when no such display exists', async () => {
    display.mockReturnValue({ data: null });
    await render(<Display />);
    expect(document.title).toBe('Display | Lit & Found');
    expect(mockScreenOptions).not.toHaveBeenCalled();
  });

  it('names the tab and the header after the display once it loads', async () => {
    display.mockReturnValue({ data: { title: 'Candy Cane Lane' } });
    const { container } = await render(<Display />);
    expect(document.title).toBe('Candy Cane Lane | Lit & Found');
    expect(mockScreenOptions).toHaveBeenCalledWith({ title: 'Candy Cane Lane' });
    expect(container.textContent).toBe('');
  });

  it('scrolls on the screen background with padded content, and keeps taps while the keyboard is open', async () => {
    const { container } = await render(<Display />);
    expect(mockScrollProps).toHaveBeenCalledWith(expect.objectContaining({ keyboardShouldPersistTaps: 'handled' }));
    const probe = await render(<ScrollView style={s.screen} contentContainerStyle={s.pad} />);
    const scroll = container.firstElementChild!;
    const expected = probe.container.firstElementChild!;
    expect(scroll.className).toBe(expected.className);
    expect(scroll.firstElementChild!.className).toBe(expected.firstElementChild!.className);
  });
});
