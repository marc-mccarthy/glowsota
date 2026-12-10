import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { filterArgs, type Filters } from './filters';
import { fetchMapFile, filePins, filesServe, type Fresh, livePins, type PinsFile, type StatusFile } from './mapFiles';
import type { Box } from './mapView';
import { configured, supabase, useSession } from './supabase';
import type { DisplayDetail, Pin } from './types';

type MapPins = { data: Pin[] | undefined; isError: boolean; refetch: () => unknown };

/**
 * The map's pins. A signed-out or anonymous visitor reads the season's pins file and the status file from
 * storage (reloaded every minute); without them, or for an email account, the map asks the database.
 */
export function useMapPins(box: Box | null, filters: Filters, open: { data: DisplayDetail | null | undefined; dataUpdatedAt: number }): MapPins {
  const session = useSession();
  const fileMode = configured && session !== undefined && filesServe(session, filters);

  const status = useQuery({
    queryKey: ['map-status'],
    enabled: fileMode,
    retry: false,
    refetchInterval: 60_000,
    queryFn: () => fetchMapFile<StatusFile>('status.json'),
  });
  const file = useQuery({
    queryKey: ['pins-file', filters.season],
    enabled: fileMode,
    retry: false,
    staleTime: 60_000,
    // Lit states come from the status file; without it the pins file itself is the newest news.
    refetchInterval: status.isError ? 60_000 : 300_000,
    queryFn: () => fetchMapFile<PinsFile>(`pins-${filters.season}.json`),
  });
  const rows = fileMode && !file.isError ? file.data?.rows : undefined;
  const fileFailed = fileMode && (file.isError || (file.isSuccess && !file.data.rows));

  const db = useQuery({
    queryKey: ['pins', box, filters],
    enabled: configured && !!box && session !== undefined && (!fileMode || fileFailed),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('displays_in_bbox', {
        min_lng: box!.minLng, min_lat: box!.minLat, max_lng: box!.maxLng, max_lat: box!.maxLat, ...filterArgs(filters),
      });
      if (error) throw error;
      return data as Pin[];
    },
  });

  // Kept after the display closes, until a newer file has the news too.
  const [fresh, setFresh] = useState<Record<string, Fresh>>({});
  const d = open.data;
  if (d && open.dataUpdatedAt && fresh[d.id]?.at !== open.dataUpdatedAt) {
    setFresh({ ...fresh, [d.id]: { id: d.id, lit_state: d.lit_state, like_count: d.like_count, at: open.dataUpdatedAt } });
  }
  const at = fileMode ? file.data?.at : undefined;
  const shown = useMemo(
    () => (rows && box && at !== undefined ? livePins(filePins(rows, box, filters, at), at, status.data, fresh, filters.flags.includes('lit')) : undefined),
    [rows, at, box, filters, status.data, fresh],
  );

  if (rows) return { data: shown, isError: false, refetch: () => file.refetch() };
  return { data: db.data, isError: db.isError, refetch: () => db.refetch() };
}
