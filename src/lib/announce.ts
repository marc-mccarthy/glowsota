import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Reads a status message out on iPhone, where VoiceOver ignores live regions. The web and Android
 * read the `role="status"` / `accessibilityLiveRegion` region the message sits in instead.
 * A new `key` reads the same message again.
 */
export function useAnnounce(message: string | null, key: unknown = message) {
  useEffect(() => {
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
    // The key decides when to speak; the message alone would repeat on every redraw otherwise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
