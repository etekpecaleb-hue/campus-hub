// Deno entry point for ticket-pass (Supabase Edge Functions). The logic lives in handler.ts.
//
// Deploy:  npx supabase functions deploy ticket-pass
//          (keeps JWT verification on: only signed-in users reach it)
// Secrets: TICKET_PASS_SECRET (at least 32 random characters, set once); optional
//          TICKETS_ALLOWED_ORIGINS. See supabase/README.md → Events and tickets. SUPABASE_URL,
//          SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { getUser, rpcClient } from '../_shared/db.ts';
import { consoleLog } from '../_shared/log.ts';

import { handleTicketPass } from './handler.ts';

const env = (name: string) => Deno.env.get(name);
const url = env('SUPABASE_URL') ?? '';
const anonKey = env('SUPABASE_ANON_KEY') ?? '';
const rpc = rpcClient({ url, apiKey: env('SUPABASE_SERVICE_ROLE_KEY') ?? env('SUPABASE_SECRET_KEY') ?? '' });
const log = consoleLog('ticket-pass');

Deno.serve((req) =>
  handleTicketPass(req, {
    env,
    rpc,
    rpcAs: (token) => rpcClient({ url, apiKey: anonKey, token }),
    getUser: (token) => getUser({ url, anonKey, token }),
    log,
  }),
);
