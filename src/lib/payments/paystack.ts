import { callFunction, messageOf } from './api';
import { closeCheckout, openCheckout, type CheckoutOutcome, type Started } from './checkout';
import type { PaymentProvider } from './types';

type Status = 'pending' | 'success' | 'failed' | 'refunded';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function statusOf(reference: string): Promise<Status> {
  try {
    return (await callFunction<{ status: Status }>('paystack-verify', { reference })).status;
  } catch {
    return 'pending'; // a dropped connection while polling isn't a failed payment
  }
}

/** Asks the server until the payment settles (paystack-verify also checks Paystack directly). */
async function settle(reference: string, tries: number, everyMs: number, stop = { stopped: false }): Promise<Status> {
  for (let i = 0; i < tries && !stop.stopped; i++) {
    const s = await statusOf(reference);
    if (s !== 'pending') return s;
    if (i < tries - 1) await wait(everyMs);
  }
  return 'pending';
}

const never = new Promise<never>(() => {});

/**
 * Real payments through Paystack: create the order or ticket on the server, start the charge
 * (paystack-initialize prices it from the database), open Paystack (popup on the web, the in-app
 * browser on phones), then wait until the server has the money. Success is only ever what the
 * server says, never what the Paystack window says.
 */
export const paystackProvider: PaymentProvider = {
  name: 'paystack',
  async pay({ amount, method, target, onStep }) {
    try {
      const what = await target();
      if (amount <= 0) return { ok: true, reference: 'FREE' }; // free tickets are valid as soon as they're booked
      const started = await callFunction<Started>('paystack-initialize', { purpose: what.purpose, id: what.id, method });
      onStep?.('authorizing');

      // While Paystack is open, also watch for the money: a transfer can land before the window closes.
      const watching = { stopped: false };
      const outcome: CheckoutOutcome = await Promise.race([
        openCheckout(started),
        settle(started.reference, 300, 3000, watching).then((s) => (s === 'success' ? ('done' as const) : never)),
      ]);
      watching.stopped = true;
      closeCheckout();

      onStep?.('confirming');
      const final = await settle(started.reference, outcome === 'done' ? 20 : 2, 2000);
      if (final === 'success') return { ok: true, reference: started.reference };
      if (final === 'failed') return { ok: false, cancelled: false, message: 'The payment didn’t go through. Nothing was charged.' };
      if (outcome === 'cancelled') return { ok: false, cancelled: true, message: 'Payment cancelled. Nothing was charged.' };
      return { ok: false, cancelled: false, message: 'Still confirming your payment. If money left your account, it shows up here within a few minutes.' };
    } catch (e) {
      return { ok: false, cancelled: false, message: messageOf(e) };
    }
  },
};
