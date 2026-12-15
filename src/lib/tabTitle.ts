import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Platform } from 'react-native';

const APP = 'Lit & Found';

/** The browser tab's title: the screen's name and the app's, or the app's name alone for the map. */
export const tabTitle = (title?: string | null) => (!title || title === APP ? APP : `${title} | ${APP}`);

/** Names the browser tab after the screen in front; on focus, so going back names the screen it returns to. */
export function useTabTitle(title?: string | null) {
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'web') document.title = tabTitle(title);
    }, [title]),
  );
}
