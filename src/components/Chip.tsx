import type { Ref } from 'react';
import { type HostInstance, Pressable, Text } from 'react-native';

import { c, s, shadow } from '@/lib/theme';

type Props = { label: string; on?: boolean; onPress: () => void; a11y?: string; floating?: boolean; expanded?: boolean; ref?: Ref<HostInstance> };

/** A toggle chip, or a plain button when `on` is left out; `floating` gives it a solid card and a shadow so it reads over the map. */
export function Chip({ label, on, onPress, a11y, floating, expanded, ref }: Props) {
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      aria-pressed={expanded === undefined ? on : undefined}
      aria-expanded={expanded}
      accessibilityLabel={a11y ?? label}
      onPress={onPress}
      style={[
        s.chip,
        floating && { backgroundColor: c.card, boxShadow: shadow.low },
        on && s.chipOn,
        { minHeight: 44, justifyContent: 'center' },
      ]}>
      <Text style={{ color: on ? c.onGlow : c.text, fontWeight: on ? '700' : '500', fontSize: 14 }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}
