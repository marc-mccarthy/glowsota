import { act } from 'react';
import { Pressable, Text } from 'react-native';

import { ChipRow } from '@/components/ChipRow';
import { cleanup, press, render } from '@/testing/web';

type Observed = (entries: { target: Element }[]) => void;
let observed: Observed = () => {};
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
  constructor(cb: Observed) {
    observed = cb;
  }
  observe() {}
  unobserve() {}
};

const PlatformWeb = jest.requireActual('react-native-web/dist/exports/Platform').default;

async function screenWidth(width: number) {
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: width });
  await act(async () => void window.dispatchEvent(new Event('resize')));
}

/** Tells the row how wide it is and how wide its chips are, as the browser would. */
async function sizes(row: HTMLElement, view: number, content: number) {
  Object.defineProperty(row, 'offsetWidth', { configurable: true, value: view });
  Object.defineProperty(row.firstElementChild!, 'offsetWidth', { configurable: true, value: content });
  await act(async () => {
    observed([{ target: row }, { target: row.firstElementChild! }]);
    jest.advanceTimersByTime(1);
  });
}

async function scrolledTo(row: HTMLElement, x: number) {
  row.scrollLeft = x;
  await act(async () => {
    row.dispatchEvent(new Event('scroll', { bubbles: true }));
    jest.advanceTimersByTime(150);
  });
}

async function show(view = 200, content = 500, x = 0) {
  const out = await render(
    <ChipRow label="Filters" name="filters" testID="row">
      <Pressable accessibilityRole="button"><Text>one</Text></Pressable>
    </ChipRow>,
  );
  const row = out.container.querySelector<HTMLElement>('[data-testid="row"]')!;
  const scroll = jest.fn();
  (row as unknown as { scroll: unknown }).scroll = scroll;
  await sizes(row, view, content);
  if (x) await scrolledTo(row, x);
  const arrow = (side: string) => out.container.querySelector(`[aria-label="Scroll filters ${side}"]`);
  return { ...out, row, scroll, arrow };
}

const arrowStyle = (side: string) =>
  `position: absolute; top: 2px; ${side}: 0px; width: 44px; height: 44px; border-top-left-radius: 22px; border-top-right-radius: 22px; border-bottom-right-radius: 22px; border-bottom-left-radius: 22px; align-items: center; justify-content: center; background-color: rgb(20, 27, 51); border-top-width: 1px; border-right-width: 1px; border-bottom-width: 1px; border-left-width: 1px; border-top-color: rgb(39, 48, 79); border-right-color: rgb(39, 48, 79); border-bottom-color: rgb(39, 48, 79); border-left-color: rgb(39, 48, 79); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);`;

