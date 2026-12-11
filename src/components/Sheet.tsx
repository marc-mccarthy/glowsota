import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, Pressable, ScrollView, View, type ViewProps } from 'react-native';

import { type Snap, nextSnap, settleSnap, snapHeights } from '@/lib/mapView';
import { c } from '@/lib/theme';

type Props = {
  snap: Snap;
  onSnap: (snap: Snap) => void;
  windowHeight: number;
  /** The peek's height, taller when the header holds more. */
  peek?: number;
  header: ReactNode;
  children: ReactNode;
};

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced, (e) => console.error('Could not read the reduced motion setting', e));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

/** The phone panel: drags between peek, half and full; the handle steps through them for taps and keyboards. */
export function Sheet({ snap, onSnap, windowHeight, peek, header, children }: Props) {
  const heights = useMemo(() => snapHeights(windowHeight, peek), [windowHeight, peek]);
  const [visible] = useState(() => new Animated.Value(heights[snap]));
  const reduced = useReducedMotion();
  const drag = useRef({ y0: 0, h0: 0, y: 0, t: 0, vy: 0, endedAt: 0 });

  useEffect(() => {
    Animated.timing(visible, { toValue: heights[snap], duration: reduced ? 0 : 200, useNativeDriver: false }).start();
  }, [snap, heights, reduced, visible]);

  // On the web a drag from a header link starts the browser's link drag (which
  // react-native-web treats as a cancel) and ends in a click on that link; swallow both.
  const dragArea = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    const node = dragArea.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !node) return;
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const stopClickAfterDrag = (e: Event) => {
      if (Date.now() - drag.current.endedAt < 500) stop(e);
    };
    node.addEventListener('dragstart', stop);
    node.addEventListener('click', stopClickAfterDrag, true);
    return () => {
      node.removeEventListener('dragstart', stop);
      node.removeEventListener('click', stopClickAfterDrag, true);
    };
  }, []);

  const dragged = (pageY: number) => Math.min(heights.full, Math.max(heights.peek, drag.current.h0 - (pageY - drag.current.y0)));
  const handlers: ViewProps = {
    onStartShouldSetResponderCapture: (e) => {
      drag.current.y0 = e.nativeEvent.pageY;
      return false;
    },
    onMoveShouldSetResponderCapture: (e) => Math.abs(e.nativeEvent.pageY - drag.current.y0) > 6,
    onResponderGrant: (e) => {
      visible.stopAnimation((v) => (drag.current.h0 = v));
      Object.assign(drag.current, { y: e.nativeEvent.pageY, t: e.nativeEvent.timestamp, vy: 0 });
    },
    onResponderMove: (e) => {
      const { pageY, timestamp } = e.nativeEvent;
      const dt = timestamp - drag.current.t;
      if (dt > 0) Object.assign(drag.current, { vy: (pageY - drag.current.y) / dt, y: pageY, t: timestamp });
      visible.setValue(dragged(pageY));
    },
    // On the web a drag over the header text selects it, which would otherwise end the drag.
    onResponderTerminationRequest: () => false,
    onResponderRelease: (e) => settle(dragged(e.nativeEvent.pageY), drag.current.vy),
    onResponderTerminate: () => settle(dragged(drag.current.y), 0),
  };
  function settle(at: number, velocityDown: number) {
    drag.current.endedAt = Date.now();
    const target = settleSnap(at, velocityDown, heights);
    // Animate here too: settling back on the current stop does not change the state.
    Animated.timing(visible, { toValue: heights[target], duration: reduced ? 0 : 200, useNativeDriver: false }).start();
    onSnap(target);
  }

  const label = snap === 'full' ? 'Collapse the panel' : 'Expand the panel';
  return (
    <Animated.View
      testID="sheet"
      style={{
        position: 'absolute', left: 0, right: 0, bottom: 0, height: visible,
        backgroundColor: c.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16,
        borderTopWidth: 1, borderColor: c.line, overflow: 'hidden',
      }}>
      <View ref={dragArea} {...handlers} style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
        <Pressable
          testID="sheet-handle"
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => onSnap(nextSnap(snap))}
          style={{ alignSelf: 'center', width: 88, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c.dim }} />
        </Pressable>
        {header}
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 12 }}>{children}</ScrollView>
    </Animated.View>
  );
}
