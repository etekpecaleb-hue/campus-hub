// Deno entry point for video-upload-url (Supabase Edge Functions). The logic lives in handler.ts.
//
// Deploy:  npx supabase functions deploy video-upload-url
//          (keeps JWT verification on: only signed-in users reach it)
// Secrets: VIDEO_PROVIDER=mux|cloudflare and that provider's keys; see supabase/functions/.env.example
//          and supabase/README.md → Media and storage. SUPABASE_URL, SUPABASE_ANON_KEY and
//          SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { getUser, rpcClient } from '../_shared/db.ts';
import { consoleLog } from '../_shared/log.ts';

import { handleUploadUrl } from './handler.ts';

const env = (name: string) => Deno.env.get(name);
const url = env('SUPABASE_URL') ?? '';
const anonKey = env('SUPABASE_ANON_KEY') ?? '';
const rpc = rpcClient({ url, apiKey: env('SUPABASE_SERVICE_ROLE_KEY') ?? env('SUPABASE_SECRET_KEY') ?? '' });
const log = consoleLog('video-upload-url');

Deno.serve((req) => handleUploadUrl(req, { env, fetch, rpc, getUser: (token) => getUser({ url, anonKey, token }), log }));
