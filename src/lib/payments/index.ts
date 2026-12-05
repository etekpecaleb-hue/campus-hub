/**
 * Payments. Screens call `payments.pay(...)` and get the same flow either way:
 *  · mock (default): today's simulated "Confirming payment…" — nothing is charged
 *  · paystack (EXPO_PUBLIC_PAYMENTS=paystack): real charges through the edge functions in
 *    supabase/functions; needs a signed-in Supabase session (setPaymentsAuth) and the catalogue
 *    in the database. See supabase/README.md → Payments.
 */
import { isLivePayments } from './config';
import { mockProvider } from './mock';
import { paystackProvider } from './paystack';
import type { PaymentProvider } from './types';

export const payments: PaymentProvider = isLivePayments ? paystackProvider : mockProvider;

export { messageOf, PaymentError, setPaymentsAuth, type PayingAs } from './api';
export { isLivePayments, PAYMENTS_MODE } from './config';
export { notOnlineYet, placeServerOrder, reserveServerTickets } from './server';
export type { PayRequest, PayResult, PayStep, PayTarget, PaymentProvider } from './types';
