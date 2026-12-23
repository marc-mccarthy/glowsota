import { router } from 'expo-router';
import { Text } from 'react-native';

import { Crash } from '@/components/Crash';
import { reportError } from '@/lib/telemetry';
import { s } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('@/lib/telemetry', () => ({ reportError: jest.fn() }));

const report = reportError as jest.Mock;
const replace = router.replace as jest.Mock;

beforeEach(() => jest.clearAllMocks());
afterEach(cleanup);

const BOOM = new Error('boom');
const retry = jest.fn(async () => {});

describe('Crash', () => {
  it('says the screen stopped working, under a heading, with the two ways out', async () => {
    const { container } = await render(<Crash error={BOOM} retry={retry} />);
    const screen = container.querySelector('[data-testid="crash"]') as HTMLElement;
    const [heading, sorry] = [...screen.children] as HTMLElement[];
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.textContent).toBe('Something went wrong');
    expect(sorry.textContent).toBe('Sorry, this screen stopped working. Try again, or go back to the map.');
    expect([...screen.querySelectorAll('[role="button"]')].map((button) => button.textContent)).toEqual(['Try again', 'Back to the map']);
    expect(retry).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('fills the page in the app\'s dark background with its text centered', async () => {
    const { container } = await render(<Crash error={BOOM} retry={retry} />);
    const probe = await render(<><Text style={s.text}>probe</Text><Text style={[s.text, { fontSize: 20 }]}>probe</Text></>);
    const [textClass, headingClass] = [...probe.container.children].map((el) => el.className);
    const screen = container.querySelector('[data-testid="crash"]') as HTMLElement;
    expect(screen.getAttribute('style')).toBe('flex: 1 1 0%; background-color: rgb(11, 16, 32); justify-content: center; align-items: center; padding: 24px 24px 24px 24px; gap: 16px;');
    const [heading, sorry] = [...screen.children] as HTMLElement[];
    expect(heading.className).toBe(headingClass);
    expect(heading.getAttribute('style')).toBe('font-size: 20px; font-weight: 700; text-align: center;');
    expect(sorry.className).toBe(textClass);
    expect(sorry.getAttribute('style')).toBe('text-align: center;');
  });

  it('reports the error once, and again only when a different error arrives', async () => {
    const { rerender } = await render(<Crash error={BOOM} retry={retry} />);
    expect(report.mock.calls).toEqual([[BOOM]]);
    await rerender(<Crash error={BOOM} retry={retry} />);
    expect(report).toHaveBeenCalledTimes(1);
    const other = new Error('again');
    await rerender(<Crash error={other} retry={retry} />);
    expect(report.mock.calls).toEqual([[BOOM], [other]]);
  });

  it('tries the screen again on "Try again" and stays where it is', async () => {
    const { container } = await render(<Crash error={BOOM} retry={retry} />);
    await press(container.querySelectorAll('[role="button"]')[0]);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('goes to the map on "Back to the map" without retrying, as a ghost button', async () => {
    const { container } = await render(<Crash error={BOOM} retry={retry} />);
    const [again, back] = [...container.querySelectorAll('[role="button"]')];
    expect(back.className).not.toBe(again.className);
    await press(back);
    expect(replace.mock.calls).toEqual([['/']]);
    expect(retry).not.toHaveBeenCalled();
  });
});
