import { useState } from 'react';

import { Chip } from '@/components/Chip';
import { ChipRow } from '@/components/ChipRow';
import { activeCount, CHIPS, type Filters, isOn, NO_FILTERS, SEASONS, seasonLabel, toggle } from '@/lib/filters';

type Props = { filters: Filters; onChange: (f: Filters) => void; floating?: boolean };

/** One scrolling row of filter chips; the season chip swaps the row for the four seasons, so it never grows over the map. */
export function FilterBar({ filters, onChange, floating }: Props) {
  const [seasons, setSeasons] = useState(false);
  const count = activeCount(filters);
  // Chips on when the page opens (a shared link) come first, so they show; the order then stays, so no chip moves under a finger.
  const [chips] = useState(() => [...CHIPS].sort((a, b) => Number(isOn(filters, b.key)) - Number(isOn(filters, a.key))));
  return (
    <ChipRow testID="filter-bar" name="filters" label={seasons ? 'Seasons' : 'Filters'}>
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
        : chips.map((x) => (
            <Chip key={x.key} label={x.label} on={isOn(filters, x.key)} floating={floating} onPress={() => onChange(toggle(filters, x.key))} />
          ))}
      {/* Last, so turning a filter on never moves the chips under a finger. */}
      {!seasons && count > 0 && (
        <Chip label={`Clear (${count})`} a11y={`Clear ${count} ${count === 1 ? 'filter' : 'filters'}`} floating={floating} onPress={() => onChange(NO_FILTERS)} />
      )}
    </ChipRow>
  );
}
