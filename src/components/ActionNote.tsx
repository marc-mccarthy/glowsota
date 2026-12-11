import { Text, View } from 'react-native';

import type { NoteSpot } from '@/lib/display';
import { s } from '@/lib/theme';

export type Note = { text: string; spot: NoteSpot; error: boolean };

/**
 * An action's message at one spot in the display panel. The status region stays on the page so a
 * screen reader announces the success text when it appears; an error is an alert. A `quiet` note was already
 * announced at another spot, so it shows outside the status region.
 */
export function ActionNote({ note, spot, quiet = false }: { note: Note | null; spot: NoteSpot; quiet?: boolean }) {
  const here = note?.spot === spot ? note : null;
  const text = here && !here.error && <Text style={[s.card, s.text, { marginTop: 8 }]}>{here.text}</Text>;
  return (
    <View>
      <View role="status" accessibilityLiveRegion="polite">
        {!quiet && text}
      </View>
      {quiet && text}
      {here?.error && <Text role="alert" style={[s.error, { marginTop: 8 }]}>{here.text}</Text>}
    </View>
  );
}
