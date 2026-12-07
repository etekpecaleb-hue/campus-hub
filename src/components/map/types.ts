import type { SharedValue } from 'react-native-reanimated';

import type { Place, Point } from '@/data/campus';
import type { Padding } from '@/lib/map/geo';
import type { Walk } from '@/lib/walk';

export type PinTone = 'place' | 'store' | 'event' | 'drop' | 'runner';

/** Something pinned on the map: a place, or one of the live layer's stores, events, drop spots or runner. */
export type MapPin = {
  key: string;
  point: Point;
  emoji: string;
  /** What screen readers hear. */
  label: string;
  tone?: PinTone;
  /** Bigger, ringed in the destination colour. */
  selected?: boolean;
  /** The spot isn't confirmed yet: a dashed ring. */
  unsure?: boolean;
  /** A small dot in the corner: a drop spot. */
  dot?: boolean;
  /** Several stores or events at one place. */
  count?: number;
  /** When pins would overlap, the higher priority stays (selected pins always do). */
  priority: number;
  onPress?: () => void;
};

/** Where the camera goes; a new `key` moves it there. */
export type MapCamera = { key: string; fit: Point[]; maxZoom?: number } | { key: string; centre: Point; zoom?: number };

/** What the GL renderers (web and native) take; CampusMapView fills it in from CampusMap's props. */
export type GLMapProps = {
  route?: Walk;
  from?: Place;
  to?: Place;
  /** Names printed at the route's ends, as the drawn map does. */
  fromLabel?: string;
  toLabel?: string;
  /** The "you're here" dot. */
  you?: Point;
  progress?: SharedValue<number>;
  marker: string;
  showMarker: boolean;
  pins: MapPin[];
  camera: MapCamera;
  /** Screen space covered by panels: fitting and flying keep what matters out from under them. */
  padding: Padding;
  label: string;
  /** In a scrolling page: Ctrl + scroll or two fingers move the map, so one finger still scrolls the page. */
  cooperative: boolean;
  onMapPress?: (p: Point) => void;
  /** Shows the "centre on me" button. */
  onLocate?: () => void;
  locating?: boolean;
  /** The GL map couldn't start (no WebGL context left, files missing): show the drawn map instead. */
  onFailed: () => void;
};
