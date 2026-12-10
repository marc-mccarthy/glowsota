import { Text, View } from 'react-native';

import type { NoteSpot } from '@/lib/display';
import { s } from '@/lib/theme';

export type Note = { text: string; spot: NoteSpot; error: boolean };

/**
 * An action's message at one spot in the display panel. The status region stays on the page so a
 * screen reader announces the success text when it appears; an error is an alert.
 */
export function ActionNote({ note, spot }: { note: Note | null; spot: NoteSpot }) {
  const here = note?.spot === spot ? note : null;
  return (
    <View>
      <View role="status" accessibilityLiveRegion="polite">
        {here && !here.error && <Text style={[s.card, s.text, { marginTop: 8 }]}>{here.text}</Text>}
      </View>
      {here?.error && <Text role="alert" style={[s.error, { marginTop: 8 }]}>{here.text}</Text>}
    </View>
  );
}
