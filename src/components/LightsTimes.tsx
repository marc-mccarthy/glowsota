import { Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { OFF_TIMES, ON_TIMES, type Times } from '@/lib/nightly';
import { s } from '@/lib/theme';

type Props = { value: Times; onChange: (next: Times) => void };

/** When the lights come on and go off each night, picked by tap so nobody types a time. */
export function LightsTimes({ value, onChange }: Props) {
  const group = (title: string, key: keyof Times, options: typeof ON_TIMES) => (
    <View style={{ gap: 6 }} role="group" aria-label={title}>
      <Text style={[s.dim, { fontWeight: '600' }]}>{title}</Text>
      <View style={s.row}>
        {options.map((o) => (
          <Chip key={o.label} label={o.label} a11y={`${title}: ${o.label}`} on={value[key] === o.value}
            onPress={() => onChange({ ...value, [key]: o.value })} />
        ))}
      </View>
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      {group('Lights on', 'on', ON_TIMES)}
      {group('Lights off', 'off', OFF_TIMES)}
    </View>
  );
}
