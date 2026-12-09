import { useState } from 'react';
import { ScrollView } from 'react-native';

import { Chip } from '@/components/Chip';
import { activeCount, CHIPS, type Filters, isOn, NO_FILTERS, SEASONS, seasonLabel, toggle } from '@/lib/filters';

type Props = { filters: Filters; onChange: (f: Filters) => void; floating?: boolean };

/** One scrolling row of filter chips; the season chip swaps the row for the four seasons, so it never grows over the map. */
export function FilterBar({ filters, onChange, floating }: Props) {
  const [seasons, setSeasons] = useState(false);
  const count = activeCount(filters);
  return (
    <ScrollView
      testID="filter-bar"
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
      accessibilityLabel={seasons ? 'Seasons' : 'Filters'}>
      <Chip
        label={`${seasonLabel(filters.season)} ▾`}
        a11y={`Season: ${seasonLabel(filters.season)}`}
        on={filters.season !== 'christmas'}
        expanded={seasons}
        floating={floating}
        onPress={() => setSeasons(!seasons)}
      />
      {seasons
        ? SEASONS.map((x) => (
            <Chip
              key={x.key}
              label={x.label}
              on={filters.season === x.key}
              floating={floating}
              onPress={() => {
                setSeasons(false);
                onChange({ ...filters, season: x.key });
              }}
            />
          ))
        : CHIPS.map((x) => (
            <Chip key={x.key} label={x.label} on={isOn(filters, x.key)} floating={floating} onPress={() => onChange(toggle(filters, x.key))} />
          ))}
      {/* Last, so turning a filter on never moves the chips under a finger. */}
      {!seasons && count > 0 && (
        <Chip label={`Clear (${count})`} a11y={`Clear ${count} ${count === 1 ? 'filter' : 'filters'}`} floating={floating} onPress={() => onChange(NO_FILTERS)} />
      )}
    </ScrollView>
  );
}
