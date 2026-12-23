import { Icon } from './Icon';
import type { IconProps } from './Icon.types';
import { ICON_PATHS } from './iconPaths';
import { cleanup, render } from '@/testing/web';

afterEach(cleanup);

const SHAPES: Record<IconProps['name'], string> = {
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM15.2 15.2 20 20',
  close: 'M6 6l12 12M18 6 6 18',
  lights: 'M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  pin: 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11ZM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  place: 'M4 20V9l5-4 5 4v11M14 20v-7l3-2.5 3 2.5v7M3 20h18M8 13h2M8 16.5h2',
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  share: 'M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7',
  save: 'M6.5 3.5h11v17l-5.5-4.2-5.5 4.2Z',
  directions: 'M12 2.8 21.2 12 12 21.2 2.8 12ZM9 14.5V12a1 1 0 0 1 1-1h5M13 9l2 2-2 2',
  person: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.5 20.5a7.5 7.5 0 0 1 15 0',
};

describe('the icon shapes', () => {
  it('holds exactly the eleven line icons the app draws', () => {
    expect(ICON_PATHS).toEqual(SHAPES);
  });
});

describe('web Icon', () => {
  it.each(Object.entries(SHAPES) as [IconProps['name'], string][])('draws the %s line icon as one path', async (name, shape) => {
    const { container } = await render(<Icon name={name} color="#ffffff" />);
    const paths = container.querySelectorAll('svg > path');
    expect(paths).toHaveLength(1);
    expect(paths[0].getAttribute('d')).toBe(shape);
  });

  it('draws a 20 pixel round line in the given color, hidden from screen readers and never squeezed by a row', async () => {
    const { container } = await render(<Icon name="search" color="#8fb8ff" />);
    const svg = container.querySelector('svg')!;
    const attributes = Object.fromEntries([...svg.attributes].map((a) => [a.name, a.value]));
    expect(attributes).toEqual({
      width: '20',
      height: '20',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: '#8fb8ff',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      style: 'flex-shrink: 0;',
    });
  });

  it('draws at the size asked for', async () => {
    const { container } = await render(<Icon name="close" color="#fff" size={32} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe('32');
    expect(svg.getAttribute('height')).toBe('32');
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
  });
});
