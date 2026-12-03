import type { Fulfillment, Vendor } from '@/data/vendors';

/** Flat buyer service fee, scaled to basket size (see the revenue model). */
export function serviceFeeFor(subtotal: number) {
  if (subtotal <= 0) return 0;
  if (subtotal < 2000) return 50;
  if (subtotal < 5000) return 100;
  return 150;
}

/**
 * Campus Runners are paid by Campus Hub, not by vendors: when the student confirms delivery (seal scan
 * or code), the escrow releases the vendor's share and the runner's share of the delivery fee together.
 * C3 keeps the rest of the fee for payment processing, insurance and support. Higher badges keep more
 * (see BADGES in data/runners).
 */
export const RUNNER_SHARE = 0.85;
/** Paid to the runner if the student can't be reached after a 10-minute wait at the drop spot. */
export const RUNNER_NO_SHOW_FEE = 150;
/** Average delivery fee across campus vendors today (₦300–₦500). */
export const AVG_DELIVERY_FEE = 450;
export const runnerPay = (deliveryFee: number, share = RUNNER_SHARE) => Math.round(deliveryFee * share);

export type BuyerFee = { subtotal: number; fee: number; total: number };

/**
 * The buyer's service fee for anything paid through Campus Hub (tickets, student listings).
 * There are no student subscription plans: Campus Hub runs under an agreement with the university,
 * so every student pays the same small per-order fee.
 */
export function buyerFee(subtotal: number): BuyerFee {
  const fee = serviceFeeFor(subtotal);
  return { subtotal, fee, total: subtotal + fee };
}

export type Quote = {
  subtotal: number;
  deliveryBase: number;
  delivery: number;
  promoFreeDelivery: boolean;
  service: number;
  total: number;
  /** What the vendor's free-delivery promo saved. */
  savings: number;
};

export function quote(vendor: Vendor, subtotal: number, fulfillment: Fulfillment): Quote {
  const deliveryBase = fulfillment === 'delivery' ? vendor.deliveryFee : 0;
  const promoFreeDelivery =
    fulfillment === 'delivery' && !!vendor.freeDeliveryOver && subtotal >= vendor.freeDeliveryOver;
  const delivery = promoFreeDelivery ? 0 : deliveryBase;
  const service = serviceFeeFor(subtotal);
  const total = subtotal + delivery + service;
  return { subtotal, deliveryBase, delivery, promoFreeDelivery, service, total, savings: deliveryBase - delivery };
}
