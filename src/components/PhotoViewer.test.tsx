import { act } from 'react';
import { PanResponder, type PanResponderCallbacks, type PanResponderGestureState } from 'react-native';

import { ICON_PATHS } from '@/components/iconPaths';
import { PhotoViewer } from '@/components/PhotoViewer';
import { cleanup, press, render } from '@/testing/web';

jest.mock('@/lib/supabase', () => ({ photoUrl: (p: string | null) => (p ? `https://cdn.test/${p}` : undefined) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 20, bottom: 30, left: 0, right: 0 }) }));

const PHOTOS = [
  { id: 'a', full: 'a.jpg', thumb: 'a-t.jpg' },
  { id: 'b', full: 'b.jpg', thumb: 'b-t.jpg' },
  { id: 'c', full: 'c.jpg', thumb: 'c-t.jpg' },
];
const ROUND = 'border-top-left-radius: 24px; border-top-right-radius: 24px; border-bottom-right-radius: 24px; border-bottom-left-radius: 24px;';
const ROUND_BUTTON = `width: 48px; height: 48px; ${ROUND} align-items: center; justify-content: center; background-color: rgba(11, 16, 32, 0.75);`;
const PILL_TEXT = 'color: rgb(238, 242, 255); font-size: 15px; font-weight: 600;';
const pill = (alpha: string) => `min-height: 48px; justify-content: center; padding-right: 16px; padding-left: 16px; ${ROUND} background-color: rgba(11, 16, 32, ${alpha});`;

type Props = Partial<Parameters<typeof PhotoViewer>[0]>;

async function show(props: Props = {}) {
  const onIndex = jest.fn();
  const ui = (more: Props = {}) => <PhotoViewer photos={PHOTOS} title="Candy Lane" index={1} onIndex={onIndex} {...props} {...more} />;
  const view = await render(ui());
  return { ...view, onIndex, again: (more: Props) => view.rerender(ui(more)) };
}

const find = (selector: string) => document.querySelector(selector) as HTMLElement | null;
const named = (label: string) => find(`[aria-label="${label}"]`);
const style = (el: Element | null) => el!.getAttribute('style');
const key = (name: string) => act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));
const reasons = () => [...document.querySelectorAll('[role="button"]:not([aria-label])')] as HTMLElement[];

const mouse = (el: Element, type: string, x: number, y: number) =>
  act(async () => {
    // The gesture code ignores a move with the same time stamp as the one before it.
    await new Promise((done) => setTimeout(done, 3));
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'mouseup' ? 0 : 1 }));
  });

/** Drags across the photo in steps, as a finger or mouse would. */
async function drag(xs: number[], ys: number[] = xs.map(() => 100)) {
  const el = find('[data-testid="photo-swipe"]')!;
  await mouse(el, 'mousedown', xs[0], ys[0]);
  for (let i = 1; i < xs.length; i++) await mouse(el, 'mousemove', xs[i], ys[i]);
  await mouse(el, 'mouseup', xs[xs.length - 1], ys[ys.length - 1]);
}