beforeEach(async () => {
  jest.useFakeTimers();
  await screenWidth(1024);
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('ChipRow', () => {
  it('is one sideways row with its name, its chips 8 px apart and no scroll bar', async () => {
    const { row, container } = await show();
    expect(row.getAttribute('aria-label')).toBe('Filters');
    expect(row.textContent).toBe('one');
    expect([...row.classList]).toEqual(expect.arrayContaining(['r-overflowX-lltvgl', 'r-flexDirection-18u37iz', 'r-scrollbarWidth-2eszeu']));
    expect(row.firstElementChild!.getAttribute('style')).toBe('gap: 8px; padding-top: 2px; padding-bottom: 2px;');
    expect(container.firstElementChild!.firstElementChild).toBe(row);
  });

  it('shows no arrow while every chip fits', async () => {
    const { arrow, container } = await show(500, 500);
    expect(arrow('left')).toBeNull();
    expect(arrow('right')).toBeNull();
    expect(container.querySelectorAll('[role="button"]')).toHaveLength(1);
  });

  it('shows only the right arrow at the start of a row with more chips past its end', async () => {
    const { arrow } = await show();
    expect(arrow('left')).toBeNull();
    const right = arrow('right')!;
    expect(right.getAttribute('role')).toBe('button');
    expect(right.getAttribute('tabindex')).toBe('-1');
    expect(right.textContent).toBe('›');
    expect(right.getAttribute('style')).toBe(arrowStyle('right'));
    expect(right.firstElementChild!.getAttribute('style')).toBe('color: rgb(238, 242, 255); font-size: 22px; line-height: 24px;');
  });

  it('shows the left arrow once the row has moved more than a pixel', async () => {
    const { arrow, row } = await show(200, 500, 1);
    expect(arrow('left')).toBeNull();
    await scrolledTo(row, 2);
    const left = arrow('left')!;
    expect(left.getAttribute('role')).toBe('button');
    expect(left.getAttribute('tabindex')).toBe('-1');
    expect(left.textContent).toBe('‹');
    expect(left.getAttribute('style')).toBe(arrowStyle('left'));
    expect(arrow('right')).not.toBeNull();
  });

  it('hides the right arrow within a pixel of the end', async () => {
    const { arrow, row } = await show(200, 500, 298);
    expect(arrow('right')).not.toBeNull();
    await scrolledTo(row, 299);
    expect(arrow('right')).toBeNull();
    expect(arrow('left')).not.toBeNull();
  });

  it('moves three quarters of the row each way, at once', async () => {
    const { arrow, scroll } = await show(200, 500, 100);
    await press(arrow('right')!);
    expect(scroll.mock.calls).toEqual([[{ top: 0, left: 250, behavior: 'auto' }]]);
    await press(arrow('left')!);
    expect(scroll.mock.calls[1]).toEqual([{ top: 0, left: 0, behavior: 'auto' }]);
  });

  it('never moves past either end', async () => {
    const { arrow, scroll, row } = await show(200, 500, 200);
    await press(arrow('right')!);
    expect(scroll.mock.calls[0]).toEqual([{ top: 0, left: 300, behavior: 'auto' }]);
    await press(arrow('left')!);
    expect(scroll.mock.calls[1]).toEqual([{ top: 0, left: 50, behavior: 'auto' }]);
    await scrolledTo(row, 120);
    await press(arrow('left')!);
    expect(scroll.mock.calls[2]).toEqual([{ top: 0, left: 0, behavior: 'auto' }]);
  });

  it('keeps a chip that Tab reaches clear of the arrows', async () => {
    const { row } = await show();
    expect(row.style.getPropertyValue('scroll-padding-inline')).toBe('52px');
    const chip = row.querySelector<HTMLElement>('[role="button"]')!;
    const scrollIntoView = jest.fn();
    chip.scrollIntoView = scrollIntoView;
    await act(async () => chip.focus());
    expect(scrollIntoView.mock.calls).toEqual([[{ block: 'nearest', inline: 'nearest' }]]);
  });

  it('takes focus on a chip the browser cannot scroll to', async () => {
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => errors.push(e.error);
    window.addEventListener('error', onError);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { row } = await show();
    await act(async () => row.querySelector<HTMLElement>('[role="button"]')!.focus());
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('shows arrows from 768 px wide', async () => {
    await screenWidth(768);
    const { arrow } = await show(200, 500, 100);
    expect(arrow('left')).not.toBeNull();
    expect(arrow('right')).not.toBeNull();
  });

  it('leaves a narrower screen to swipe: no arrows, no padding, no scrolling on focus', async () => {
    await screenWidth(767);
    const { arrow, row } = await show(200, 500, 100);
    expect(arrow('left')).toBeNull();
    expect(arrow('right')).toBeNull();
    expect(row.getAttribute('style')).toBeNull();
    const chip = row.querySelector<HTMLElement>('[role="button"]')!;
    const scrollIntoView = jest.fn();
    chip.scrollIntoView = scrollIntoView;
    await act(async () => chip.focus());
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('shows no arrows in the apps, however wide the screen', async () => {
    jest.replaceProperty(PlatformWeb, 'OS', 'ios');
    const { arrow, row } = await show(200, 500, 100);
    expect(arrow('left')).toBeNull();
    expect(arrow('right')).toBeNull();
    expect(row.getAttribute('style')).toBeNull();
  });
});
