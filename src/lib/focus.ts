import { AccessibilityInfo, type HostInstance, Platform } from 'react-native';

/** Moves keyboard and screen-reader focus to a control that replaced the one just pressed. */
export function moveFocus(el: HostInstance | null) {
  if (!el) return;
  if (Platform.OS === 'web') (el as unknown as HTMLElement).focus();
  else AccessibilityInfo.sendAccessibilityEvent(el, 'focus');
}
