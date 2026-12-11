import { activateKeepAwakeAsync, deactivateKeepAwake, isAvailableAsync } from 'expo-keep-awake';
import { useEffect } from 'react';
import { Platform } from 'react-native';

let mounts = 0;

/** Keeps the screen on while mounted and `on`. A browser drops the lock when the tab hides, so it is taken again when the tab shows. */
export function useAwake(on = true) {
  useEffect(() => {
    if (!on) return;
    // One tag per screen: two drive screens (a double tap on Go) sharing a tag left a lock held after End.
    const TAG = `drive-mode-${++mounts}`;
    let held = false;
    let gone = false;
    const take = async () => {
      if (!(await isAvailableAsync())) return;
      try {
        await activateKeepAwakeAsync(TAG);
      } catch (e) {
        // Drive mode still works; the phone may dim as usual.
        console.warn('Could not keep the screen on', e);
        return;
      }
      held = true;
      if (gone) release();
    };
    const release = () => {
      if (!held) return;
      held = false;
      void deactivateKeepAwake(TAG);
    };
    const shown = () => {
      if (document.visibilityState === 'visible') void take();
    };
    void take();
    const web = Platform.OS === 'web' && typeof document !== 'undefined';
    if (web) document.addEventListener('visibilitychange', shown);
    return () => {
      gone = true;
      if (web) document.removeEventListener('visibilitychange', shown);
      release();
    };
  }, [on]);
}
