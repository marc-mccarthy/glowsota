import { createRef } from 'react';
import { type HostInstance, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { s } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

afterEach(cleanup);

const noop = () => {};

async function classesOf(style: object) {
  const { container } = await render(<View style={style} />);
  return [...container.firstElementChild!.classList].filter((name) => name.startsWith('r-')).sort();
}

const styleClasses = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-') && !/^r-(cursor|touchAction)-/.test(name)).sort();

describe('Chip', () => {
  it('is a plain button named by its label, with no pressed or expanded state, when `on` is left out', async () => {
    const onPress = jest.fn();
    const { container } = await render(<Chip label="Near me" onPress={onPress} />);
    const chip = container.querySelector('[role="button"]') as HTMLElement;
    expect(chip.getAttribute('aria-label')).toBe('Near me');
    expect(chip.textContent).toBe('Near me');
    expect(chip.hasAttribute('aria-pressed')).toBe(false);
    expect(chip.hasAttribute('aria-expanded')).toBe(false);
    expect(chip.getAttribute('style')).toBe('min-height: 44px; justify-content: center;');
    expect(styleClasses(chip)).toEqual(await classesOf(s.chip));
    const label = chip.firstElementChild as HTMLElement;
    expect(label.style.color).toBe('rgb(238, 242, 255)');
    expect(label.style.fontWeight).toBe('500');
    expect(label.style.fontSize).toBe('14px');
    expect(onPress).not.toHaveBeenCalled();
    await press(chip);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('says it is pressed and turns gold with dark bold text when on', async () => {
    const { container } = await render(<Chip label="Lit tonight" on onPress={noop} />);
    const chip = container.querySelector('[role="button"]') as HTMLElement;
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(styleClasses(chip)).toEqual(await classesOf([s.chip, s.chipOn]));
    expect(styleClasses(chip)).not.toEqual(await classesOf(s.chip));
    expect(chip.getAttribute('style')).toBe('min-height: 44px; justify-content: center;');
    const label = chip.firstElementChild as HTMLElement;
    expect(label.style.color).toBe('rgb(26, 19, 0)');
    expect(label.style.fontWeight).toBe('700');
  });

  it('says it is not pressed and keeps the plain look when off', async () => {
    const { container } = await render(<Chip label="Lit tonight" on={false} onPress={noop} />);
    const chip = container.querySelector('[role="button"]') as HTMLElement;
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    expect(styleClasses(chip)).toEqual(await classesOf(s.chip));
    expect((chip.firstElementChild as HTMLElement).style.fontWeight).toBe('500');
  });

  it('reads its own accessible name in place of the label', async () => {
    const { container } = await render(<Chip label="5 pm" a11y="Lights on: 5 pm" onPress={noop} />);
    const chip = container.querySelector('[role="button"]')!;
    expect(chip.getAttribute('aria-label')).toBe('Lights on: 5 pm');
    expect(chip.textContent).toBe('5 pm');
  });

  it.each([[true, 'true'], [false, 'false']])('says whether what it opens is expanded (%s), never pressed', async (expanded, said) => {
    const { container } = await render(<Chip label="Filters" on expanded={expanded} onPress={noop} />);
    const chip = container.querySelector('[role="button"]')!;
    expect(chip.getAttribute('aria-expanded')).toBe(said);
    expect(chip.hasAttribute('aria-pressed')).toBe(false);
  });

  it('gets a solid card and a low shadow when it floats over the map', async () => {
    const { container } = await render(<Chip label="Layers" floating onPress={noop} />);
    const chip = container.querySelector('[role="button"]') as HTMLElement;
    expect(chip.style.backgroundColor).toBe('rgb(20, 27, 51)');
    expect(chip.style.boxShadow).toBe('0 2px 8px rgba(0, 0, 0, 0.45)');
    expect(chip.style.minHeight).toBe('44px');
  });

  it('hands its element to the ref', async () => {
    const ref = createRef<HostInstance>();
    const { container } = await render(<Chip label="Layers" ref={ref} onPress={noop} />);
    expect(ref.current).toBe(container.querySelector('[role="button"]'));
  });
});
