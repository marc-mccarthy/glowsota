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
  /** The server's time when it answered, in epoch milliseconds; missing only from an older database. */
  as_of?: number;
  id: string;
  slug: string;
  title: string;
  description: string | null;
  address: string;
  city: string;
  zip: string | null;
  state: string | null;
  city_slug: string | null;
  /** Its city page lists it: live, current and Christmas. */
  on_city_page: boolean;
  tags: string[];
  hours: string | null;
  /** The nightly times as "17:30"; null when not set. */
  lights_on: string | null;
  lights_off: string | null;
  fm_station: string | null;
  status: 'pending' | 'live' | 'hidden' | 'removed';
  lng: number;
  lat: number;
  like_count: number;
  comment_count: number;
  owner_listed: boolean;
  /** Whether the caller may claim it, by the database's own rule (a "My house" post only by its poster). */
  claimable: boolean;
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
  following: boolean;
  /** The caller listed it as their own or had a claim approved, so they run it: replies, deletes, hours, tonight's switch. */
  owner: boolean;
  /** The caller's latest claim on it; null when they have none or own it. */
  claim: 'pending' | 'approved' | 'rejected' | null;
  /** The poster's handle; null for places imported from a guide. */
  poster: string | null;
  photos: { id: string; full: string; thumb: string; pending: boolean }[];
  comments: DisplayComment[];
};

export type DisplayComment = {
  id: string;
  body: string;
  created_at: string;
  /** Null on the owner's own comments, which never name them. */
  handle: string | null;
  user_id: string | null;
  reply_to: string | null;
  /** The caller wrote it, even when it carries no name. */
  mine: boolean;
  /** Held for review: only its writer and the moderators see it. */
  pending?: boolean;
  by_owner: boolean;
};

export type ProfileDisplay = { slug: string; title: string; city: string; like_count: number; status: DisplayDetail['status']; thumb: string | null };

export type Profile = {
  id: string;
  handle: string;
  joined: string;
  mine: boolean;
  blocked: boolean;
  following: boolean;
  displays: ProfileDisplay[];
  tours: { id: string; name: string; stops: number; star_count: number }[];
};

export type ListedDisplay = { slug: string; title: string; city: string; thumb: string | null; lit_state: LitState };
export type Person = { id: string; handle: string };
export type MySocial = { saved: ListedDisplay[]; following: ListedDisplay[]; people: Person[]; blocked: Person[] };

export type QueueItem = {
  kind: 'display' | 'photo' | 'comment' | 'report' | 'claim' | 'claim_photo' | 'trash';
  id: string;
  display_id: string | null;
  created_at: string;
  title: string;
  detail: string;
  slug: string | null;
  thumb: string | null;
  reporter: string;
  /** What a report is about, and its id; null for other items. */
  target_type: 'display' | 'photo' | 'comment' | 'user' | 'tour' | null;
  target_id: string | null;
  /** Who a ban on this item would hit. */
  ban_name: string | null;
};

export const TAGS: { key: string; label: string }[] = [
  { key: 'drive_by', label: 'Drive-by' },
  { key: 'walk_through', label: 'Walk-through' },
  { key: 'music_sync', label: 'Synced to music' },
  { key: 'photo_spot', label: 'Photo spot' },
  { key: 'free', label: 'Free' },
  { key: 'ticketed', label: 'Ticketed' },
  { key: 'accessible', label: 'Accessible' },
  { key: 'contest', label: 'City contest' },
];

/** The Twin Cities metro, used as the first map view and the beta's data area. */
export const METRO = { minLng: -94.1, minLat: 44.4, maxLng: -92.5, maxLat: 45.5, center: [-93.2, 44.97] as [number, number] };
