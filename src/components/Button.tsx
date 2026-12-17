import type { Ref } from 'react';
import { ActivityIndicator, type HostInstance, Pressable, Text, type ViewStyle } from 'react-native';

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
  ref?: Ref<HostInstance>;
};

export function Button({ title, onPress, ghost, busy, disabled, style, label, pressed, icon, danger, busyTitle, ref }: Props) {
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      // While busy it ignores presses but is not disabled: a disabled web button drops keyboard and screen-reader focus.
      accessibilityLabel={label ?? (busy ? (busyTitle ?? title) : undefined)}
      aria-pressed={pressed}
      aria-busy={busy}
      onPress={busy ? undefined : onPress}
      disabled={disabled}
      style={[s.btn, danger && s.btnDanger, ghost && s.btnGhost, ghost && pressed && s.btnGhostOn, (icon || (busy && busyTitle)) && { flexDirection: 'row', gap: 8 }, (disabled || busy) && { opacity: 0.5 }, style]}>
      {busy && busyTitle ? (
        <>
          <ActivityIndicator color={c.onGlow} />
          <Text style={s.btnText}>{busyTitle}</Text>
        </>
      ) : busy ? <ActivityIndicator /> : (
        <>
          {icon && <Icon name={icon} size={18} color={ghost ? (pressed ? c.glow : c.text) : c.onGlow} />}
          <Text style={ghost ? [s.btnGhostText, pressed && { color: c.glow }] : s.btnText}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}
