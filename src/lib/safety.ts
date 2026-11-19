/**
 * Scam patterns we warn about in messages from people who aren't in your contacts. Campus Hub never
 * asks for a code or PIN, and every payment stays inside the app, so these are always worth a warning.
 */
export type Risk = 'code' | 'payment' | 'prize';

const CODE = /\b(otp|bvn|password|passcode)\b|\b(your|atm|card|bank|transaction)\s+pin\b|\bpin\s+(number|code)\b|\b(send|share|give|tell|forward)\b[^.!?\n]{0,40}\bcode\b/i;
const PAYMENT = /\b(pay|transfer|send)\b[^.!?\n]{0,60}(\baccount\b|\bopay\b|\bpalmpay\b|\bmoniepoint\b|\bkuda\b|\bbank\b|\b\d{10}\b)|\b(processing|activation|release)\s+fee\b/i;
const PRIZE = /\b(you(?:'|’)?ve won|you won|your number won|winner|giveaway|claim your|prize)\b/i;

export function scamRisk(text?: string): Risk | null {
  if (!text) return null;
  if (CODE.test(text)) return 'code';
  if (PAYMENT.test(text)) return 'payment';
  if (PRIZE.test(text)) return 'prize';
  return null;
}

export const RISK_COPY: Record<Risk, { title: string; body: string }> = {
  code: { title: 'Never share a code or PIN', body: 'Not even with Campus Hub staff: we never ask for one. Whoever asks wants your account.' },
  payment: { title: 'Pay only inside Campus Hub', body: 'A transfer to someone’s account can’t be refunded. Buy safely holds your money until you have the item.' },
  prize: { title: 'This looks like a scam', body: 'Campus Hub doesn’t announce prizes in DMs. Real promos come from the official account with the shield badge.' },
};
