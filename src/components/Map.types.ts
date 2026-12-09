import type { Pin } from '@/lib/types';

export type MapProps = {
  pins?: Pin[];
  onPinPress?: (pin: Pin) => void;
  /** Pick mode: a tap drops one marker and reports its position. */
  onPick?: (lng: number, lat: number) => void;
  picked?: { lng: number; lat: number } | null;
  center?: [number, number];
  zoom?: number;
};
