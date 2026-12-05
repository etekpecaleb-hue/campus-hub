// Deno entry point for video-webhook (Supabase Edge Functions). The logic lives in handler.ts.
//
// Deploy:  npx supabase functions deploy video-webhook --no-verify-jwt
//          (the provider has no Supabase token; every event's signature is checked instead)
// Point the provider at https://<project>.supabase.co/functions/v1/video-webhook:
//   Mux: Settings → Webhooks (per environment); its signing secret → MUX_WEBHOOK_SECRET.
//   Cloudflare: PUT /accounts/<id>/stream/webhook { notificationUrl }; the answer's secret →
//   CLOUDFLARE_STREAM_WEBHOOK_SECRET.
// See supabase/README.md → Media and storage.

import { rpcClient } from '../_shared/db.ts';
import { consoleLog } from '../_shared/log.ts';

import { handleVideoWebhook } from './handler.ts';

const env = (name: string) => Deno.env.get(name);
const rpc = rpcClient({ url: env('SUPABASE_URL') ?? '', apiKey: env('SUPABASE_SERVICE_ROLE_KEY') ?? env('SUPABASE_SECRET_KEY') ?? '' });
const log = consoleLog('video-webhook');

Deno.serve((req) => handleVideoWebhook(req, { env, fetch, rpc, log }));
