import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import type { LngLat } from '@/lib/geocoder';
import { appleUrl, googleLegs, type RouteStop, stopLabel, stopName } from '@/lib/route';
import type { Travel } from '@/lib/router';
import { c, s } from '@/lib/theme';

type StopProps = {
  stop: RouteStop;
  n: number;
  onOpen: (s: RouteStop) => void;
  /** The tour's owner can take a stop off. */
  onRemove?: (s: RouteStop) => void;
  removing?: boolean;
};

export function StopRow({ stop, n, onOpen, onRemove, removing }: StopProps) {
  const detail = stopLabel(stop);
  const name = stopName(stop);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Stop ${n}: ${name}${detail ? `, ${detail}` : ''}. ${stop.kind === 'street' ? 'Show on the map' : 'Open'}`}
        testID={`route-stop-${n}`}
        onPress={() => onOpen(stop)}
        style={{ flex: 1, flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 52, paddingVertical: 4 }}>
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.route, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: c.bg, fontWeight: '700' }}>{n}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[s.text, { fontWeight: '600' }]} numberOfLines={1}>{name}</Text>
          {detail ? <Text style={[s.dim, stop.lit > 0 && { color: c.glow }]}>{detail}</Text> : null}
        </View>
      </Pressable>
      {onRemove ? (
        <Button ghost title="Remove" label={`Take ${name} off the tour`} busy={removing} onPress={() => onRemove(stop)} />
      ) : null}
    </View>
  );
}

/** Hands the stops to Google Maps (legs of 9 waypoints) or Apple Maps (one stop at a time); outline buttons, as Start is the one gold action. */
export function RouteActions({ points, travel }: { points: LngLat[]; travel: Travel }) {
  const [apple, setApple] = useState(0);
  if (!points.length) return null;
  const legs = googleLegs(points, travel);
  const at = apple % points.length;
  return (
    <View style={{ gap: 8 }}>
      {legs.map((url, i) => (
        <Button
          key={url}
          ghost
          icon="directions"
          title={legs.length === 1 ? 'Open in Google Maps' : `Google Maps, part ${i + 1} of ${legs.length}`}
          onPress={() => Linking.openURL(url)}
        />
      ))}
      <Button
        ghost
        title={`Apple Maps, stop ${at + 1} of ${points.length}`}
        label={`Open stop ${at + 1} of ${points.length} in Apple Maps`}
        onPress={() => {
          Linking.openURL(appleUrl(points[at], travel));
          setApple((n) => n + 1);
        }}
      />
    </View>
  );
}
