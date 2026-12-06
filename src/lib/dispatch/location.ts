import * as Location from 'expo-location';
import { useEffect, useState } from 'react';

import { fromLatLng } from '@/data/campus';
import { database, type Portal } from '@/lib/backend';

/**
 * Live location for deliveries, over Supabase Realtime broadcast on the delivery's private channel
 * (`delivery:<order id>`). Row-level security on realtime.messages (the dispatch migration) lets
 * only the assigned runner send while they carry the bag, and only that runner and the buyer
 * listen. Broadcasts aren't stored, and nothing here writes a position anywhere or logs one.
 *
 * Positions travel as campus-map metres (data/campus `fromLatLng`), rounded to the metre.
 */
export const deliveryTopic = (orderId: string) => `delivery:${orderId}`;

/** A runner's position as the student receives it, stamped with when it arrived (device ms). */
export type SharedPosition = { x: number; y: number; at: number };

export type ShareState = 'off' | 'starting' | 'sharing' | 'denied' | 'unavailable';

type Client = Awaited<ReturnType<typeof database>>;
type Channel = ReturnType<Client['channel']>;

/** Anything further than this from the campus origin isn't a position worth drawing. */
const FAR = 50_000;

/**
 * The runner app shares where the runner is with the student of each bag they carry. Returns a
 * stop function; `onState` says whether it's sharing, or why not (no permission, no GPS).
 */
export function startSharing(orderIds: string[], onState: (state: ShareState) => void): () => void {
  let stopped = false;
  let client: Client | null = null;
  let watch: Location.LocationSubscription | null = null;
  const channels: { channel: Channel; joined: boolean }[] = [];

  const stop = () => {
    stopped = true;
    watch?.remove();
    watch = null;
    for (const c of channels) if (client) void client.removeChannel(c.channel);
    channels.length = 0;
  };

  void (async () => {
    try {
      onState('starting');
      const permission = await Location.requestForegroundPermissionsAsync();
      if (stopped) return;
      if (!permission.granted) {
        onState('denied');
        return;
      }
      client = await database('runner');
      await client.realtime.setAuth();
      if (stopped) return;
      for (const id of orderIds) {
        const entry = { channel: client.channel(deliveryTopic(id), { config: { private: true, broadcast: { self: false } } }), joined: false };
        entry.channel.subscribe((status) => {
          entry.joined = status === 'SUBSCRIBED';
        });
        channels.push(entry);
      }
      const sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 10_000, distanceInterval: 15 }, (loc) => {
        const p = fromLatLng(loc.coords.latitude, loc.coords.longitude);
        const payload = { x: Math.round(p.x), y: Math.round(p.y) };
        for (const c of channels) if (c.joined) void c.channel.send({ type: 'broadcast', event: 'location', payload });
      });
      if (stopped) {
        sub.remove();
        return;
      }
      watch = sub;
      onState('sharing');
    } catch {
      if (!stopped) onState('unavailable');
    }
  })();

  return stop;
}

/** The student's order screen listens for the runner's position. Returns a stop function. */
export function followRunner(orderId: string, portal: Portal, onPosition: (p: SharedPosition) => void): () => void {
  let stopped = false;
  let client: Client | null = null;
  let channel: Channel | null = null;
  void (async () => {
    try {
      client = await database(portal);
      await client.realtime.setAuth();
      if (stopped) return;
      channel = client
        .channel(deliveryTopic(orderId), { config: { private: true } })
        .on('broadcast', { event: 'location' }, ({ payload }: { payload?: { x?: unknown; y?: unknown } }) => {
          const x = Number(payload?.x);
          const y = Number(payload?.y);
          if (Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < FAR && Math.abs(y) < FAR) onPosition({ x, y, at: Date.now() });
        })
        .subscribe();
    } catch {
      // No live position: the order screen estimates from the walk instead.
    }
  })();
  return () => {
    stopped = true;
    if (client && channel) void client.removeChannel(channel);
  };
}

/** Shares the runner's position while `orderIds` (the bags they carry) isn't empty. */
export function useShareLocation(orderIds: string[]): ShareState {
  const [state, setState] = useState<ShareState>('off');
  const key = [...orderIds].sort().join(',');
  useEffect(() => {
    if (!key) return;
    return startSharing(key.split(','), setState);
  }, [key]);
  return key ? state : 'off';
}

/** The runner's last shared position for this order, while `enabled` (the bag is on its way). */
export function useRunnerPosition(orderId: string | undefined, portal: Portal, enabled: boolean): SharedPosition | null {
  const [position, setPosition] = useState<SharedPosition | null>(null);
  useEffect(() => {
    if (!enabled || !orderId) return;
    return followRunner(orderId, portal, setPosition);
  }, [orderId, portal, enabled]);
  return enabled ? position : null;
}
