import { Text } from 'react-native';

import { ActionNote, type Note } from '@/components/ActionNote';
import { s } from '@/lib/theme';
import { cleanup, render } from '@/testing/web';

afterEach(cleanup);

const SAVED: Note = { text: 'Saved.', spot: 'hours', error: false };
const FAILED: Note = { text: 'Could not save.', spot: 'hours', error: true };

async function classesOf(style: object) {
  const { container } = await render(<Text style={style}>probe</Text>);
  return container.firstElementChild!.className;
}

describe('ActionNote', () => {
  it('keeps an empty, polite status region on the page when there is no note', async () => {
    const { container } = await render(<ActionNote note={null} spot="hours" />);
    const status = container.querySelector('[role="status"]')!;
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.childElementCount).toBe(0);
    expect(container.textContent).toBe('');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(status.parentElement!.childElementCount).toBe(1);
  });

  it('shows a success message once, inside the status region, as a card with 8 px above it', async () => {
    const { container } = await render(<ActionNote note={SAVED} spot="hours" />);
    const status = container.querySelector('[role="status"]')!;
    expect(status.textContent).toBe('Saved.');
    expect(container.textContent).toBe('Saved.');
    const message = status.firstElementChild as HTMLElement;
    expect(message.getAttribute('style')).toBe('margin-top: 8px;');
    expect(message.className).toBe(await classesOf([s.card, s.text]));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows a quiet success message once, outside the status region', async () => {
    const { container } = await render(<ActionNote note={SAVED} spot="hours" quiet />);
    const status = container.querySelector('[role="status"]')!;
    expect(status.childElementCount).toBe(0);
    expect(container.textContent).toBe('Saved.');
    const message = status.nextElementSibling as HTMLElement;
    expect(message.textContent).toBe('Saved.');
    expect(message.getAttribute('style')).toBe('margin-top: 8px;');
    expect(message.className).toBe(await classesOf([s.card, s.text]));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows an error once as an alert in the error color, never in the status region', async () => {
    const { container } = await render(<ActionNote note={FAILED} spot="hours" />);
    expect(container.querySelector('[role="status"]')!.childElementCount).toBe(0);
    expect(container.textContent).toBe('Could not save.');
    const alert = container.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toBe('Could not save.');
    expect(alert.getAttribute('style')).toBe('margin-top: 8px;');
    expect(alert.className).toBe(await classesOf(s.error));
  });

  it('shows a quiet error once, as an alert only', async () => {
    const { container } = await render(<ActionNote note={FAILED} spot="hours" quiet />);
    expect(container.textContent).toBe('Could not save.');
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Could not save.');
  });

  it.each([SAVED, FAILED])('shows nothing for a note that belongs to another spot', async (note) => {
    const { container } = await render(<ActionNote note={note} spot="photo" />);
    expect(container.textContent).toBe('');
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
