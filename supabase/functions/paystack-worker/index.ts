// Run every minute by Supabase Cron (see supabase/README.md → Payments), with the header
// x-worker-secret: <PAYMENTS_WORKER_SECRET>. Body (optional): { jobs: ['events', 'refunds', 'payouts'] }.
// Retries unfinished webhook events, sends queued refunds and requested payouts.

import { serveForWorker } from '../_shared/serve.ts';
import { JOBS, runWorker, type Job } from '../_shared/worker.ts';

serveForWorker('paystack-worker', ({ db, paystack, log }, body) => {
  const jobs = Array.isArray(body.jobs) ? JOBS.filter((j) => (body.jobs as unknown[]).includes(j)) : JOBS;
  return runWorker({ db, paystack, log }, jobs as Job[]);
});
