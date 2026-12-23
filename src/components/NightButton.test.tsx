import { createRef } from 'react';
import type { HostInstance } from 'react-native';

import { NightButton } from '@/components/NightButton';
import { cleanup, press, render } from '@/testing/web';

afterEach(cleanup);

const noop = () => {};
const sides = (name: string, value: string) => ['top', 'right', 'bottom', 'left'].map((side) => `border-${side}-${name}: ${value};`).join(' ');
const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => `border-${corner}-radius: 14px;`).join(' ');
const BASE = `min-height: 56px; min-width: 56px; ${corners} padding-right: 16px; padding-left: 16px; align-items: center; justify-content: center; ${sides('width', '1px')}`;
const GLOW = 'rgb(201, 154, 58)';
const LINE = 'rgb(28, 35, 56)';
const CARD = 'rgb(8, 11, 20)';

async function show(ui: React.ReactElement) {
  const { container } = await render(ui);
  return container.querySelector('[role="button"]') as HTMLElement;
}

const strokes = (button: Element) => [...button.querySelectorAll('circle')].map((circle) => circle.style.stroke);

describe('NightButton', () => {
  it('is a 56 point dim card button named by its title, with no state said, and runs its action on a press', async () => {
    const onPress = jest.fn();
    const button = await show(<NightButton title="Back" onPress={onPress} />);
    expect(button.textContent).toBe('Back');
    for (const name of ['aria-label', 'aria-expanded', 'aria-pressed', 'aria-busy', 'aria-disabled', 'disabled']) expect(button.hasAttribute(name)).toBe(false);
    expect(button.getAttribute('style')).toBe(`${BASE} ${sides('color', LINE)} background-color: ${CARD};`);
    expect(button.querySelector('[role="progressbar"]')).toBeNull();
    const title = button.firstElementChild as HTMLElement;
    expect(title.getAttribute('style')).toBe('color: rgb(207, 214, 230); font-size: 18px; font-weight: 700; text-align: center;');
    await press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is filled gold with black text when primary', async () => {
    const button = await show(<NightButton title="Start the hunt" primary onPress={noop} />);
    expect(button.style.borderTopColor).toBe(GLOW);
    expect(button.style.backgroundColor).toBe(GLOW);
    expect((button.firstElementChild as HTMLElement).style.color).toBe('rgb(0, 0, 0)');
    expect(button.style.opacity).toBe('');
  });

  it('says a picked toggle is pressed and outlines it in gold on the dim card', async () => {
    const button = await show(<NightButton title="3 × 3" selected onPress={noop} />);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.style.borderTopColor).toBe(GLOW);
    expect(button.style.backgroundColor).toBe(CARD);
    expect((button.firstElementChild as HTMLElement).style.color).toBe('rgb(207, 214, 230)');
  });

  it('says a toggle that is not picked is not pressed and keeps the plain outline', async () => {
    const button = await show(<NightButton title="4 × 4" selected={false} onPress={noop} />);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.style.borderTopColor).toBe(LINE);
  });

  it('reads its label in place of the title, busy or not', async () => {
    const button = await show(<NightButton title="Back" label="Back: leave the light hunt" onPress={noop} />);
    expect(button.getAttribute('aria-label')).toBe('Back: leave the light hunt');
    expect(button.textContent).toBe('Back');
    const busy = await show(<NightButton title="Star" label="Star it on your account" busy onPress={noop} />);
    expect(busy.getAttribute('aria-label')).toBe('Star it on your account');
  });

  it('while busy shows a spinner in the text color, keeps its title as its name, dims, and ignores presses without being disabled', async () => {
    const onPress = jest.fn();
    const button = await show(<NightButton title="Star" busy onPress={onPress} />);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Star');
    expect(button.textContent).toBe('');
    expect(button.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(strokes(button)).toEqual(['#cfd6e6', '#cfd6e6']);
    expect(button.style.opacity).toBe('0.5');
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    await press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('shows a black spinner on a busy primary button', async () => {
    const button = await show(<NightButton title="Star" primary busy onPress={noop} />);
    expect(strokes(button)).toEqual(['#000000', '#000000']);
  });

  it('says it is not busy when told so', async () => {
    const button = await show(<NightButton title="Star" busy={false} onPress={noop} />);
    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(button.hasAttribute('aria-label')).toBe(false);
    expect(button.textContent).toBe('Star');
  });

  it('dims and ignores presses when disabled, still showing its title', async () => {
    const onPress = jest.fn();
    const button = await show(<NightButton title="Star" disabled onPress={onPress} />);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.style.opacity).toBe('0.5');
    expect(button.textContent).toBe('Star');
    await press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it.each([[true, 'true'], [false, 'false']])('says whether what it opens is expanded (%s)', async (expanded, said) => {
    const button = await show(<NightButton title="More" expanded={expanded} onPress={noop} />);
    expect(button.getAttribute('aria-expanded')).toBe(said);
  });

  it('adds the caller\'s style after its own', async () => {
    const button = await show(<NightButton title="Keep playing" disabled style={{ flex: 1, opacity: 0.8 }} onPress={noop} />);
    expect(button.style.flexGrow).toBe('1');
    expect(button.style.opacity).toBe('0.8');
    expect(button.style.minHeight).toBe('56px');
  });

  it('hands its element to the ref', async () => {
    const ref = createRef<HostInstance>();
    const { container } = await render(<NightButton title="Back" ref={ref} onPress={noop} />);
    expect(ref.current).toBe(container.querySelector('[role="button"]'));
  });
});
