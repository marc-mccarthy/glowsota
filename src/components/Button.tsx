import { ActivityIndicator, Pressable, Text, type ViewStyle } from 'react-native';

import { Icon } from '@/components/Icon';
import type { IconProps } from '@/components/Icon.types';
import { c, s } from '@/lib/theme';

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
  icon?: IconProps['name'];
  /** For an action that cannot be undone. */
  danger?: boolean;
  /** Shown beside the spinner while busy. */
  busyTitle?: string;
};

export function Button({ title, onPress, ghost, busy, disabled, style, label, pressed, icon, danger, busyTitle }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={pressed}
      onPress={onPress}
      disabled={disabled || busy}
      style={[s.btn, danger && s.btnDanger, ghost && s.btnGhost, ghost && pressed && s.btnGhostOn, (icon || (busy && busyTitle)) && { flexDirection: 'row', gap: 8 }, (disabled || busy) && { opacity: 0.5 }, style]}>
      {busy && busyTitle ? (
        <>
          <ActivityIndicator color="#1a1300" />
          <Text style={s.btnText}>{busyTitle}</Text>
        </>
      ) : busy ? <ActivityIndicator /> : (
        <>
          {icon && <Icon name={icon} size={18} color={ghost ? (pressed ? c.glow : c.text) : '#1a1300'} />}
          <Text style={ghost ? [s.btnGhostText, pressed && { color: c.glow }] : s.btnText}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}
