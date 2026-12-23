import { render } from '@testing-library/react-native';

import type { IconProps } from './Icon.types';
import { ICON_PATHS } from './iconPaths';

// The web test preset would pick Icon.web.tsx; the apps' file is the one under test.
const { Icon } = jest.requireActual('./Icon.tsx') as typeof import('./Icon');

// The web test preset cannot load the library's web build; plain elements keep the props it is given.
jest.mock('react-native-svg', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const host = (type: string) => (props: object) => createElement(type, props);
  return { __esModule: true, default: host('Svg'), Path: host('Path') };
});

type Drawn = { type: string; props: Record<string, unknown>; children: Drawn[] };

async function draw(props: IconProps) {
  const { toJSON } = await render(<Icon {...props} />);
  return toJSON() as unknown as Drawn;
}

describe('native Icon', () => {
  it.each(Object.keys(ICON_PATHS) as IconProps['name'][])('draws the %s line icon', async (name) => {
    const { toJSON } = await render(<Icon name={name} color="#ffffff" />);
    const drawn = JSON.stringify(toJSON());
    expect(drawn).toContain(ICON_PATHS[name]);
    expect(drawn).toContain('#ffffff');
  });

  it('draws one path as a 20 point round line in the given color, hidden from screen readers and never squeezed by a row', async () => {
    const svg = await draw({ name: 'back', color: '#8fb8ff' });
    expect(svg.type).toBe('Svg');
    expect(svg.props).toEqual({
      width: 20,
      height: 20,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: '#8fb8ff',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      accessible: false,
      importantForAccessibility: 'no-hide-descendants',
      style: { flexShrink: 0 },
    });
    expect(svg.children.map((child) => [child.type, child.props, child.children])).toEqual([['Path', { d: 'M15 5l-7 7 7 7' }, []]]);
  });

  it('draws at the size asked for', async () => {
    const svg = await draw({ name: 'close', color: '#fff', size: 32 });
    expect(svg.props.width).toBe(32);
    expect(svg.props.height).toBe(32);
    expect(svg.props.viewBox).toBe('0 0 24 24');
  });
});
