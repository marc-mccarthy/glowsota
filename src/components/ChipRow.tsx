import { type ReactNode, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, type ScrollViewInstance, Text, useWindowDimensions, View } from 'react-native';

import { c, shadow } from '@/lib/theme';

type Props = { label: string; name: string; testID?: string; children: ReactNode };

/**
 * One scrolling row of chips. A mouse cannot scroll a row sideways, so on a wide web screen arrow
 * buttons show at an end that has more chips past it; phones swipe.
 */
export function ChipRow({ label, name, testID, children }: Props) {
  const ref = useRef<ScrollViewInstance>(null);
  const { width } = useWindowDimensions();
  const [view, setView] = useState(0);
  const [content, setContent] = useState(0);
  const [x, setX] = useState(0);
  const arrows = Platform.OS === 'web' && width >= 768;
  const go = (dx: number) => ref.current?.scrollTo({ x: Math.max(0, Math.min(content - view, x + dx)), animated: false });
  const arrow = (side: 'left' | 'right') => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Scroll ${name} ${side}`}
      // Tab already scrolls each chip into view, so the arrows stay out of the Tab order.
      tabIndex={-1}
      onPress={() => go((side === 'left' ? -0.75 : 0.75) * view)}
      style={{
        position: 'absolute', top: 2, [side]: 0, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
        backgroundColor: c.card, borderWidth: 1, borderColor: c.line, boxShadow: shadow.low,
      }}>
      <Text style={{ color: c.text, fontSize: 22, lineHeight: 24 }}>{side === 'left' ? '‹' : '›'}</Text>
    </Pressable>
  );
  return (
    <View>
      <ScrollView
        ref={ref}
        testID={testID}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
        accessibilityLabel={label}
        // A chip scrolled into view by Tab stops clear of the 44 px arrows.
        style={arrows ? ({ scrollPaddingInline: 52 } as object) : undefined}
        // The browser leaves a half-shown chip where it is on focus, under an arrow.
        onFocus={arrows ? (e) => (e.target as unknown as Element).scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) : undefined}
        onLayout={(e) => setView(e.nativeEvent.layout.width)}
        onContentSizeChange={(w) => setContent(w)}
        onScroll={(e) => setX(e.nativeEvent.contentOffset.x)}
        scrollEventThrottle={16}>
        {children}
      </ScrollView>
      {arrows && x > 1 && arrow('left')}
      {arrows && x < content - view - 1 && arrow('right')}
    </View>
  );
}
