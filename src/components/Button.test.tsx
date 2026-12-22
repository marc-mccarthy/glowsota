import { createRef } from 'react';
import { type HostInstance, type StyleProp, Text, type TextStyle, View, type ViewStyle } from 'react-native';

import { Button } from '@/components/Button';
import { ICON_PATHS } from '@/components/iconPaths';
import { c, s } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

afterEach(cleanup);

// The pressable adds its own cursor and touch classes; only the look is compared.
const look = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-') && !/^r-(cursor|touchAction|pointerEvents)-/.test(name)).sort();

async function viewLook(style: StyleProp<ViewStyle>) {
  const { container } = await render(<View style={style} />);
  return look(container.firstElementChild!);
}

async function textLook(style: StyleProp<TextStyle>) {
  const { container } = await render(<Text style={style}>x</Text>);
  return look(container.firstElementChild!);
}

async function draw(ui: React.ReactElement) {
  const { container } = await render(ui);
  const button = container.querySelector('[role="button"]') as HTMLElement;
  return { container, button, text: button.querySelector('[dir="auto"]') as HTMLElement | null, icon: button.querySelector('svg[aria-hidden="true"]'), spinner: button.querySelector('[role="progressbar"]') };
}

const spinnerColors = (spinner: Element) => [...spinner.querySelectorAll('circle')].map((ring) => (ring as unknown as HTMLElement).style.stroke);

