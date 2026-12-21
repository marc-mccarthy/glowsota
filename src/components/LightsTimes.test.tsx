import { Text, View } from 'react-native';

import { LightsTimes } from '@/components/LightsTimes';
import { s } from '@/lib/theme';
import { cleanup, press, render } from '@/testing/web';

afterEach(cleanup);

const ON = ['At dusk', '4 pm', '4:30 pm', '5 pm', '5:30 pm', '6 pm', '7 pm'];
const OFF = ['Not sure', '8 pm', '9 pm', '10 pm', '11 pm', 'Midnight', '1 am', 'All night'];

const chips = (group: Element) => [...group.querySelectorAll('[role="button"]')];
const pressed = (group: Element) => chips(group).filter((chip) => chip.getAttribute('aria-pressed') === 'true').map((chip) => chip.textContent);

describe('LightsTimes', () => {
  it('offers every on time and every off time as named chips in two labelled groups', async () => {
    const { container } = await render(<LightsTimes value={{ on: null, off: null }} onChange={() => {}} />);
    const [on, off] = [...container.querySelectorAll('[role="group"]')];
    expect(container.querySelectorAll('[role="group"]')).toHaveLength(2);
    expect(on.getAttribute('aria-label')).toBe('Lights on');
    expect(off.getAttribute('aria-label')).toBe('Lights off');
    expect(on.firstElementChild!.textContent).toBe('Lights on');
    expect(off.firstElementChild!.textContent).toBe('Lights off');
    expect(chips(on).map((chip) => chip.textContent)).toEqual(ON);
    expect(chips(off).map((chip) => chip.textContent)).toEqual(OFF);
    expect(chips(on).map((chip) => chip.getAttribute('aria-label'))).toEqual(ON.map((label) => `Lights on: ${label}`));
    expect(chips(off).map((chip) => chip.getAttribute('aria-label'))).toEqual(OFF.map((label) => `Lights off: ${label}`));
  });

  it('marks only the unknown choices as picked when no time is set', async () => {
    const { container } = await render(<LightsTimes value={{ on: null, off: null }} onChange={() => {}} />);
    const [on, off] = [...container.querySelectorAll('[role="group"]')];
    expect(pressed(on)).toEqual(['At dusk']);
    expect(pressed(off)).toEqual(['Not sure']);
    expect(chips(on).filter((chip) => chip.getAttribute('aria-pressed') === 'false')).toHaveLength(6);
  });

  it('marks only the chosen time in each group', async () => {
    const { container } = await render(<LightsTimes value={{ on: '17:30', off: '07:00' }} onChange={() => {}} />);
    const [on, off] = [...container.querySelectorAll('[role="group"]')];
    expect(pressed(on)).toEqual(['5:30 pm']);
    expect(pressed(off)).toEqual(['All night']);
  });

  it('changes only the on time when an on chip is tapped', async () => {
    const onChange = jest.fn();
    const { container } = await render(<LightsTimes value={{ on: '17:00', off: '22:00' }} onChange={onChange} />);
    await press(container.querySelector('[aria-label="Lights on: 6 pm"]')!);
    expect(onChange.mock.calls).toEqual([[{ on: '18:00', off: '22:00' }]]);
    await press(container.querySelector('[aria-label="Lights on: At dusk"]')!);
    expect(onChange).toHaveBeenLastCalledWith({ on: null, off: '22:00' });
  });

  it('changes only the off time when an off chip is tapped', async () => {
    const onChange = jest.fn();
    const { container } = await render(<LightsTimes value={{ on: '17:00', off: '22:00' }} onChange={onChange} />);
    await press(container.querySelector('[aria-label="Lights off: Midnight"]')!);
    expect(onChange.mock.calls).toEqual([[{ on: '17:00', off: '00:00' }]]);
  });

  it('lays the groups out 10 px apart, each with a dim bold title 6 px above a wrapping row of chips', async () => {
    const { container } = await render(<LightsTimes value={{ on: null, off: null }} onChange={() => {}} />);
    const probe = await render(<><Text style={s.dim}>probe</Text><View style={s.row} /></>);
    const [dim, row] = [...probe.container.children].map((el) => el.className);
    expect(container.firstElementChild!.getAttribute('style')).toBe('gap: 10px;');
    for (const group of container.querySelectorAll('[role="group"]')) {
      expect(group.getAttribute('style')).toBe('gap: 6px;');
      expect(group.children[0].className).toBe(dim);
      expect(group.children[0].getAttribute('style')).toBe('font-weight: 600;');
      expect(group.children[1].className).toBe(row);
    }
  });
});
