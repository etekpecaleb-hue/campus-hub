// paystack-worker: run every minute by Supabase Cron. Retries webhook events that weren't
// finished, sends queued refunds, and sends requested payouts as transfers. Each step is safe to
// run twice at once (rows are claimed with SKIP LOCKED and every Paystack call is idempotent).

import type { PaymentsDb } from './db.ts';
import { processStoredEvent } from './events.ts';
import type { Log } from './log.ts';
import type { PaystackApi } from './paystack.ts';
import { sendPayouts } from './payouts.ts';
import { sendRefunds } from './refunds.ts';

export type WorkerDeps = { db: PaymentsDb; paystack: PaystackApi; log: Log };
export type Job = 'events' | 'refunds' | 'payouts';
export const JOBS: Job[] = ['events', 'refunds', 'payouts'];

export async function runWorker(deps: WorkerDeps, jobs: Job[] = JOBS) {
  const summary: Record<string, unknown> = {};
  for (const job of jobs) {
    try {
      if (job === 'events') {
        const pending = await deps.db.pendingEvents(20);
        let done = 0;
        for (const e of pending) if ((await processStoredEvent(e.id, e.payload, deps)) !== null) done++;
        summary.events = { retried: pending.length, done };
      } else if (job === 'refunds') {
        summary.refunds = await sendRefunds(deps);
      } else if (job === 'payouts') {
        summary.payouts = await sendPayouts(deps);
      }
    } catch (e) {
      // One job failing (say Paystack is down) doesn't stop the others.
      const message = e instanceof Error ? e.message : String(e);
      deps.log('error', `worker job ${job} failed`, { message });
      summary[job] = { error: message };
    }
  }
  return summary;
}