describe('Button', () => {
  it('shows its title on a filled button and runs the action when pressed', async () => {
    const onPress = jest.fn();
    const { button, text, icon, spinner } = await draw(<Button title="Save" onPress={onPress} />);
    expect(button.textContent).toBe('Save');
    expect(button.getAttribute('aria-label')).toBeNull();
    expect(button.getAttribute('aria-pressed')).toBeNull();
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('style')).toBeNull();
    expect(icon).toBeNull();
    expect(spinner).toBeNull();
    expect(look(button)).toEqual(await viewLook(s.btn));
    expect(look(text!)).toEqual(await textLook(s.btnText));
    expect(text!.getAttribute('style')).toBeNull();
    await press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('reads the label aloud instead of the title', async () => {
    const { button } = await draw(<Button title="Go" label="Go: start the drive" />);
    expect(button.getAttribute('aria-label')).toBe('Go: start the drive');
    expect(button.textContent).toBe('Go');
  });

  it('keeps its label while busy, even with a busy title', async () => {
    const { button } = await draw(<Button title="Go" label="Go: start the drive" busy busyTitle="Starting" />);
    expect(button.getAttribute('aria-label')).toBe('Go: start the drive');
  });

  it('does not read a busy title aloud before it is busy', async () => {
    const { button, text, spinner } = await draw(<Button title="Save" busyTitle="Saving" />);
    expect(button.getAttribute('aria-label')).toBeNull();
    expect(button.textContent).toBe('Save');
    expect(spinner).toBeNull();
    expect(button.getAttribute('style')).toBeNull();
    expect(look(text!)).toEqual(await textLook(s.btnText));
  });

  it('shows only a spinner while busy, is named by its title, and ignores presses without being disabled', async () => {
    const onPress = jest.fn();
    const { button, text, spinner } = await draw(<Button title="Save" busy onPress={onPress} />);
    expect(button.getAttribute('aria-label')).toBe('Save');
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(button.textContent).toBe('');
    expect(text).toBeNull();
    expect(spinner).not.toBeNull();
    expect(spinnerColors(spinner!)).not.toContain(c.onGlow);
    expect(button.style.opacity).toBe('0.5');
    expect(button.style.flexDirection).toBe('');
    expect(button.style.gap).toBe('');
    await press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('shows the busy title beside a dark spinner while busy', async () => {
    const onPress = jest.fn();
    const { button, text, spinner, icon } = await draw(<Button title="Save" busy busyTitle="Saving…" icon="close" onPress={onPress} />);
    expect(button.getAttribute('aria-label')).toBe('Saving…');
    expect(button.textContent).toBe('Saving…');
    expect(icon).toBeNull();
    expect(spinnerColors(spinner!)).toEqual([c.onGlow, c.onGlow]);
    expect(look(text!)).toEqual(await textLook(s.btnText));
    expect(button.style.flexDirection).toBe('row');
    expect(button.style.gap).toBe('8px');
    expect(button.style.opacity).toBe('0.5');
    await press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('lays the spinner and busy title out in a row on a button without an icon', async () => {
    const { button } = await draw(<Button title="Save" busy busyTitle="Saving…" />);
    expect(button.style.flexDirection).toBe('row');
    expect(button.style.gap).toBe('8px');
  });

  it('falls back to the plain spinner when the busy title is empty', async () => {
    const { button, text, spinner } = await draw(<Button title="Save" busy busyTitle="" />);
    expect(text).toBeNull();
    expect(spinner).not.toBeNull();
    expect(button.getAttribute('aria-label')).toBe('');
    expect(button.style.flexDirection).toBe('');
  });

  it('dims a disabled button and does not run its action', async () => {
    const onPress = jest.fn();
    const { button } = await draw(<Button title="Post" disabled onPress={onPress} />);
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(button.style.opacity).toBe('0.5');
    expect(button.textContent).toBe('Post');
    await press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('draws a danger button in the danger color', async () => {
    const { button } = await draw(<Button title="Delete" danger />);
    expect(look(button)).toEqual(await viewLook([s.btn, s.btnDanger]));
    expect(look(button)).not.toEqual(await viewLook(s.btn));
  });

  it('draws a ghost button with an outline and light text', async () => {
    const { button, text } = await draw(<Button title="Cancel" ghost />);
    expect(look(button)).toEqual(await viewLook([s.btn, s.btnGhost]));
    expect(look(text!)).toEqual(await textLook(s.btnGhostText));
    expect(text!.getAttribute('style')).toBeNull();
    expect(button.getAttribute('aria-pressed')).toBeNull();
  });

  it('lights up a ghost button that is switched on', async () => {
    const { button, text } = await draw(<Button title="Star" ghost pressed />);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(look(button)).toEqual(await viewLook([s.btn, s.btnGhost, s.btnGhostOn]));
    expect(look(text!)).toEqual(await textLook([s.btnGhostText, { color: c.glow }]));
    expect(text!.style.color).toBe('rgb(255, 209, 102)');
  });

  it('says a ghost button is switched off without lighting it', async () => {
    const { button, text } = await draw(<Button title="Star" ghost pressed={false} />);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(look(button)).toEqual(await viewLook([s.btn, s.btnGhost]));
    expect(text!.getAttribute('style')).toBeNull();
  });

  it('keeps a filled button filled when it is switched on', async () => {
    const { button, text } = await draw(<Button title="Star" pressed />);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(look(button)).toEqual(await viewLook(s.btn));
    expect(look(text!)).toEqual(await textLook(s.btnText));
    expect(text!.getAttribute('style')).toBeNull();
  });

  it('puts a small dark icon before the title of a filled button', async () => {
    const { button, icon } = await draw(<Button title="Close" icon="close" />);
    expect(icon!.getAttribute('width')).toBe('18');
    expect(icon!.getAttribute('height')).toBe('18');
    expect(icon!.getAttribute('stroke')).toBe(c.onGlow);
    expect(icon!.querySelector('path')!.getAttribute('d')).toBe(ICON_PATHS.close);
    expect(button.firstElementChild).toBe(icon);
    expect(button.style.flexDirection).toBe('row');
    expect(button.style.gap).toBe('8px');
    expect(button.style.opacity).toBe('');
    expect(button.textContent).toBe('Close');
  });

  it('colors a ghost button\'s icon as its text: light when off, gold when on', async () => {
    const off = await draw(<Button title="Star" icon="save" ghost />);
    expect(off.icon!.getAttribute('stroke')).toBe(c.text);
    const on = await draw(<Button title="Star" icon="save" ghost pressed />);
    expect(on.icon!.getAttribute('stroke')).toBe(c.glow);
    const filled = await draw(<Button title="Star" icon="save" pressed />);
    expect(filled.icon!.getAttribute('stroke')).toBe(c.onGlow);
  });

  it('applies the caller\'s style last', async () => {
    const { button } = await draw(<Button title="Wide" disabled style={{ flex: 1, opacity: 0.9 }} />);
    expect(button.style.flexGrow).toBe('1');
    expect(button.style.opacity).toBe('0.9');
  });

  it('hands its element to the ref, so focus can move to it', async () => {
    const ref = createRef<HostInstance>();
    const { button } = await draw(<Button title="Undo" ref={ref} />);
    expect(ref.current).toBe(button);
  });
});
