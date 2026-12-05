/**
 * Payment settings, from EXPO_PUBLIC_* variables baked in at build time (see .env.example).
 * Everything here is public: the Paystack secret key lives only in the edge functions.
 */

/** `mock` (today's simulated flow, the default) or `paystack` (real charges through the edge functions). */
export const PAYMENTS_MODE: 'mock' | 'paystack' = process.env.EXPO_PUBLIC_PAYMENTS === 'paystack' ? 'paystack' : 'mock';
export const isLivePayments = PAYMENTS_MODE === 'paystack';

/** The Supabase project the edge functions run in, and its public (anon / publishable) key. */
export const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

/**
 * Where Paystack sends the in-app browser when a payment ends on iOS and Android. It must match
 * PAYSTACK_CALLBACK_URL in the edge functions' secrets. Defaults to the app's own link.
 */
export const PAYSTACK_CALLBACK_URL = process.env.EXPO_PUBLIC_PAYSTACK_CALLBACK_URL ?? 'campushub://pay/return';
