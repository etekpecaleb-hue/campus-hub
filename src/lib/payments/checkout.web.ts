import { PaymentError } from './api';
import type { CheckoutOutcome, Started } from './checkout';

export type { CheckoutOutcome, Started } from './checkout';

type Callbacks = { onSuccess?: (transaction: unknown) => void; onCancel?: () => void; onError?: (error: { message?: string }) => void };
type Popup = { resumeTransaction(accessCode: string, callbacks?: Callbacks): unknown };
type PopupClass = new () => Popup;

const INLINE_JS = 'https://js.paystack.co/v2/inline.js';
let loading: Promise<PopupClass> | null = null;

/** Loads Paystack's InlineJS once, on first payment (not on app start). */
function loadInline(): Promise<PopupClass> {
  const existing = (window as unknown as { PaystackPop?: PopupClass }).PaystackPop;
  if (existing) return Promise.resolve(existing);
  loading ??= new Promise<PopupClass>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = INLINE_JS;
    script.async = true;
    script.onload = () => {
      const Pop = (window as unknown as { PaystackPop?: PopupClass }).PaystackPop;
      if (Pop) resolve(Pop);
      else reject(new PaymentError('paystack_unavailable', 'Couldn’t open Paystack. Nothing was charged — try again.'));
    };
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new PaymentError('paystack_unavailable', 'Couldn’t reach Paystack. Check your connection — nothing was charged.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * Web: Paystack's popup over the page, resumed with the access code the server got from
 * Initialize Transaction (no public key or amount in the browser). The server is then asked for the
 * payment's status, so a successful popup is never taken on its word.
 */
export async function openCheckout(started: Started): Promise<CheckoutOutcome> {
  const Pop = await loadInline();
  return new Promise<CheckoutOutcome>((resolve) => {
    new Pop().resumeTransaction(started.accessCode, {
      onSuccess: () => resolve('done'),
      onCancel: () => resolve('cancelled'),
      onError: () => resolve('cancelled'),
    });
  });
}

/** Paystack closes its own popup once paid. */
export function closeCheckout() {}
