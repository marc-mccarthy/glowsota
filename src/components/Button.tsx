import { ActivityIndicator, Pressable, Text, type ViewStyle } from 'react-native';

import { s } from '@/lib/theme';

type Props = {
  title: string;
  onPress?: () => void;
  ghost?: boolean;
  busy?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  /** Read aloud instead of the title. */
  label?: string;
  /** For on/off buttons such as the star. */
  pressed?: boolean;
};

export function Button({ title, onPress, ghost, busy, disabled, style, label, pressed }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={pressed}
      onPress={onPress}
      disabled={disabled || busy}
      style={[s.btn, ghost && s.btnGhost, (disabled || busy) && { opacity: 0.5 }, style]}>
      {busy ? <ActivityIndicator /> : <Text style={ghost ? s.btnGhostText : s.btnText}>{title}</Text>}
    </Pressable>
  );
}
