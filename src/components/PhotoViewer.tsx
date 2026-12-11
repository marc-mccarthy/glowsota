import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { Modal, PanResponder, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import type { IconProps } from '@/components/Icon.types';
import { stepPhoto, swipeStep } from '@/lib/display';
import { PHOTO_REPORTS } from '@/lib/social';
import { photoUrl } from '@/lib/supabase';
import { c } from '@/lib/theme';

type Photo = { id: string; full: string; thumb: string };

type Props = {
  photos: Photo[];
  title: string;
  /** The open photo, or null when the viewer is closed. */
  index: number | null;
  onIndex: (index: number | null) => void;
  /** Reports the open photo to the moderators with one of `PHOTO_REPORTS`. */
  onReport?: (photo: Photo, reason: string) => void;
};

function RoundButton({ icon, label, onPress }: { icon: IconProps['name']; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,16,32,0.75)' }}>
      <Icon name={icon} size={24} color={c.text} />
    </Pressable>
  );
}

/** A display's photos one at a time on a black screen. Escape closes it; a swipe moves, and the arrow keys on the web. */
export function PhotoViewer({ photos, title, index, onIndex, onReport }: Props) {
  const insets = useSafeAreaInsets();
  const count = photos.length;
  // The list can shrink while open, when a refetch drops a removed photo.
  const open = index !== null && index < count;
  const step = (delta: number) => index !== null && onIndex(stepPhoto(index, delta, count));
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderRelease: (_e, g) => {
          const delta = swipeStep(g.dx, g.dy);
          if (delta && index !== null) onIndex(stepPhoto(index, delta, count));
        },
      }),
    [index, count, onIndex],
  );
  // Kept by photo, so moving to another photo or closing the viewer hides the reasons.
  const [reportingAt, setReportingAt] = useState<number | null>(null);
  const reporting = reportingAt !== null && reportingAt === index;
  const close = () => {
    setReportingAt(null);
    onIndex(null);
  };

  useEffect(() => {
    if (!open || Platform.OS !== 'web' || count < 2) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') onIndex(stepPhoto(index, -1, count));
      if (e.key === 'ArrowRight') onIndex(stepPhoto(index, 1, count));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, index, count, onIndex]);

  if (!open) return null;
  const p = photos[index];
  // On the web the Modal is itself the dialog, so it takes the name; on phones the inner view is the dialog.
  const dialog = { 'aria-label': `Photos of ${title}` };
  return (
    <Modal visible transparent animationType="none" onRequestClose={close} {...(Platform.OS === 'web' ? dialog : {})}>
      <View {...(Platform.OS === 'web' ? {} : { role: 'dialog' as const, 'aria-modal': true, ...dialog })} style={{ flex: 1, backgroundColor: '#000' }}>
        <View testID="photo-swipe" style={{ flex: 1 }} {...(count > 1 ? swipe.panHandlers : {})}>
          <Image
            source={{ uri: photoUrl(p.full) }}
            placeholder={{ uri: photoUrl(p.thumb) }}
            contentFit="contain"
            style={{ flex: 1 }}
            accessibilityLabel={`Photo ${index + 1} of ${count} of ${title}`}
          />
        </View>
        <View style={{ position: 'absolute', top: 12 + insets.top, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: c.text, fontSize: 15, fontWeight: '600', backgroundColor: 'rgba(11,16,32,0.75)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
            {index + 1} of {count}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {onReport && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Report photo ${index + 1}`}
                aria-expanded={reporting}
                onPress={() => setReportingAt(reporting ? null : index)}
                style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 24, backgroundColor: 'rgba(11,16,32,0.75)' }}>
                <Text style={{ color: c.text, fontSize: 15, fontWeight: '600' }}>Report</Text>
              </Pressable>
            )}
            <RoundButton icon="close" label="Close photos" onPress={close} />
          </View>
        </View>
        {onReport && reporting && (
          <View style={{ position: 'absolute', top: 72 + insets.top, right: 12, left: 12, alignItems: 'flex-end', gap: 8 }}>
            {PHOTO_REPORTS.map((r) => (
              <Pressable
                key={r.key}
                accessibilityRole="button"
                onPress={() => {
                  setReportingAt(null);
                  onReport(p, r.key);
                }}
                style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 24, backgroundColor: 'rgba(11,16,32,0.9)' }}>
                <Text style={{ color: c.text, fontSize: 15, fontWeight: '600' }}>{r.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {count > 1 && (
          <View style={{ position: 'absolute', bottom: 24 + insets.bottom, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 24 }}>
            <RoundButton icon="back" label="Previous photo" onPress={() => step(-1)} />
            <RoundButton icon="forward" label="Next photo" onPress={() => step(1)} />
          </View>
        )}
      </View>
    </Modal>
  );
}
