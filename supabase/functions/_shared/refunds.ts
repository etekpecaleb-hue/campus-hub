// Sends queued refunds to Paystack's Refund API (paystack-worker). The queue is filled by the
// database whenever it refunds a buyer: broken seal, vendor decline, team refund, cancelled event,
// or a charge that couldn't be used (duplicate, wrong amount).

import type { ClaimedRefund, PaymentsDb } from './db.ts';
import type { Log } from './log.ts';
import { PaystackError, type PaystackApi } from './paystack.ts';

export type RefundDeps = { db: PaymentsDb; paystack: PaystackApi; log: Log };

export async function sendRefund(r: ClaimedRefund, deps: RefundDeps): Promise<'sent' | 'retry' | 'failed'> {
  try {
    // Our own refund reference makes this safe to repeat: Paystack refunds a reference once.
    const res = await deps.paystack.refund({ transaction: r.transaction_reference, amountKobo: r.amount_kobo, reference: r.reference });
    await deps.db.refundSent(r.id, res.id, res.status);
    deps.log('info', 'refund sent', { refund: r.reference, transaction: r.transaction_reference, status: res.status });
    return 'sent';
  } catch (e) {
    const permanent = e instanceof PaystackError && e.permanent;
    const message = e instanceof Error ? e.message : String(e);
    await deps.db.refundSendFailed(r.id, message, permanent);
    deps.log(permanent ? 'error' : 'warn', permanent ? 'refund refused; needs the team' : 'refund will be retried', { refund: r.reference, message });
    return permanent ? 'failed' : 'retry';
  }
}

export async function sendRefunds(deps: RefundDeps, limit = 10) {
  const claimed = await deps.db.claimRefunds(limit);
  const results = { sent: 0, retry: 0, failed: 0 };
  for (const r of claimed) results[await sendRefund(r, deps)]++;
  return results;
}
