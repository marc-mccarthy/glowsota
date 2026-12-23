import { act } from 'react';
import { Animated, Pressable, ScrollView, Text, TextInput } from 'react-native';

import { Sheet } from '@/components/Sheet';
import type { Snap } from '@/lib/mapView';
import { useReducedMotion } from '@/lib/motion';
import { cleanup, press, render } from '@/testing/web';

jest.mock('@/lib/motion', () => ({ useReducedMotion: jest.fn() }));

const reducedMotion = useReducedMotion as jest.Mock;
const scroll = jest.fn();
const rowPress = jest.fn();

// For an 800 px window the stops are: peek 148, half 400, full 680.
const WINDOW = 800;
const T0 = 5000;

beforeEach(() => {
  jest.clearAllMocks();
  reducedMotion.mockReturnValue(true);
  (HTMLElement.prototype as { scroll?: unknown }).scroll = scroll;
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  delete (HTMLElement.prototype as { scroll?: unknown }).scroll;
});

type Extra = { peek?: number; windowHeight?: number };

const sheetOf = (snap: Snap, onSnap: (snap: Snap) => void, extra: Extra = {}) => (
  <Sheet snap={snap} onSnap={onSnap} windowHeight={WINDOW} {...extra} header={<><Text testID="head">Candy Lane</Text><a href="#candy-lane" data-testid="link">Open</a></>}>
    <Pressable testID="row" onPress={rowPress}><Text>First row</Text></Pressable>
    <TextInput testID="box" />
  </Sheet>
);

async function show(snap: Snap, extra: Extra = {}) {
  const onSnap = jest.fn();
  const page = await render(sheetOf(snap, onSnap, extra));
  const find = (id: string) => page.container.querySelector(`[data-testid="${id}"]`) as HTMLElement;
  const sheet = find('sheet');
  const [dragArea, content] = [...sheet.children] as HTMLElement[];
  return {
    ...page, onSnap, sheet, dragArea, content, find,
    head: find('head'), handle: find('sheet-handle'), row: find('row'), scroller: content.firstElementChild as HTMLElement,
    height: () => sheet.style.height,
    show: (next: Snap, nextExtra: Extra = extra, nextOnSnap: (snap: Snap) => void = onSnap) => page.rerender(sheetOf(next, nextOnSnap, nextExtra)),
  };
}

function mouse(type: 'mousedown' | 'mousemove' | 'mouseup', target: EventTarget, x: number, y: number, at: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'mouseup' ? 0 : 1, clientX: x, clientY: y });
  Object.defineProperties(event, { pageX: { value: x }, pageY: { value: y }, timeStamp: { value: at } });
  act(() => void target.dispatchEvent(event));
}

const down = (target: EventTarget, x: number, y: number, at = T0) => mouse('mousedown', target, x, y, at);
const move = (target: EventTarget, x: number, y: number, at = T0) => mouse('mousemove', target, x, y, at);
const up = (target: EventTarget, x: number, y: number, at = T0) => mouse('mouseup', target, x, y, at);

// Finger 7 is one no test presses down, so react-native-web has no start on record for it.
function touch(type: 'touchmove' | 'touchend', target: EventTarget, x: number, y: number) {
  const finger = { identifier: 7, target, clientX: x, clientY: y, pageX: x, pageY: y };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, { touches: { value: type === 'touchend' ? [] : [finger] }, changedTouches: { value: [finger] }, timeStamp: { value: T0 } });
  act(() => void target.dispatchEvent(event));
}

function send(target: EventTarget, event: Event) {
  act(() => void target.dispatchEvent(event));
  return event;
}

const wheel = (target: EventTarget, init: WheelEventInit) => send(target, new WheelEvent('wheel', { bubbles: true, ...init }));
const dragStart = (target: EventTarget) => send(target, new Event('dragstart', { bubbles: true, cancelable: true }));
const click = (target: EventTarget) => send(target, new MouseEvent('click', { bubbles: true, cancelable: true }));

const setPlatform = (os: string) => jest.replaceProperty(jest.requireActual('react-native-web/dist/exports/Platform').default, 'OS', os);

