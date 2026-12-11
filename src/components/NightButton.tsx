import { ActivityIndicator, Pressable, Text, type ViewStyle } from 'react-native';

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
};

/** A button for the car at night (drive mode, light hunt): at least 56 points, in the dim night colors. */
export function NightButton({ title, onPress, primary, label, busy, disabled, expanded, selected, style }: Props) {
  const on = primary || selected;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-expanded={expanded}
      aria-pressed={selected}
      onPress={onPress}
      disabled={busy || disabled}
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
