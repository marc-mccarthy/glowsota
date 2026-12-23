import { Linking } from 'react-native';

import { appleLegs, googleLegs, type RouteStop } from '@/lib/route';
import { cleanup, press, render } from '@/testing/web';

import { RouteActions, StopRow } from './RouteParts';

let mockDevice = 'computer';
jest.mock('@/lib/drive', () => ({
  get thisDevice() {
    return mockDevice;
  },
}));
jest.mock('@/components/Button', () => ({
  Button: ({ title, onPress, ...rest }: { title: string; onPress?: () => void }) =>
    jest.requireActual('react').createElement('button', { 'data-button': title, 'data-props': JSON.stringify(rest), onClick: onPress }, title),
}));

const HOUSE: RouteStop = { kind: 'display', id: 'a', slug: 'candy-lane', title: 'Candy Lane', city: 'Edina', lng: -93.1, lat: 44.9, displays: 1, lit: 1, popular: 3, lights: 1 };
const STREET: RouteStop = { kind: 'street', id: 's', slug: null, title: 'Elm Street', city: 'Edina', lng: -93.2, lat: 44.8, displays: 4, lit: 0, popular: 2, lights: 4 };

const openURL = jest.spyOn(Linking, 'openURL');

beforeEach(() => {
  mockDevice = 'computer';
  openURL.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

const style = (el: Element | null | undefined) => el?.getAttribute('style');
const props = (el: Element) => JSON.parse(el.getAttribute('data-props')!);
const buttons = (container: Element) => [...container.querySelectorAll('[data-button]')];

describe('StopRow', () => {
  it('names a lit display with its number, city and lit note, and opens it when pressed', async () => {
    const onOpen = jest.fn();
    const { container } = await render(<StopRow stop={HOUSE} n={2} onOpen={onOpen} />);
    const row = container.querySelector('[data-testid="route-stop-2"]')!;
    expect(row.getAttribute('role')).toBe('button');
    expect(row.getAttribute('aria-label')).toBe('Stop 2: Candy Lane, Edina · Lit tonight. Open');
    expect(row.textContent).toBe('2Candy LaneEdina · Lit tonight');
    expect(container.querySelectorAll('[role="button"]')).toHaveLength(1);
    expect(onOpen).not.toHaveBeenCalled();
    await press(row);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith(HOUSE);
  });

  it('lays the row out as a numbered badge beside the name, with the lit note in gold', async () => {
    const { container } = await render(<StopRow stop={HOUSE} n={2} onOpen={jest.fn()} />);
    const row = container.querySelector('[data-testid="route-stop-2"]')!;
    expect(style(container.firstElementChild)).toBe('flex-direction: row; align-items: center; gap: 8px;');
    expect(style(row)).toBe('flex: 1 1 0%; flex-direction: row; gap: 12px; align-items: center; min-height: 52px; padding-top: 4px; padding-bottom: 4px;');
    const [badge, words] = [...row.children];
    expect(style(badge)).toBe(
      'width: 30px; height: 30px; border-top-left-radius: 15px; border-top-right-radius: 15px; border-bottom-right-radius: 15px; border-bottom-left-radius: 15px; background-color: rgb(143, 184, 255); align-items: center; justify-content: center;',
    );
    expect(style(badge.firstElementChild)).toBe('color: rgb(11, 16, 32); font-weight: 700;');
    expect(style(words)).toBe('flex: 1 1 0%; gap: 2px;');
    const [name, detail] = [...words.children];
    expect(style(name)).toBe('font-weight: 600;');
    expect(name.className).toContain('r-color-');
    expect(name.className).toContain('r-whiteSpace-');
    expect(style(detail)).toBe('color: rgb(255, 209, 102);');
    expect(detail.className).toContain('r-fontSize-');
  });

  it('leaves the detail of a stop nobody reported lit in the dim color', async () => {
    const { container } = await render(<StopRow stop={{ ...HOUSE, lit: 0 }} n={1} onOpen={jest.fn()} />);
    const row = container.querySelector('[data-testid="route-stop-1"]')!;
    expect(row.getAttribute('aria-label')).toBe('Stop 1: Candy Lane, Edina. Open');
    const detail = row.children[1].children[1];
    expect(detail.textContent).toBe('Edina');
    expect(style(detail)).toBeNull();
    expect(detail.className).toContain('r-color-');
  });

  it('shows no detail line and no comma for a display with nothing to say', async () => {
    const { container } = await render(<StopRow stop={{ ...HOUSE, city: null, lit: 0, title: null }} n={3} onOpen={jest.fn()} />);
    const row = container.querySelector('[data-testid="route-stop-3"]')!;
    expect(row.getAttribute('aria-label')).toBe('Stop 3: A display. Open');
    expect(row.children[1].children).toHaveLength(1);
    expect(row.textContent).toBe('3A display');
  });

  it('says a street is shown on the map, with its display count', async () => {
    const { container } = await render(<StopRow stop={STREET} n={1} onOpen={jest.fn()} />);
    expect(container.querySelector('[data-testid="route-stop-1"]')!.getAttribute('aria-label')).toBe(
      'Stop 1: Elm Street, A street with 4 displays · Edina. Show on the map',
    );
  });

  it('offers no Remove button unless the tour can be changed', async () => {
    const { container } = await render(<StopRow stop={HOUSE} n={1} onOpen={jest.fn()} />);
    expect(buttons(container)).toHaveLength(0);
  });

  it('gives the owner a Remove button that takes that stop off and never opens it', async () => {
    const onOpen = jest.fn();
    const onRemove = jest.fn();
    const { container } = await render(<StopRow stop={HOUSE} n={1} onOpen={onOpen} onRemove={onRemove} />);
    const [remove] = buttons(container);
    expect(buttons(container)).toHaveLength(1);
    expect(remove.getAttribute('data-button')).toBe('Remove');
    expect(props(remove)).toEqual({ ghost: true, label: 'Take Candy Lane off the tour' });
    await press(remove);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(HOUSE);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows the Remove button busy while the stop is being taken off', async () => {
    const { container } = await render(<StopRow stop={HOUSE} n={1} onOpen={jest.fn()} onRemove={jest.fn()} removing />);
    expect(props(buttons(container)[0])).toEqual({ ghost: true, label: 'Take Candy Lane off the tour', busy: true });
  });
});

describe('RouteActions', () => {
  const eleven = Array.from({ length: 11 }, (_, i) => ({ lng: -93 - i / 100, lat: 45 + i / 100 }));

  it('shows nothing when there are no points', async () => {
    const { container } = await render(<RouteActions points={[]} travel="drive" />);
    expect(container.innerHTML).toBe('');
  });

  it('offers one outline button per maps app for a short route and opens that app\'s link', async () => {
    const { container } = await render(<RouteActions points={[HOUSE, STREET]} travel="walk" />);
    expect(style(container.firstElementChild)).toBe('gap: 8px;');
    const [google, apple] = buttons(container);
    expect(buttons(container).map((b) => b.textContent)).toEqual(['Open in Google Maps', 'Open in Apple Maps']);
    expect(props(google)).toEqual({ ghost: true, icon: 'directions' });
    expect(props(apple)).toEqual({ ghost: true });
    expect(openURL).not.toHaveBeenCalled();
    await press(google);
    expect(openURL).toHaveBeenLastCalledWith(googleLegs([HOUSE, STREET], 'walk')[0]);
    expect(openURL.mock.calls[0][0]).toContain('travelmode=walking');
    await press(apple);
    expect(openURL).toHaveBeenLastCalledWith(appleLegs([HOUSE, STREET], 'walk')[0]);
    expect(openURL.mock.calls[1][0]).toContain('mode=walking');
    expect(openURL).toHaveBeenCalledTimes(2);
  });

  it('splits a long route into numbered parts, each with its own link', async () => {
    const { container } = await render(<RouteActions points={eleven} travel="drive" />);
    expect(buttons(container).map((b) => b.textContent)).toEqual([
      'Google Maps, part 1 of 2', 'Google Maps, part 2 of 2', 'Apple Maps, part 1 of 2', 'Apple Maps, part 2 of 2',
    ]);
    expect(buttons(container).map((b) => props(b).icon)).toEqual(['directions', 'directions', undefined, undefined]);
    await press(buttons(container)[1]);
    expect(openURL).toHaveBeenLastCalledWith(googleLegs(eleven, 'drive')[1]);
    await press(buttons(container)[3]);
    expect(openURL).toHaveBeenLastCalledWith(appleLegs(eleven, 'drive')[1]);
  });

  it('leaves Apple Maps out on Android', async () => {
    mockDevice = 'android';
    const { container } = await render(<RouteActions points={[HOUSE]} travel="drive" />);
    expect(buttons(container).map((b) => b.textContent)).toEqual(['Open in Google Maps']);
  });

  it('keeps Apple Maps on an Apple device', async () => {
    mockDevice = 'apple';
    const { container } = await render(<RouteActions points={[HOUSE]} travel="drive" />);
    expect(buttons(container).map((b) => b.textContent)).toEqual(['Open in Google Maps', 'Open in Apple Maps']);
  });
});
