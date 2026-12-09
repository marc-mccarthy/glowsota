export type LitState = 'lit' | 'dark' | 'unknown';

export type Pin = {
  id: string;
  slug: string;
  title: string;
  lng: number;
  lat: number;
  lit_state: LitState;
  confirmed: boolean;
  like_count: number;
  thumb: string | null;
};

export type DisplayDetail = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  address: string;
  city: string;
  zip: string | null;
  tags: string[];
  hours: string | null;
  fm_station: string | null;
  status: 'pending' | 'live' | 'hidden' | 'removed';
  lng: number;
  lat: number;
  like_count: number;
  comment_count: number;
  owner_listed: boolean;
  is_demo: boolean;
  source: string | null;
  website: string | null;
  starts_on: string | null;
  ends_on: string | null;
  light_count: number | null;
  cost: string | null;
  mine: boolean;
  confirmed: boolean;
  lit_state: LitState;
  last_lit_at: string | null;
  liked: boolean;
  saved: boolean;
  photos: { id: string; full: string; thumb: string; pending: boolean }[];
  comments: { id: string; body: string; created_at: string; handle: string; user_id: string }[];
};

export type QueueItem = {
  kind: 'display' | 'photo' | 'report';
  id: string;
  display_id: string | null;
  created_at: string;
  title: string;
  detail: string;
  slug: string | null;
  thumb: string | null;
  reporter: string;
};

export const TAGS: { key: string; label: string }[] = [
  { key: 'drive_by', label: 'Drive-by' },
  { key: 'walk_through', label: 'Walk-through' },
  { key: 'music_sync', label: 'Synced to music' },
  { key: 'free', label: 'Free' },
  { key: 'ticketed', label: 'Ticketed' },
  { key: 'accessible', label: 'Accessible' },
  { key: 'contest', label: 'City contest' },
];

/** The Twin Cities metro, used as the first map view and the beta's data area. */
export const METRO = { minLng: -94.1, minLat: 44.4, maxLng: -92.5, maxLat: 45.5, center: [-93.2, 44.97] as [number, number] };
