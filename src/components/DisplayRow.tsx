import { Image } from 'expo-image';
import { Pressable, Text, View } from 'react-native';

import { rowLabel } from '@/lib/near';
import { photoUrl } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import type { Pin } from '@/lib/types';

type Row = Pin & { meters?: number };

type Props<T extends Row> = {
  row: T;
  testID: string;
  onOpen: (row: T) => void;
  hovered?: boolean;
  onHover?: (id: string | null) => void;
};

/** One display in a list: photo or lit dot, title, and distance (when known), lit state and stars. */
export function DisplayRow<T extends Row>({ row, testID, onOpen, hovered = false, onHover }: Props<T>) {
  const thumb = photoUrl(row.thumb);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.title}, ${rowLabel(row)}`}
      onPress={() => onOpen(row)}
      onHoverIn={() => onHover?.(row.id)}
      onHoverOut={() => onHover?.(null)}
      onFocus={() => onHover?.(row.id)}
      onBlur={() => onHover?.(null)}
      testID={testID}
      style={{
        flexDirection: 'row', gap: 12, alignItems: 'center', padding: 8, minHeight: 64, borderRadius: 12,
        backgroundColor: hovered ? c.card : 'transparent', borderWidth: 1, borderColor: hovered ? c.line : 'transparent',
      }}>
      {thumb ? (
        <Image source={{ uri: thumb }} contentFit="cover" style={{ width: 56, height: 56, borderRadius: 8 }} accessibilityLabel={`Photo of ${row.title}`} />
      ) : (
        <View style={{ width: 56, height: 56, borderRadius: 8, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: row.lit_state === 'lit' ? c.lit : row.lit_state === 'dark' ? c.dark : c.unsure }} />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.text, { fontWeight: '600' }]} numberOfLines={1}>{row.title}</Text>
        <Text style={[s.dim, row.lit_state === 'lit' && { color: c.glow }]}>{rowLabel(row)}</Text>
      </View>
    </Pressable>
  );
}
