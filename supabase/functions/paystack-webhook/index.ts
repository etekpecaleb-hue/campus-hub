// Paystack's webhook URL: https://<project>.supabase.co/functions/v1/paystack-webhook
// Deploy with --no-verify-jwt (Paystack sends no Supabase token; the signature is the check).
// Verifies the signature on the raw body, stores the event, answers 200, then processes it.

import { PAYSTACK_WEBHOOK_IPS } from '../_shared/config.ts';
import { receiveWebhook } from '../_shared/events.ts';
import { consoleLog } from '../_shared/log.ts';
import { context } from '../_shared/serve.ts';

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined;

Deno.serve((req) => {
  let ctx;
  try {
    ctx = context('paystack-webhook');
  } catch (e) {
    consoleLog('paystack-webhook')('error', 'payments are not configured', { message: e instanceof Error ? e.message : String(e) });
    return new Response('not configured', { status: 503 });
  }
  const { cfg, db, paystack, log } = ctx;
  return receiveWebhook(
    req,
    { db, paystack, log },
    { ...cfg, secretKey: cfg.paystackSecretKey, webhookIps: PAYSTACK_WEBHOOK_IPS },
    (work) => (typeof EdgeRuntime !== 'undefined' ? EdgeRuntime.waitUntil(work) : void work),
  );
});
