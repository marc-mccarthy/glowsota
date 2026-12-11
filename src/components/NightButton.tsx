import type { Ref } from 'react';
import { ActivityIndicator, type HostInstance, Pressable, Text, type ViewStyle } from 'react-native';

import { night } from '@/lib/theme';

type Props = {
  title: string;
  onPress: () => void;
  primary?: boolean;
  label?: string;
  busy?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  /** A toggle's state, said by screen readers. */
  selected?: boolean;
  style?: ViewStyle;
  ref?: Ref<HostInstance>;
};

/** A button for the car at night (drive mode, light hunt): at least 56 points, in the dim night colors. */
export function NightButton({ title, onPress, primary, label, busy, disabled, expanded, selected, style, ref }: Props) {
  const on = primary || selected;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      // While busy it ignores presses but is not disabled: a disabled web button drops keyboard and screen-reader focus.
      accessibilityLabel={label ?? (busy ? title : undefined)}
      aria-expanded={expanded}
      aria-pressed={selected}
      aria-busy={busy}
      onPress={busy ? undefined : onPress}
      disabled={disabled}
      style={[{
        minHeight: 56, minWidth: 56, borderRadius: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center',
        borderWidth: 1, borderColor: on ? night.glow : night.line, backgroundColor: primary ? night.glow : night.card,
      }, (busy || disabled) && { opacity: 0.5 }, style]}>
      {busy ? <ActivityIndicator color={primary ? night.onGlow : night.text} /> : (
        <Text style={{ color: primary ? night.onGlow : night.text, fontSize: 18, fontWeight: '700', textAlign: 'center' }}>{title}</Text>
      )}
    </Pressable>
  );
}
