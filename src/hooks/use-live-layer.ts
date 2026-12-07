import { placeById, spotById } from '@/data/campus';
import { me } from '@/data/user';
import { useCatalogueEvents, useVendors } from '@/hooks/use-catalogue';
import { useOpenNow } from '@/hooks/use-live-vendor';
import { useNow } from '@/hooks/use-now';
import { ordersLive } from '@/lib/catalogue';
import { fromServer, zonedDate } from '@/lib/clock';
import { STALE_MS } from '@/lib/dispatch/geo';
import { useRunnerPosition } from '@/lib/dispatch/location';
import { eventTiming } from '@/lib/events';
import { dropPins, eventPins, pointAlong, runnerPin, storePins, type LiveLayer, type LivePin } from '@/lib/map/live';
import { walkRoute } from '@/lib/walk';
import { useOrders } from '@/store/orders';
import { useSession } from '@/store/session';

/** The prototype's ride from the store to the door (the order screen uses the same). */
const MOCK_RIDE_MS = 14_000;

/**
 * The map's live layer: stores open now, today's events, drop spots, and your runner — only for your
 * own delivery on its way. Live mode reads the catalogue and the runner's private broadcast
 * (lib/dispatch/location, never stored); mock mode uses the samples and the prototype's ride.
 */
export function useLiveLayer(on: Record<LiveLayer, boolean>): { pins: LivePin[]; riding: boolean } {
  const vendors = useVendors();
  const events = useCatalogueEvents();
  const statusOf = useOpenNow();
  const orders = useOrders((s) => s.orders);
  const buyer = useSession((s) => s.as);

  const riding = orders.find((o) => o.fulfillment === 'delivery' && o.status === 'on_the_way' && !o.arrivedAt);
  const live = ordersLive && !!riding?.dbId;
  const position = useRunnerPosition(riding?.dbId, buyer, on.runner && live);
  const now = useNow(on.runner && riding ? (live ? 15_000 : 1_000) : on.events ? 60_000 : 3_600_000);

  const pins: LivePin[] = [];
  if (on.stores) pins.push(...storePins(vendors.filter((v) => !!v.placeId && statusOf(v).open)));
  if (on.events) {
    const today = zonedDate(now);
    pins.push(...eventPins(events.filter((e) => eventTiming(e, today).day === 'Today')));
  }
  if (on.drops) pins.push(...dropPins());
  if (on.runner && riding) {
    const vendor = vendors.find((v) => v.id === riding.vendorId);
    if (vendor?.placeId) {
      const toPlace = placeById(spotById(riding.dropSpotId)?.placeId ?? me.hostelPlaceId);
      const deviceNow = fromServer(now);
      if (live) {
        if (position && deviceNow - position.at <= STALE_MS) pins.push(runnerPin({ x: position.x, y: position.y }, riding.id, toPlace.name));
      } else {
        const way = walkRoute(placeById(vendor.placeId).id, toPlace.id);
        const started = riding.history.on_the_way ?? deviceNow;
        pins.push(runnerPin(pointAlong(way.points, (deviceNow - started) / MOCK_RIDE_MS), riding.id, toPlace.name));
      }
    }
  }
  return { pins, riding: !!riding };
}
