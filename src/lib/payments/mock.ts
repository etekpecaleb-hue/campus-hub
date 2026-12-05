import type { PaymentProvider } from './types';

/**
 * Today's simulated payment: "Confirming payment…" for `simulateMs`, then success. Nothing leaves
 * the phone and nothing is charged. The default until EXPO_PUBLIC_PAYMENTS=paystack.
 */
export const mockProvider: PaymentProvider = {
  name: 'mock',
  pay: ({ simulateMs }) =>
    new Promise((resolve) => {
      setTimeout(() => resolve({ ok: true, reference: `MOCK-${Math.random().toString(36).slice(2, 10).toUpperCase()}` }), simulateMs);
    }),
};
