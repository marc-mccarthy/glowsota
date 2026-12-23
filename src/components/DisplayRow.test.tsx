import { act } from 'react';
import { Text } from 'react-native';

import { DisplayRow } from '@/components/DisplayRow';
import { s } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

jest.mock('@/lib/supabase', () => ({ photoUrl: (p: string | null) => (p ? `https://cdn.test/${p}` : undefined) }));

const ROW = { id: 'a1', slug: 'candy-lane', title: 'Candy Lane', lng: 1, lat: 2, lit_state: 'lit' as const, confirmed: true, like_count: 3, thumb: 't.jpg' };
const CARD = 'rgb(20, 27, 51)';
const GLOW = 'rgb(255, 209, 102)';
const CLEAR = 'rgba(0, 0, 0, 0)';

const box = (fill: string, line: string) =>
  `flex-direction: row; gap: 12px; align-items: center; padding: 8px 8px 8px 8px; min-height: 64px; border-top-left-radius: 12px; border-top-right-radius: 12px; border-bottom-right-radius: 12px; border-bottom-left-radius: 12px; background-color: ${fill}; border-top-width: 1px; border-right-width: 1px; border-bottom-width: 1px; border-left-width: 1px; border-top-color: ${line}; border-right-color: ${line}; border-bottom-color: ${line}; border-left-color: ${line};`;

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object) {
  const { container } = await render(<Text style={style}>x</Text>);
  return sheet(container.firstElementChild!);
}

const fire = (el: Element, type: string) => act(async () => void el.dispatchEvent(new MouseEvent(type, { bubbles: type !== 'mouseenter' && type !== 'mouseleave' })));

let errors: unknown[] = [];
const onError = (e: ErrorEvent) => errors.push(e.error);

beforeEach(() => {
  errors = [];
  window.addEventListener('error', onError);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  window.removeEventListener('error', onError);
  jest.restoreAllMocks();
});

describe('DisplayRow', () => {
  it('is a button named for the display and its line, and opens the row it shows', async () => {
    const onOpen = jest.fn();
    const { container } = await render(<DisplayRow row={{ ...ROW, meters: 5000 }} testID="near-row-candy-lane" onOpen={onOpen} />);
    const button = container.querySelector('[data-testid="near-row-candy-lane"]')!;
    expect(container.children).toHaveLength(1);
    expect(button.getAttribute('role')).toBe('button');
    expect(button.getAttribute('aria-label')).toBe('Candy Lane, 3.1 mi · Lit tonight · ★ 3');
    await press(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith({ ...ROW, meters: 5000 });
  });

  it('shows the title in bold and the line in gold while lit', async () => {
    const { container } = await render(<DisplayRow row={ROW} testID="r" onOpen={jest.fn()} />);
    const words = container.querySelector('button')!.lastElementChild!;
    expect(words.getAttribute('style')).toBe('flex: 1 1 0%; gap: 2px;');
    const [title, line] = [...words.children];
    expect(title.textContent).toBe('Candy Lane');
    expect(title.getAttribute('style')).toBe('font-weight: 600;');
    expect(sheet(title)).toEqual(expect.arrayContaining(await probe(s.text)));
    expect(sheet(title)).toContain('r-whiteSpace-3s2u2q');
    expect(line.textContent).toBe('Lit tonight · ★ 3');
    expect(line.getAttribute('style')).toBe(`color: ${GLOW};`);
    expect(sheet(line)).toEqual(await probe([s.dim, { color: GLOW }]));
  });

  it('keeps the line dim when the display is not lit', async () => {
    const { container } = await render(<DisplayRow row={{ ...ROW, lit_state: 'dark' }} testID="r" onOpen={jest.fn()} />);
    const line = container.querySelector('button')!.lastElementChild!.lastElementChild!;
    expect(line.textContent).toBe('Dark tonight · ★ 3');
    expect(line.getAttribute('style')).toBeNull();
    expect(sheet(line)).toEqual(await probe(s.dim));
  });

  it('has a clear box until it is hovered, then a card with a line around it', async () => {
    const { container, rerender } = await render(<DisplayRow row={ROW} testID="r" onOpen={jest.fn()} />);
    const button = container.querySelector('button')!;
    expect(button.getAttribute('style')).toBe(box(CLEAR, CLEAR));
    await rerender(<DisplayRow row={ROW} testID="r" onOpen={jest.fn()} hovered />);
    expect(button.getAttribute('style')).toBe(box(CARD, 'rgb(39, 48, 79)'));
  });

  it('shows the photo, cropped to a square, when there is one', async () => {
    const { container } = await render(<DisplayRow row={ROW} testID="r" onOpen={jest.fn()} />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://cdn.test/t.jpg');
    expect(img.getAttribute('alt')).toBe('Photo of Candy Lane');
    expect(img.style.objectFit).toBe('cover');
    expect(container.querySelector('[data-expoimage]')!.getAttribute('style')).toBe(
      'overflow-x: hidden; overflow-y: hidden; width: 56px; height: 56px; border-top-left-radius: 8px; border-top-right-radius: 8px; border-bottom-right-radius: 8px; border-bottom-left-radius: 8px;',
    );
    expect(container.querySelector('button')!.children).toHaveLength(2);
  });

  it.each([
    ['lit', GLOW],
    ['dark', 'rgb(91, 103, 136)'],
    ['unknown', 'rgb(244, 162, 97)'],
  ] as const)('shows a %s dot in its own color when there is no photo', async (lit_state, color) => {
    const { container } = await render(<DisplayRow row={{ ...ROW, thumb: null, lit_state }} testID="r" onOpen={jest.fn()} />);
    expect(container.querySelector('img')).toBeNull();
    const tile = container.querySelector('button')!.firstElementChild!;
    expect(tile.getAttribute('style')).toBe(
      `width: 56px; height: 56px; border-top-left-radius: 8px; border-top-right-radius: 8px; border-bottom-right-radius: 8px; border-bottom-left-radius: 8px; background-color: ${CARD}; align-items: center; justify-content: center;`,
    );
    expect(tile.firstElementChild!.getAttribute('style')).toBe(
      `width: 14px; height: 14px; border-top-left-radius: 7px; border-top-right-radius: 7px; border-bottom-right-radius: 7px; border-bottom-left-radius: 7px; background-color: ${color};`,
    );
  });

  it('tells the list which row the pointer or the keyboard is on, and when it leaves', async () => {
    const onHover = jest.fn();
    const { container } = await render(<DisplayRow row={ROW} testID="r" onOpen={jest.fn()} onHover={onHover} />);
    const button = container.querySelector('button')!;
    await fire(button, 'mouseenter');
    expect(onHover.mock.calls).toEqual([['a1']]);
    await fire(button, 'mouseleave');
    expect(onHover.mock.calls).toEqual([['a1'], [null]]);
    await act(async () => button.focus());
    expect(onHover.mock.calls).toEqual([['a1'], [null], ['a1']]);
    await act(async () => button.blur());
    expect(onHover.mock.calls).toEqual([['a1'], [null], ['a1'], [null]]);
  });

  it('takes the pointer and the keyboard without a hover listener', async () => {
    const { container } = await render(<DisplayRow row={ROW} testID="r" onOpen={jest.fn()} />);
    const button = container.querySelector('button')!;
    await fire(button, 'mouseenter');
    await fire(button, 'mouseleave');
    await act(async () => button.focus());
    await act(async () => button.blur());
    expect(errors).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });
});
