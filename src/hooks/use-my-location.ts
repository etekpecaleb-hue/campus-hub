import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';

import { fromLatLng, type Point } from '@/data/campus';
import { nearCampus } from '@/lib/map/overlay';

export type MyLocationState = 'off' | 'asking' | 'on' | 'denied' | 'far' | 'unavailable';

/**
 * Your blue dot on the campus map. Nothing happens until you tap "centre on me": then it asks for
 * permission (foreground only) and follows you while the map is open. The position lives in this
 * hook's state and nowhere else — never stored, sent or logged — and the watch stops when the map
 * closes or you turn it off.
 */
export function useMyLocation() {
  const [state, setState] = useState<MyLocationState>('off');
  const [here, setHere] = useState<Point | undefined>(undefined);
  const watch = useRef<Location.LocationSubscription | null>(null);
  const alive = useRef(true);

  const stop = () => {
    watch.current?.remove();
    watch.current = null;
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop();
    };
  }, []);

  /** Starts following you (asking first); returns where you are once known. */
  const start = async (): Promise<Point | undefined> => {
    if (watch.current) return here;
    setState('asking');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!alive.current) return undefined;
      if (!permission.granted) {
        setState('denied');
        return undefined;
      }
      let first: Point | undefined;
      const onFix = (loc: Location.LocationObject) => {
        const p = fromLatLng(loc.coords.latitude, loc.coords.longitude);
        first ??= p;
        if (!alive.current) return;
        if (nearCampus(p)) {
          setHere(p);
          setState('on');
        } else {
          setHere(undefined);
          setState('far');
        }
      };
      const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (!alive.current) return undefined;
      onFix(now);
      const sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 5_000, distanceInterval: 5 }, onFix);
      if (!alive.current) {
        sub.remove();
        return undefined;
      }
      watch.current = sub;
      return first && nearCampus(first) ? first : undefined;
    } catch {
      if (alive.current) setState('unavailable');
      return undefined;
    }
  };

  const turnOff = () => {
    stop();
    setHere(undefined);
    setState('off');
  };

  return { here, state, start, turnOff };
}
