import type { HeatCell } from '@/lib/heat';
import type { MapRoute } from '@/lib/mapLayers';
import type { Box, View } from '@/lib/mapView';
import type { HotStreet, Neighborhood } from '@/lib/streets';
import type { Pin } from '@/lib/types';

export type MapProps = {
  pins?: Pin[];
  /** The search box and filter chips float over this map's top on phones, so its buttons start below them. */
  floatingTop?: boolean;
  /** Glowing lines drawn under the pins. */
  streets?: HotStreet[];
  /** Labeled halos at city zoom levels. */
  neighborhoods?: Neighborhood[];
  /** Where displays are, drawn as a heat layer in place of the pin clusters; null or missing is off. */
  heat?: HeatCell[] | null;
  /** Shows a heat map button on the map that calls this. */
  onToggleHeat?: () => void;
  onPinPress?: (pin: Pin) => void;
  /** Pick mode: a tap drops one marker, which can be dragged, and reports its position. */
  onPick?: (lng: number, lat: number) => void;
  picked?: { lng: number; lat: number } | null;
  /** A searched place, marked without moving the map. */
  marker?: { lng: number; lat: number } | null;
  center?: [number, number];
  zoom?: number;
  /** Asks for the browser's location once the map loads and flies there when allowed. */
  locate?: boolean;
  /** Called once the map loads and after every pan or zoom. */
  onMoveEnd?: (view: View, bounds: Box) => void;
  /** The map eases here whenever a new object is passed. */
  focus?: { lng: number; lat: number; zoom?: number } | null;
  selectedId?: string | null;
  /** A display hovered in a list, ringed on the map. */
  hoveredId?: string | null;
  /** Reports the pin under the mouse, or null when it leaves. */
  onPinHover?: (id: string | null) => void;
  /** A planned lights route: its road path, numbered stops and, for Date night, the treat it ends at; the map fits it into view when it changes. */
  route?: MapRoute | null;
  /** Height in pixels of what covers the bottom of the map (the phone's sheet). */
  bottomInset?: number;
};
