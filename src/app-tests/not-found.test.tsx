import { router } from 'expo-router';
import { Text, View } from 'react-native';

import NotFound from '@/app/+not-found';
import { s } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { router: { replace: jest.fn() }, useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});

afterEach(cleanup);

describe('the page for a link that leads nowhere', () => {
  it('names the browser tab "Page not found"', async () => {
    document.title = 'before';
    await render(<NotFound />);
    expect(document.title).toBe('Page not found | Lit & Found');
  });

  it('says the link may be old or mistyped, in the body text style on a padded screen', async () => {
    const { container } = await render(<NotFound />);
    const probe = await render(
      <View style={[s.screen, s.pad]}>
        <Text style={s.text}>probe</Text>
      </View>,
    );
    const screen = container.firstElementChild!;
    const message = screen.firstElementChild!;
    expect(message.textContent).toBe('This page is not on Lit & Found. The link may be old or mistyped.');
    expect(screen.className).toBe(probe.container.firstElementChild!.className);
    expect(message.className).toBe(probe.container.firstElementChild!.firstElementChild!.className);
  });

  it('offers one button, "Back to the map", which replaces the page with the map', async () => {
    const { container } = await render(<NotFound />);
    const buttons = container.querySelectorAll('[role="button"]');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toBe('Back to the map');
    expect(router.replace).not.toHaveBeenCalled();
    await press(buttons[0]);
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith('/');
  });
});
