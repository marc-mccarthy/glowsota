import Svg, { Path } from 'react-native-svg';

import type { IconProps } from './Icon.types';
import { ICON_PATHS } from './iconPaths';

export function Icon({ name, size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" accessible={false} importantForAccessibility="no-hide-descendants" style={{ flexShrink: 0 }}>
      <Path d={ICON_PATHS[name]} />
    </Svg>
  );
}