const setOs = (os: string) => jest.replaceProperty(jest.requireActual('react-native-web/dist/exports/Platform').default, 'OS', os);

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('PhotoViewer', () => {
  it('draws nothing and listens for no keys while closed', async () => {
    const { container, onIndex } = await show({ index: null });
    expect(container.innerHTML).toBe('');
    expect(find('[role="dialog"]')).toBeNull();
    await key('ArrowRight');
    await key('ArrowLeft');
    expect(onIndex).not.toHaveBeenCalled();
  });

  it('draws nothing when the open photo is no longer in the list', async () => {
    const { onIndex } = await show({ index: 3 });
    expect(find('[role="dialog"]')).toBeNull();
    await key('ArrowRight');
    expect(onIndex).not.toHaveBeenCalled();
  });

  it('opens the last photo of the list', async () => {
    await show({ index: 2 });
    expect(find('img[src="https://cdn.test/c.jpg"]')!.getAttribute('alt')).toBe('Photo 3 of 3 of Candy Lane');
  });

  it('is one see-through dialog named after the display, on a black screen', async () => {
    await show();
    const dialogs = document.querySelectorAll('[role="dialog"]');
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].getAttribute('aria-label')).toBe('Photos of Candy Lane');
    expect(dialogs[0].getAttribute('aria-modal')).toBe('true');
    expect(dialogs[0].className).toContain('r-backgroundColor-1niwhzg');
    const screen = find('[data-testid="photo-swipe"]')!.parentElement!;
    expect(style(screen)).toBe('flex: 1 1 0%; background-color: rgb(0, 0, 0);');
    expect(screen.getAttribute('role')).toBeNull();
    expect(screen.getAttribute('aria-label')).toBeNull();
    expect(screen.getAttribute('aria-modal')).toBeNull();
  });

  it('shows the open photo whole, over its thumbnail, with its place in the list', async () => {
    await show();
    const swipe = find('[data-testid="photo-swipe"]')!;
    expect(style(swipe)).toBe('flex: 1 1 0%;');
    const image = swipe.firstElementChild as HTMLElement;
    expect(image.style.flex).toBe('1 1 0%');
    const full = swipe.querySelector('img[src="https://cdn.test/b.jpg"]') as HTMLElement;
    expect(full.getAttribute('alt')).toBe('Photo 2 of 3 of Candy Lane');
    expect(full.style.objectFit).toBe('contain');
    expect(swipe.querySelector('img[src="https://cdn.test/b-t.jpg"]')).not.toBeNull();
    expect(swipe.querySelectorAll('img')).toHaveLength(2);

    const bar = swipe.nextElementSibling!;
    expect(style(bar)).toBe('position: absolute; top: 32px; left: 12px; right: 12px; flex-direction: row; align-items: center; justify-content: space-between;');
    const counter = bar.firstElementChild!;
    expect(counter.textContent).toBe('2 of 3');
    expect(style(counter)).toBe(
      'color: rgb(238, 242, 255); font-size: 15px; font-weight: 600; background-color: rgba(11, 16, 32, 0.75); border-top-left-radius: 999px; border-top-right-radius: 999px; border-bottom-right-radius: 999px; border-bottom-left-radius: 999px; padding: 6px 12px 6px 12px;',
    );
    expect(style(bar.lastElementChild)).toBe('flex-direction: row; align-items: center; gap: 8px;');
  });

  it('closes from the round Close button', async () => {
    const { onIndex } = await show();
    const close = named('Close photos')!;
    expect(close.getAttribute('role')).toBe('button');
    expect(style(close)).toBe(ROUND_BUTTON);
    const icon = close.querySelector('svg')!;
    expect(icon.getAttribute('width')).toBe('24');
    expect(icon.getAttribute('stroke')).toBe('#eef2ff');
    expect(icon.querySelector('path')!.getAttribute('d')).toBe(ICON_PATHS.close);
    await press(close);
    expect(onIndex).toHaveBeenCalledTimes(1);
    expect(onIndex).toHaveBeenCalledWith(null);
  });

  it('closes on Escape', async () => {
    const { onIndex } = await show();
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true })));
    expect(onIndex).toHaveBeenCalledTimes(1);
    expect(onIndex).toHaveBeenCalledWith(null);
  });

  it('moves to the next and the previous photo from the round buttons', async () => {
    const { onIndex } = await show();
    const previous = named('Previous photo')!;
    const next = named('Next photo')!;
    expect(style(previous.parentElement)).toBe('position: absolute; bottom: 54px; left: 0px; right: 0px; flex-direction: row; justify-content: center; gap: 24px;');
    expect(previous.nextElementSibling).toBe(next);
    expect(style(previous)).toBe(ROUND_BUTTON);
    expect(previous.querySelector('path')!.getAttribute('d')).toBe(ICON_PATHS.back);
    expect(next.querySelector('path')!.getAttribute('d')).toBe(ICON_PATHS.forward);
    await press(next);
    expect(onIndex.mock.calls).toEqual([[2]]);
    await press(previous);
    expect(onIndex.mock.calls).toEqual([[2], [0]]);
  });

  it('wraps around at both ends', async () => {
    const last = await show({ index: 2 });
    await press(named('Next photo')!);
    expect(last.onIndex.mock.calls).toEqual([[0]]);
    cleanup();
    const first = await show({ index: 0 });
    await press(named('Previous photo')!);
    expect(first.onIndex.mock.calls).toEqual([[2]]);
  });

  it('moves with the arrow keys and ignores other keys', async () => {
    const { onIndex } = await show();
    await key('ArrowRight');
    expect(onIndex.mock.calls).toEqual([[2]]);
    await key('ArrowLeft');
    expect(onIndex.mock.calls).toEqual([[2], [0]]);
    await key('ArrowUp');
    await key('Enter');
    expect(onIndex).toHaveBeenCalledTimes(2);
  });

  it('steps from the photo now open after the open photo changes', async () => {
    const { onIndex, again } = await show({ index: 0 });
    await again({ index: 2 });
    await key('ArrowRight');
    expect(onIndex.mock.calls).toEqual([[0]]);
    await drag([200, 185, 120]);
    expect(onIndex.mock.calls).toEqual([[0], [0]]);
  });

  it('follows a list that shrinks and a new index handler while open', async () => {
    const { onIndex, again } = await show({ index: 1 });
    const newer = jest.fn();
    await again({ photos: PHOTOS.slice(0, 2), onIndex: newer });
    await key('ArrowRight');
    await drag([200, 185, 120]);
    expect(newer.mock.calls).toEqual([[0], [0]]);
    expect(onIndex).not.toHaveBeenCalled();
  });

  it('stops listening for keys once closed or removed', async () => {
    const { onIndex, again, unmount } = await show();
    await again({ index: null });
    await key('ArrowRight');
    await again({ index: 1 });
    unmount();
    await key('ArrowRight');
    expect(onIndex).not.toHaveBeenCalled();
  });

  it('listens for the arrow keys with two photos', async () => {
    const { onIndex } = await show({ photos: PHOTOS.slice(0, 2), index: 0 });
    await key('ArrowRight');
    expect(onIndex.mock.calls).toEqual([[1]]);
  });

  it('offers no way to move with a single photo', async () => {
    const { onIndex } = await show({ photos: PHOTOS.slice(0, 1), index: 0 });
    expect(find('[role="dialog"]')).not.toBeNull();
    expect(named('Previous photo')).toBeNull();
    expect(named('Next photo')).toBeNull();
    await key('ArrowRight');
    await key('ArrowLeft');
    await drag([200, 185, 120]);
    expect(onIndex).not.toHaveBeenCalled();
    expect(named('Close photos')).not.toBeNull();
  });

  it('moves on with a swipe left and back with a swipe right', async () => {
    const { onIndex } = await show();
    await drag([200, 185, 120]);
    expect(onIndex.mock.calls).toEqual([[2]]);
    await drag([100, 115, 180]);
    expect(onIndex.mock.calls).toEqual([[2], [0]]);
  });

  it('stays on the photo after a short drag', async () => {
    const { onIndex } = await show();
    await drag([200, 185, 170]);
    expect(onIndex).not.toHaveBeenCalled();
  });

  it('takes a drag only once it is more than 10 px and more sideways than up or down', async () => {
    const create = jest.spyOn(PanResponder, 'create');
    await show();
    const config = create.mock.lastCall![0] as Required<Pick<PanResponderCallbacks, 'onMoveShouldSetPanResponder'>>;
    const takes = (dx: number, dy: number) => config.onMoveShouldSetPanResponder({} as never, { dx, dy } as PanResponderGestureState);
    expect(takes(10, 0)).toBe(false);
    expect(takes(11, 0)).toBe(true);
    expect(takes(-10, 0)).toBe(false);
    expect(takes(-11, 0)).toBe(true);
    expect(takes(11, 11)).toBe(false);
    expect(takes(-12, 11)).toBe(true);
    expect(takes(20, -30)).toBe(false);
    expect(takes(5, 0)).toBe(false);
  });

  it('does nothing with a swipe that ends while the viewer is closed', async () => {
    const create = jest.spyOn(PanResponder, 'create');
    const { onIndex } = await show({ index: null });
    const config = create.mock.lastCall![0] as Required<Pick<PanResponderCallbacks, 'onPanResponderRelease'>>;
    config.onPanResponderRelease({} as never, { dx: -60, dy: 0 } as PanResponderGestureState);
    expect(onIndex).not.toHaveBeenCalled();
  });

  it('has no Report button unless reports are handled', async () => {
    await show();
    expect(named('Report photo 2')).toBeNull();
    expect(document.querySelectorAll('[role="button"]')).toHaveLength(3);
  });

  it('opens the report reasons under the Report button and closes them again', async () => {
    const onReport = jest.fn();
    await show({ onReport });
    const report = named('Report photo 2')!;
    expect(report.getAttribute('role')).toBe('button');
    expect(report.textContent).toBe('Report');
    expect(report.getAttribute('aria-expanded')).toBe('false');
    expect(style(report)).toBe(pill('0.75'));
    expect(style(report.firstElementChild)).toBe(PILL_TEXT);
    expect(report.nextElementSibling).toBe(named('Close photos'));
    expect(reasons()).toHaveLength(0);

    await press(report);
    expect(report.getAttribute('aria-expanded')).toBe('true');
    expect(reasons().map((reason) => reason.textContent)).toEqual(["Shows people, a car plate or a home's inside", 'Offensive', 'Spam']);
    expect(style(reasons()[0].parentElement)).toBe('position: absolute; top: 92px; right: 12px; left: 12px; align-items: flex-end; gap: 8px;');
    for (const reason of reasons()) {
      expect(style(reason)).toBe(pill('0.9'));
      expect(style(reason.firstElementChild)).toBe(PILL_TEXT);
    }

    await press(report);
    expect(report.getAttribute('aria-expanded')).toBe('false');
    expect(reasons()).toHaveLength(0);
    expect(onReport).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'safety'],
    [1, 'offensive'],
    [2, 'spam'],
  ])('reports the open photo with reason %i as %s and hides the reasons', async (at, reason) => {
    const onReport = jest.fn();
    const { onIndex } = await show({ onReport });
    await press(named('Report photo 2')!);
    await press(reasons()[at]);
    expect(onReport).toHaveBeenCalledTimes(1);
    expect(onReport).toHaveBeenCalledWith(PHOTOS[1], reason);
    expect(reasons()).toHaveLength(0);
    expect(named('Report photo 2')!.getAttribute('aria-expanded')).toBe('false');
    expect(onIndex).not.toHaveBeenCalled();
  });

  it('hides the reasons on another photo', async () => {
    const { again } = await show({ onReport: jest.fn() });
    await press(named('Report photo 2')!);
    await again({ index: 2 });
    expect(named('Report photo 3')!.getAttribute('aria-expanded')).toBe('false');
    expect(reasons()).toHaveLength(0);
  });

  it('opens the reasons for the first photo too', async () => {
    await show({ onReport: jest.fn(), index: 0 });
    await press(named('Report photo 1')!);
    expect(named('Report photo 1')!.getAttribute('aria-expanded')).toBe('true');
    expect(reasons()).toHaveLength(3);
  });

  it.each(['the Close button', 'Escape'])('forgets the open reasons when closed by %s', async (how) => {
    const { onIndex } = await show({ onReport: jest.fn() });
    await press(named('Report photo 2')!);
    if (how === 'Escape') await act(async () => void document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true })));
    else await press(named('Close photos')!);
    expect(onIndex).toHaveBeenCalledWith(null);
    expect(reasons()).toHaveLength(0);
    expect(named('Report photo 2')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('names the inner view as the dialog on a phone, and listens for no keys there', async () => {
    setOs('ios');
    const { onIndex } = await show();
    const screen = find('[data-testid="photo-swipe"]')!.parentElement!;
    expect(screen.getAttribute('role')).toBe('dialog');
    expect(screen.getAttribute('aria-modal')).toBe('true');
    expect(screen.getAttribute('aria-label')).toBe('Photos of Candy Lane');
    expect(style(screen)).toBe('flex: 1 1 0%; background-color: rgb(0, 0, 0);');
    const dialogs = document.querySelectorAll('[role="dialog"]');
    expect(dialogs).toHaveLength(2);
    expect(dialogs[0].getAttribute('aria-label')).toBeNull();
    await key('ArrowRight');
    await key('ArrowLeft');
    expect(onIndex).not.toHaveBeenCalled();
  });
});
