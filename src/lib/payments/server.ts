/**
 * Live mode only: creates what's being paid for on the server, so the database prices it
 * (place_order, reserve_tickets) and Paystack charges that amount. The ids sent here must be the
 * database's ids, so live payments need the catalogue (stores, products, events) served from
 * Supabase; the in-app sample data uses readable ids like "iya-basira" that the server won't know.
 */
import type { Fulfillment } from '@/data/vendors';
import type { PaymentMethod, RunnerChoice } from '@/store/orders';

import { PaymentError, rpc } from './api';
import type { PayTarget } from './types';

export async function placeServerOrder(order: {
  vendorId: string;
  lines: { productId: string; qty: number }[];
  fulfillment: Fulfillment;
  dropSpotId?: string;
  schedule: string;
  payment: PaymentMethod;
  runnerChoice?: RunnerChoice;
}): Promise<PayTarget> {
  const id = await rpc<string>('place_order', {
    p_vendor: order.vendorId,
    p_lines: order.lines.map((l) => ({ product_id: l.productId, qty: l.qty })),
    p_fulfillment: order.fulfillment,
    p_drop_spot: order.fulfillment === 'delivery' ? (order.dropSpotId ?? null) : null,
    p_schedule: order.schedule,
    p_payment: order.payment,
    p_runner_choice: order.runnerChoice ?? 'auto',
  });
  return { purpose: 'order', id };
}

export async function reserveServerTickets(tierId: string, qty: number): Promise<PayTarget> {
  const id = await rpc<string>('reserve_tickets', { p_tier: tierId, p_qty: qty });
  return { purpose: 'ticket', id };
}

/** Dues and the student market aren't charged through Paystack yet: say so instead of pretending. */
export function notOnlineYet(what: string): () => Promise<PayTarget> {
  return () => Promise.reject(new PaymentError('not_available', `Paying ${what} online isn’t available yet.`));
}
