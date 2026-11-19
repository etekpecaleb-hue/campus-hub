import { spotById } from '@/data/campus';
import { campusOrders, type CampusOrder } from '@/data/ops';
import { vendorById } from '@/data/vendors';
import { useOps } from '@/store/ops';
import { useOrders, type OrderStatus } from '@/store/orders';
import { useProfile } from '@/store/profile';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  placed: 'New',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready: 'Ready',
  on_the_way: 'On the way',
  delivered: 'Delivered',
  collected: 'Collected',
  refunded: 'Refunded',
};

export const isLive = (status: OrderStatus) => status !== 'delivered' && status !== 'collected' && status !== 'refunded';

/** Minutes since a device timestamp, against network time. */
export const minutesSince = (at: number, now: number) => Math.max(0, Math.round((now - at) / 60_000));

/** Still moving and past what the student was promised. */
export const isLate = (o: CampusOrder, now: number) => isLive(o.status) && minutesSince(o.placedAt, now) > o.promisedMins;

/**
 * Every order on campus for the ops console: other students' (seeded) plus this browser's real ones,
 * which the console can act on for real — a refund or a new runner shows up in the student app.
 */
export function useCampusOrders(): CampusOrder[] {
  const mine = useOrders((s) => s.orders);
  const reassigned = useOps((s) => s.reassigned);
  const refunded = useOps((s) => s.refunded);
  const firstName = useProfile((s) => s.firstName);
  const lastName = useProfile((s) => s.lastName);
  const real: CampusOrder[] = mine.map((o) => {
    const vendor = vendorById(o.vendorId);
    const spot = spotById(o.dropSpotId);
    const delivery = o.fulfillment === 'delivery';
    return {
      id: o.id,
      vendorId: o.vendorId,
      student: `${firstName} ${lastName.slice(0, 1)}.`,
      spot: delivery ? `${spot?.label ?? 'Campus'} · ${spot?.detail ?? ''}` : `Pickup at ${vendor?.name ?? 'the store'}`,
      runnerId: o.runnerId,
      status: o.status,
      total: o.quote.total,
      delivery,
      placedAt: o.createdAt,
      promisedMins: (vendor?.prepMins[1] ?? 20) + (delivery ? (vendor?.deliveryMins ?? 15) : 0),
      items: o.lines.map((l) => `${l.name} ×${l.qty}`).join(', '),
      seal: o.seal,
      mine: true,
    };
  });
  const campus = campusOrders.map((o) => ({ ...o, runnerId: reassigned[o.id] ?? o.runnerId, status: refunded[o.id] ? ('refunded' as const) : o.status }));
  return [...real, ...campus];
}
