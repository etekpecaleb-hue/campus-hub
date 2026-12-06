import type { PaymentMethod } from '@/store/orders';

/** What a payment is for, as the server knows it: an order, a ticket booking or a member's dues charge (their database ids). */
export type PayTarget = { purpose: 'order' | 'ticket' | 'dues'; id: string };

/** `authorizing`: the Paystack window is open. `confirming`: waiting for Campus Hub to see the money. */
export type PayStep = 'authorizing' | 'confirming';

export type PayRequest = {
  /** The total the screen shows, in naira (display only: the server prices every charge). */
  amount: number;
  /** Card, transfer or USSD, as picked in PaymentPicker. Paystack opens on it. */
  method: PaymentMethod;
  /** Mock only: how long "Confirming payment…" shows. Keeps today's timings exactly. */
  simulateMs: number;
  /** Live only: creates the order or ticket on the server and says what to charge. */
  target: () => Promise<PayTarget>;
  /** Live only: moves the PaymentOverlay along while Paystack is open. */
  onStep?: (step: PayStep) => void;
};

export type PayResult = { ok: true; reference: string } | { ok: false; cancelled: boolean; message: string };

/** Checkout, tickets, dues and the student market all pay through one of these. */
export type PaymentProvider = {
  readonly name: 'mock' | 'paystack';
  pay(request: PayRequest): Promise<PayResult>;
};
