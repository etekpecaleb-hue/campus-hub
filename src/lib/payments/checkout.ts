import * as WebBrowser from 'expo-web-browser';

import { PAYSTACK_CALLBACK_URL } from './config';

export type CheckoutOutcome = 'done' | 'cancelled';
export type Started = { reference: string; accessCode: string; authorizationUrl: string; amountKobo: number };

/**
 * iOS and Android: Paystack's hosted checkout in the in-app browser. It closes when Paystack sends
 * the browser back to PAYSTACK_CALLBACK_URL (paid, or "Cancel payment"), or when the student
 * closes it. Either way the payment's status is then checked with the server.
 * (The web build uses checkout.web.ts: Paystack's popup.)
 */
export async function openCheckout(started: Started): Promise<CheckoutOutcome> {
  const res = await WebBrowser.openAuthSessionAsync(started.authorizationUrl, PAYSTACK_CALLBACK_URL);
  return res.type === 'success' ? 'done' : 'cancelled';
}

/** The money arrived while the browser was still open: close it. */
export function closeCheckout() {
  WebBrowser.dismissAuthSession();
}