describe('Sheet', () => {
  describe('what it shows', () => {
    it('is a rounded dark panel pinned to the bottom, with the header above the scrolling content', async () => {
      const { sheet, dragArea, content, handle, scroller } = await show('half');
      const line = ['top', 'right', 'bottom', 'left'].map((side) => `border-${side}-color: rgb(39, 48, 79);`).join(' ');
      expect(sheet.getAttribute('style')).toBe(
        `position: absolute; left: 0px; right: 0px; bottom: 0px; background-color: rgb(11, 16, 32); border-top-left-radius: 16px; border-top-right-radius: 16px; border-top-width: 1px; ${line} overflow-x: hidden; overflow-y: hidden; height: 400px;`,
      );
      expect(dragArea.getAttribute('style')).toBe('padding-right: 16px; padding-left: 16px; padding-bottom: 8px;');
      expect(dragArea.textContent).toBe('Candy LaneOpen');
      expect(handle.parentElement).toBe(dragArea);
      expect(handle.getAttribute('role')).toBe('button');
      expect(handle.getAttribute('style')).toBe('align-self: center; width: 88px; height: 44px; align-items: center; justify-content: center;');
      const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => `border-${corner}-radius: 3px;`).join(' ');
      expect(handle.firstElementChild!.getAttribute('style')).toBe(`width: 40px; height: 5px; ${corners} background-color: rgb(159, 176, 208);`);
      expect(content.getAttribute('style')).toBe('flex: 1 1 0%;');
      expect(content.textContent).toBe('First row');
      expect(scroller.firstElementChild!.getAttribute('style')).toBe('padding-right: 16px; padding-left: 16px; padding-bottom: 32px; gap: 12px;');
    });

    it.each([['peek', '148px'], ['half', '400px'], ['full', '680px']] as const)('opens at the %s stop, %s tall', async (snap, tall) => {
      const { height } = await show(snap);
      expect(height()).toBe(tall);
    });

    it('uses a taller peek when given one', async () => {
      const { height } = await show('peek', { peek: 300 });
      expect(height()).toBe('300px');
    });

    it('lets the content scroll only at full', async () => {
      const probe = await render(<><ScrollView /><ScrollView scrollEnabled={false} /></>);
      const [free, locked] = [...probe.container.children].map((el) => el.className);
      expect(free).not.toBe(locked);
      const page = await show('half');
      expect(page.scroller.className).toBe(locked);
      await page.show('full');
      expect(page.scroller.className).toBe(free);
      await page.show('peek');
      expect(page.scroller.className).toBe(locked);
    });
  });

  describe('the handle', () => {
    it.each([['peek', 'Expand the panel', 'half'], ['half', 'Expand the panel', 'full'], ['full', 'Collapse the panel', 'peek']] as const)(
      'at %s is named "%s" and a tap asks for %s',
      async (snap, name, next) => {
        const { handle, onSnap } = await show(snap);
        expect(handle.getAttribute('aria-label')).toBe(name);
        await press(handle);
        expect(onSnap.mock.calls).toEqual([[next]]);
      },
    );
  });

  describe('moving between stops', () => {
    it('glides to a new stop in 200 ms without the native driver', async () => {
      reducedMotion.mockReturnValue(false);
      const timing = jest.spyOn(Animated, 'timing');
      const page = await show('peek');
      expect(timing.mock.calls.map((call) => call[1])).toEqual([{ toValue: 148, duration: 200, useNativeDriver: false }]);
      await page.show('full');
      expect(timing.mock.calls.map((call) => call[1])).toEqual([
        { toValue: 148, duration: 200, useNativeDriver: false },
        { toValue: 680, duration: 200, useNativeDriver: false },
      ]);
      expect(page.height()).toBe('680px');
    });

    it('jumps to the new stop at once with reduced motion', async () => {
      const timing = jest.spyOn(Animated, 'timing');
      const page = await show('peek');
      await page.show('half');
      expect(timing.mock.calls.map((call) => call[1])).toEqual([
        { toValue: 148, duration: 0, useNativeDriver: false },
        { toValue: 400, duration: 0, useNativeDriver: false },
      ]);
      expect(page.height()).toBe('400px');
    });

    it('starts gliding again once reduced motion is turned off', async () => {
      const timing = jest.spyOn(Animated, 'timing');
      const page = await show('half');
      reducedMotion.mockReturnValue(false);
      await page.show('half');
      expect(timing.mock.calls.map((call) => call[1])).toEqual([
        { toValue: 400, duration: 0, useNativeDriver: false },
        { toValue: 400, duration: 200, useNativeDriver: false },
      ]);
    });

    it('follows a new window height and a new peek', async () => {
      const page = await show('full');
      await page.show('full', { windowHeight: 1000 });
      expect(page.height()).toBe('880px');
      await page.show('peek', { windowHeight: 1000 });
      expect(page.height()).toBe('148px');
      await page.show('peek', { windowHeight: 1000, peek: 300 });
      expect(page.height()).toBe('300px');
    });

    it('does not animate again when nothing changed', async () => {
      const timing = jest.spyOn(Animated, 'timing');
      const page = await show('half');
      await page.show('half');
      expect(timing).toHaveBeenCalledTimes(1);
    });
  });

  describe('scrolling back to the top', () => {
    const TOP = { top: 0, left: 0, behavior: 'auto' };

    it('puts the content back at the top, without animation, whenever the sheet is below full', async () => {
      const page = await show('half');
      expect(scroll.mock.calls).toEqual([[TOP]]);
      expect(scroll.mock.contexts[0]).toBe(page.scroller);
      await page.show('peek');
      expect(scroll.mock.calls).toEqual([[TOP], [TOP]]);
    });

    it('leaves the scroll position alone at full, and resets it on the way back down', async () => {
      const page = await show('full');
      expect(scroll).not.toHaveBeenCalled();
      await page.show('full');
      expect(scroll).not.toHaveBeenCalled();
      await page.show('half');
      expect(scroll.mock.calls).toEqual([[TOP]]);
      await page.show('half');
      expect(scroll).toHaveBeenCalledTimes(1);
    });
  });

  describe('the mouse wheel', () => {
    it('raises the sheet to full when the wheel scrolls down over the content below full', async () => {
      const { content, row, onSnap } = await show('half');
      wheel(row, { deltaY: 1 });
      expect(onSnap.mock.calls).toEqual([['full']]);
      wheel(content, { deltaY: 5, deltaX: -4 });
      wheel(content, { deltaY: 5, deltaX: 4 });
      expect(onSnap.mock.calls).toEqual([['full'], ['full'], ['full']]);
    });

    it.each([
      ['up', { deltaY: -5 }],
      ['not at all', { deltaY: 0 }],
      ['down while pinch-zooming', { deltaY: 5, ctrlKey: true }],
      ['as far right as down', { deltaY: 5, deltaX: 5 }],
      ['as far left as down', { deltaY: 5, deltaX: -5 }],
      ['mostly sideways', { deltaY: 5, deltaX: -6 }],
    ])('does nothing when the wheel scrolls %s', async (_, init) => {
      const { content, onSnap } = await show('peek');
      wheel(content, init);
      expect(onSnap).not.toHaveBeenCalled();
    });

    it('does nothing over the header', async () => {
      const { head, onSnap } = await show('half');
      wheel(head, { deltaY: 5 });
      expect(onSnap).not.toHaveBeenCalled();
    });

    it('listens passively, and only below full', async () => {
      const add = jest.spyOn(EventTarget.prototype, 'addEventListener');
      const remove = jest.spyOn(EventTarget.prototype, 'removeEventListener');
      const page = await show('full');
      const wheels = (spy: jest.SpyInstance) => spy.mock.calls.filter((call, i) => call[0] === 'wheel' && spy.mock.contexts[i] === page.content);
      expect(wheels(add)).toEqual([]);
      wheel(page.content, { deltaY: 5 });
      expect(page.onSnap).not.toHaveBeenCalled();

      await page.show('half');
      expect(wheels(add)).toEqual([['wheel', expect.any(Function), { passive: true }]]);
      wheel(page.content, { deltaY: 5 });
      expect(page.onSnap.mock.calls).toEqual([['full']]);

      await page.show('full');
      expect(wheels(remove)).toEqual([['wheel', wheels(add)[0][1]]]);
      wheel(page.content, { deltaY: 5 });
      expect(page.onSnap).toHaveBeenCalledTimes(1);
    });

    it('tells the newest onSnap', async () => {
      const page = await show('half');
      const newer = jest.fn();
      await page.show('half', {}, newer);
      wheel(page.content, { deltaY: 5 });
      expect(newer.mock.calls).toEqual([['full']]);
      expect(page.onSnap).not.toHaveBeenCalled();
    });

    it('stops listening when the sheet goes away', async () => {
      const { content, onSnap, unmount } = await show('half');
      unmount();
      wheel(content, { deltaY: 5 });
      expect(onSnap).not.toHaveBeenCalled();
    });

    it('is not listened for outside the web', async () => {
      setPlatform('ios');
      const { content, onSnap } = await show('half');
      wheel(content, { deltaY: 5 });
      expect(onSnap).not.toHaveBeenCalled();
    });
  });

  describe('dragging', () => {
    it('ignores a press that does not move', async () => {
      const { head, onSnap, height } = await show('half');
      down(head, 100, 300);
      up(head, 100, 300, T0 + 50);
      expect(onSnap).not.toHaveBeenCalled();
      expect(height()).toBe('400px');
    });

    it.each([
      ['6 px down', 100, 306],
      ['6 px up', 100, 294],
      ['as far right as down', 107, 307],
      ['as far left as up', 93, 293],
      ['mostly sideways', 120, 310],
      ['sideways only', 130, 300],
    ])('leaves a move of %s to the content, such as the photo carousel', async (_, x, y) => {
      const { head, onSnap, height } = await show('half');
      down(head, 100, 300);
      move(head, x, y, T0 + 10);
      expect(height()).toBe('400px');
      up(head, x, y, T0 + 20);
      expect(onSnap).not.toHaveBeenCalled();
    });

    it.each([
      ['7 px down', 100, 307, '393px'],
      ['7 px up', 100, 293, '407px'],
      ['7 px down and 6 px right', 106, 307, '393px'],
      ['7 px up and 6 px left', 94, 293, '407px'],
    ])('takes a move of %s and follows the finger', async (_, x, y, tall) => {
      const { head, height } = await show('half');
      down(head, 100, 300);
      move(head, x, y, T0 + 10);
      expect(height()).toBe(tall);
    });

    it('follows the finger from the height it had, never above full or below peek', async () => {
      const { head, height } = await show('half');
      down(head, 100, 300);
      move(head, 100, 250, T0 + 10);
      expect(height()).toBe('450px');
      move(head, 100, 21, T0 + 500);
      expect(height()).toBe('679px');
      move(head, 100, -100, T0 + 1000);
      expect(height()).toBe('680px');
      move(head, 100, 551, T0 + 1500);
      expect(height()).toBe('149px');
      move(head, 100, 700, T0 + 2000);
      expect(height()).toBe('148px');
    });

    it('settles a slow drag on the nearest stop, the one it left included, and glides back to it', async () => {
      const timing = jest.spyOn(Animated, 'timing');
      const { head, onSnap, height } = await show('half');
      timing.mockClear();
      down(head, 100, 300);
      move(head, 100, 290, T0 + 10);
      move(head, 100, 250, T0 + 1010);
      expect(height()).toBe('450px');
      up(head, 100, 250, T0 + 1020);
      expect(onSnap.mock.calls).toEqual([['half']]);
      expect(timing.mock.calls.map((call) => call[1])).toEqual([{ toValue: 400, duration: 0, useNativeDriver: false }]);
      expect(height()).toBe('400px');
    });

    it('settles where the finger was lifted, not where it last moved', async () => {
      const { head, onSnap, height } = await show('half');
      down(head, 100, 300);
      move(head, 100, 290, T0 + 10);
      move(head, 100, 250, T0 + 1010);
      up(head, 100, 100, T0 + 1020);
      expect(onSnap.mock.calls).toEqual([['full']]);
      expect(height()).toBe('680px');
    });

    it('glides to the settled stop in 200 ms without reduced motion', async () => {
      reducedMotion.mockReturnValue(false);
      const timing = jest.spyOn(Animated, 'timing');
      const { head, height } = await show('half');
      timing.mockClear();
      down(head, 100, 300);
      move(head, 100, 100, T0 + 10);
      expect(height()).toBe('600px');
      up(head, 100, 100, T0 + 20);
      expect(timing.mock.calls.map((call) => call[1])).toEqual([{ toValue: 680, duration: 200, useNativeDriver: false }]);
      expect(height()).toBe('680px');
    });

    it('treats a drag made in one move as slow', async () => {
      const { head, onSnap } = await show('half');
      down(head, 100, 300);
      move(head, 100, 500, T0 + 10);
      up(head, 100, 500, T0 + 20);
      expect(onSnap.mock.calls).toEqual([['peek']]);
    });

    it('sends a fast flick down one stop lower, even from near the stop it left', async () => {
      const { head, onSnap, height } = await show('half');
      down(head, 100, 300);
      move(head, 100, 310, T0 + 10);
      move(head, 100, 330, T0 + 20);
      expect(height()).toBe('370px');
      up(head, 100, 330, T0 + 30);
      expect(onSnap.mock.calls).toEqual([['peek']]);
    });

    it('sends a fast flick up one stop higher', async () => {
      const { head, onSnap } = await show('half');
      down(head, 100, 300);
      move(head, 100, 290, T0 + 10);
      move(head, 100, 270, T0 + 20);
      up(head, 100, 270, T0 + 30);
      expect(onSnap.mock.calls).toEqual([['full']]);
    });

    it('measures the flick from the last move only', async () => {
      const { head, onSnap } = await show('half');
      down(head, 100, 300);
      move(head, 100, 290, T0 + 10);
      move(head, 100, 250, T0 + 20);
      move(head, 100, 251, T0 + 1020);
      up(head, 100, 251, T0 + 1030);
      expect(onSnap.mock.calls).toEqual([['half']]);
    });

    it('starts each drag from the sheet\'s height then, with no speed left over from the last flick', async () => {
      const { head, onSnap, height } = await show('half');
      down(head, 100, 300);
      move(head, 100, 290, T0 + 10);
      move(head, 100, 270, T0 + 20);
      up(head, 100, 270, T0 + 30);
      expect(height()).toBe('680px');
      down(head, 100, 300, T0 + 40);
      move(head, 100, 400, T0 + 41);
      expect(height()).toBe('580px');
      up(head, 100, 400, T0 + 42);
      expect(onSnap.mock.calls).toEqual([['full'], ['full']]);
    });

    it('settles a drag the browser takes away on the nearest stop to the last move, whatever its speed', async () => {
      const { head, onSnap, height } = await show('half');
      down(head, 100, 300);
      move(head, 100, 310, T0 + 10);
      move(head, 100, 330, T0 + 20);
      send(window, new Event('blur'));
      expect(onSnap.mock.calls).toEqual([['half']]);
      expect(height()).toBe('400px');
    });

    it('keeps the drag when the browser asks to take it for a context menu', async () => {
      const { head, onSnap, height } = await show('half');
      down(head, 100, 300);
      move(head, 100, 310, T0 + 10);
      send(head, new MouseEvent('contextmenu', { bubbles: true }));
      expect(onSnap).not.toHaveBeenCalled();
      move(head, 100, 350, T0 + 1000);
      expect(height()).toBe('350px');
    });

    it('drags from the content too below full', async () => {
      const { row, onSnap, height } = await show('peek');
      down(row, 100, 700);
      move(row, 100, 500, T0 + 10);
      expect(height()).toBe('348px');
      up(row, 100, 500, T0 + 20);
      expect(onSnap.mock.calls).toEqual([['half']]);
    });

    it('never drags for a press that starts outside the sheet and moves onto it', async () => {
      const { head, onSnap, height } = await show('half');
      down(document.body, 100, 300);
      move(head, 100, 250, T0 + 10);
      expect(height()).toBe('400px');
      up(head, 100, 250, T0 + 20);
      expect(onSnap).not.toHaveBeenCalled();
    });

    it.each([
      ['a drag', 310],
      ['a tap', 300],
    ])('never drags for an outside press after %s on the sheet', async (_, end) => {
      const { head, onSnap, height } = await show('half');
      down(head, 100, 300);
      move(head, 100, end, T0 + 1000);
      up(head, 100, end, T0 + 1020);
      expect(height()).toBe('400px');
      onSnap.mockClear();
      down(document.body, 100, 600, T0 + 2000);
      move(head, 100, 550, T0 + 2010);
      expect(height()).toBe('400px');
      up(head, 100, 550, T0 + 2020);
      expect(onSnap).not.toHaveBeenCalled();
    });

    it('ignores a finger that moves over the sheet when its touch start was never seen', async () => {
      const { head, onSnap, height } = await show('half');
      const errors: unknown[] = [];
      const onError = (e: ErrorEvent) => {
        e.preventDefault();
        errors.push(e.error);
      };
      window.addEventListener('error', onError);
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      touch('touchmove', head, 100, 250);
      touch('touchmove', head, 100, 200);
      window.removeEventListener('error', onError);
      expect(errors).toEqual([]);
      expect(height()).toBe('400px');
      touch('touchend', head, 100, 200);
      expect(onSnap).not.toHaveBeenCalled();
    });

    it('leaves a drag over the content to the scrolling at full, while the header still drags', async () => {
      const { row, head, onSnap, height } = await show('full');
      down(row, 100, 300);
      move(row, 100, 400, T0 + 10);
      expect(height()).toBe('680px');
      up(row, 100, 400, T0 + 20);
      expect(onSnap).not.toHaveBeenCalled();
      down(head, 100, 300, T0 + 30);
      move(head, 100, 400, T0 + 40);
      expect(height()).toBe('580px');
    });
  });

  describe('links and taps around a drag', () => {
    it('swallows the browser\'s own link drag in the header and the content, so it never ends the sheet drag', async () => {
      const { head, row, find, onSnap, height, container } = await show('half');
      const outside = jest.fn();
      container.addEventListener('dragstart', outside);
      expect(dragStart(find('link')).defaultPrevented).toBe(true);
      expect(dragStart(row).defaultPrevented).toBe(true);
      expect(outside).not.toHaveBeenCalled();

      down(head, 100, 300);
      move(head, 100, 310, T0 + 10);
      dragStart(find('link'));
      expect(onSnap).not.toHaveBeenCalled();
      move(head, 100, 350, T0 + 1000);
      expect(height()).toBe('350px');
    });

    it('lets taps through when there was no drag', async () => {
      const { find, row, container } = await show('half');
      const outside = jest.fn();
      container.addEventListener('click', outside);
      expect(click(find('link')).defaultPrevented).toBe(false);
      await press(row);
      expect(rowPress).toHaveBeenCalledTimes(1);
      expect(outside).toHaveBeenCalledTimes(2);
    });

    it('swallows the click that ends a drag, in the header and the content, for just under half a second', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      const { head, handle, row, find, onSnap, container } = await show('half');
      const outside = jest.fn();
      container.addEventListener('click', outside);
      down(head, 100, 300);
      move(head, 100, 310, T0 + 10);
      up(head, 100, 310, T0 + 20);
      expect(onSnap.mock.calls).toEqual([['half']]);

      now.mockReturnValue(1_000_499);
      expect(click(find('link')).defaultPrevented).toBe(true);
      click(handle);
      click(row);
      expect(outside).not.toHaveBeenCalled();
      expect(onSnap).toHaveBeenCalledTimes(1);
      expect(rowPress).not.toHaveBeenCalled();

      now.mockReturnValue(1_000_500);
      expect(click(find('link')).defaultPrevented).toBe(false);
      click(handle);
      click(row);
      expect(outside).toHaveBeenCalledTimes(3);
      expect(onSnap.mock.calls).toEqual([['half'], ['full']]);
      expect(rowPress).toHaveBeenCalledTimes(1);
    });

    it('swallows the click after a drag the browser took away', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      const { head, find } = await show('half');
      down(head, 100, 300);
      move(head, 100, 310, T0 + 10);
      send(window, new Event('blur'));
      now.mockReturnValue(1_000_100);
      expect(click(find('link')).defaultPrevented).toBe(true);
    });

    it('stops swallowing link drags and clicks when the sheet goes away', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      const { head, dragArea, content, unmount } = await show('half');
      down(head, 100, 300);
      move(head, 100, 310, T0 + 10);
      up(head, 100, 310, T0 + 20);
      now.mockReturnValue(1_000_100);
      expect(click(dragArea).defaultPrevented).toBe(true);
      unmount();
      for (const node of [dragArea, content]) {
        expect(dragStart(node).defaultPrevented).toBe(false);
        expect(click(node).defaultPrevented).toBe(false);
      }
    });

    it('swallows nothing outside the web, where the browser\'s link drag does not exist', async () => {
      setPlatform('ios');
      const { find, row } = await show('half');
      expect(dragStart(find('link')).defaultPrevented).toBe(false);
      expect(dragStart(row).defaultPrevented).toBe(false);
    });
  });

  describe('the keyboard', () => {
    it('keeps a text box focused when a touch in the content ends after something inside it scrolled', async () => {
      const { find, row } = await show('full');
      const box = find('box');
      act(() => box.focus());
      expect(document.activeElement).toBe(box);
      const touch = (type: string, touches: object[]) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperties(event, { changedTouches: { value: [{ identifier: 0, target: row, pageX: 100, pageY: 300, clientX: 100, clientY: 300 }] }, touches: { value: touches } });
        send(row, event);
      };
      touch('touchstart', [{ identifier: 0, target: row, pageX: 100, pageY: 300, clientX: 100, clientY: 300 }]);
      send(row, new Event('scroll'));
      touch('touchend', []);
      expect(document.activeElement).toBe(box);
    });
  });
});

