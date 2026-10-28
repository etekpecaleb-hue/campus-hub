import type { Fulfillment, Vendor } from '@/data/vendors';
import type { Plan } from '@/store/settings';

/** Flat buyer service fee, scaled to basket size (see the revenue model). */
export function serviceFeeFor(subtotal: number) {
  if (subtotal <= 0) return 0;
  if (subtotal < 2000) return 50;
  if (subtotal < 5000) return 100;
  return 150;
}

/** Plus waives the service fee from this basket size; Max always waives it. */
export const PLUS_SERVICE_WAIVER_FROM = 3000;
export const PLUS_DELIVERY_DISCOUNT = 100;

/**
 * Campus Runners are paid by Campus Hub, not by vendors: when the student gives the runner their
 * code, the escrow releases the vendor's share and the runner's share of the delivery fee together.
 * C3 keeps the rest of the fee for payment processing, insurance and support.
 */
export const RUNNER_SHARE = 0.85;
/** Paid to the runner if the student can't be reached after a 10-minute wait at the drop spot. */
export const RUNNER_NO_SHOW_FEE = 150;
/** Average delivery fee across campus vendors today (₦300–₦500). */
export const AVG_DELIVERY_FEE = 450;
export const runnerPay = (deliveryFee: number) => Math.round(deliveryFee * RUNNER_SHARE);

export type BuyerFee = { subtotal: number; fee: number; feeWaived: boolean; total: number };

/** The buyer's service fee for anything paid through Campus Hub (tickets, student listings), with plan waivers. */
export function buyerFee(subtotal: number, plan: Plan): BuyerFee {
  const fee = serviceFeeFor(subtotal);
  const feeWaived = fee > 0 && (plan === 'max' || (plan === 'plus' && subtotal >= PLUS_SERVICE_WAIVER_FROM));
  return { subtotal, fee, feeWaived, total: subtotal + (feeWaived ? 0 : fee) };
}

export type Quote = {
  subtotal: number;
  deliveryBase: number;
  delivery: number;
  promoFreeDelivery: boolean;
  service: number;
  serviceWaived: boolean;
  total: number;
  savings: number;
};

export function quote(vendor: Vendor, subtotal: number, fulfillment: Fulfillment, plan: Plan): Quote {
  const deliveryBase = fulfillment === 'delivery' ? vendor.deliveryFee : 0;
  const promoFreeDelivery =
    fulfillment === 'delivery' && !!vendor.freeDeliveryOver && subtotal >= vendor.freeDeliveryOver;

  let delivery = promoFreeDelivery ? 0 : deliveryBase;
  if (!promoFreeDelivery && delivery > 0) {
    if (plan === 'plus') delivery = Math.max(0, delivery - PLUS_DELIVERY_DISCOUNT);
    if (plan === 'max') delivery = 0;
  }

  const service = serviceFeeFor(subtotal);
  const serviceWaived = plan === 'max' || (plan === 'plus' && subtotal >= PLUS_SERVICE_WAIVER_FROM);
  const total = subtotal + delivery + (serviceWaived ? 0 : service);
  const savings = deliveryBase - delivery + (serviceWaived ? service : 0);

  return { subtotal, deliveryBase, delivery, promoFreeDelivery, service, serviceWaived, total, savings };
}
