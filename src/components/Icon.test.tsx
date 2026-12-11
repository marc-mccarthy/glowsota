import { render } from '@testing-library/react-native';

import type { IconProps } from './Icon.types';
import { ICON_PATHS } from './iconPaths';

// The web test preset would pick Icon.web.tsx; the apps' file is the one under test.
const { Icon } = jest.requireActual<typeof import('./Icon')>('./Icon.tsx');

// The web test preset cannot load the library's web build; plain elements keep the props it is given.
jest.mock('react-native-svg', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const host = (type: string) => (props: object) => createElement(type, props);
  return { __esModule: true, default: host('Svg'), Path: host('Path') };
});

describe('native Icon', () => {
  it.each(Object.keys(ICON_PATHS) as IconProps['name'][])('draws the %s line icon', async (name) => {
    const { toJSON } = await render(<Icon name={name} color="#ffffff" />);
    const drawn = JSON.stringify(toJSON());
    expect(drawn).toContain(ICON_PATHS[name]);
    expect(drawn).toContain('#ffffff');
  });
});
