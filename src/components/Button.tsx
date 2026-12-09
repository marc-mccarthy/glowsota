import { ActivityIndicator, Pressable, Text, type ViewStyle } from 'react-native';

import { s } from '@/lib/theme';

type Props = {
  title: string;
  onPress?: () => void;
  ghost?: boolean;
  busy?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
};

export function Button({ title, onPress, ghost, busy, disabled, style }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={[s.btn, ghost && s.btnGhost, (disabled || busy) && { opacity: 0.5 }, style]}>
      {busy ? <ActivityIndicator /> : <Text style={ghost ? s.btnGhostText : s.btnText}>{title}</Text>}
    </Pressable>
  );
}
