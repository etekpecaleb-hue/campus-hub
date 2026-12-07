// Deno entry point for call-token (Supabase Edge Functions). The logic lives in handler.ts.
//
// Deploy:  npx supabase functions deploy call-token
//          (keeps JWT verification on: only signed-in users reach it)
// Secrets: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET (and optionally CALLS_TOKEN_TTL_SECONDS,
//          CALLS_ALLOWED_ORIGINS); see supabase/functions/.env.example and supabase/README.md → Calls.
//          SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { getUser, rpcClient } from '../_shared/db.ts';
import { consoleLog } from '../_shared/log.ts';

import { handleCallToken } from './handler.ts';

const env = (name: string) => Deno.env.get(name);
const url = env('SUPABASE_URL') ?? '';
const anonKey = env('SUPABASE_ANON_KEY') ?? '';
const rpc = rpcClient({ url, apiKey: env('SUPABASE_SERVICE_ROLE_KEY') ?? env('SUPABASE_SECRET_KEY') ?? '' });
const log = consoleLog('call-token');

Deno.serve((req) => handleCallToken(req, { env, fetch, rpc, getUser: (token) => getUser({ url, anonKey, token }), log }));
