import { Pressable, Text } from 'react-native';

import { c, s } from '@/lib/theme';

type Props = { label: string; on?: boolean; onPress: () => void; a11y?: string; floating?: boolean; expanded?: boolean };

/** A toggle chip, or a plain button when `on` is left out; `floating` gives it a solid card and a shadow so it reads over the map. */
export function Chip({ label, on, onPress, a11y, floating, expanded }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      aria-pressed={expanded === undefined ? on : undefined}
      aria-expanded={expanded}
      accessibilityLabel={a11y ?? label}
      onPress={onPress}
      style={[
        s.chip,
        floating && { backgroundColor: c.card, boxShadow: '0 2px 8px rgba(0, 0, 0, 0.45)' },
        on && s.chipOn,
        { minHeight: 44, justifyContent: 'center' },
      ]}>
      <Text style={{ color: on ? '#1a1300' : c.text, fontWeight: on ? '700' : '500', fontSize: 14 }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}
