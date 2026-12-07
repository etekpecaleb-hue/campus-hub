// Deno entry point for call-webhook (Supabase Edge Functions). The logic lives in handler.ts.
//
// Deploy:  npx supabase functions deploy call-webhook --no-verify-jwt
//          (LiveKit has no Supabase token; every event's signature is checked instead)
// Point LiveKit at https://<project>.supabase.co/functions/v1/call-webhook: LiveKit Cloud →
// Settings → Webhooks → Create new webhook, signed with the same API key as LIVEKIT_API_KEY
// (self-hosted: `webhook.urls` and `webhook.api_key` in the server config).
// See supabase/README.md → Calls.

import { rpcClient } from '../_shared/db.ts';
import { consoleLog } from '../_shared/log.ts';

import { handleCallWebhook } from './handler.ts';

const env = (name: string) => Deno.env.get(name);
const rpc = rpcClient({ url: env('SUPABASE_URL') ?? '', apiKey: env('SUPABASE_SERVICE_ROLE_KEY') ?? env('SUPABASE_SECRET_KEY') ?? '' });
const log = consoleLog('call-webhook');

Deno.serve((req) => handleCallWebhook(req, { env, rpc, log }));
