// Deno entry point for notify-dispatch (Supabase Edge Functions). The logic lives in handler.ts.
//
// Deploy:  npx supabase functions deploy notify-dispatch --no-verify-jwt
// Secrets: npx supabase secrets set NOTIFY_WORKER_SECRET=… [EXPO_ACCESS_TOKEN=…] [TERMII_API_KEY=… TERMII_SENDER_ID=…]
// Then schedule it every minute with Supabase Cron. See supabase/README.md → Notifications.

import { handleNotifyDispatch } from './handler.ts';

Deno.serve((req) => handleNotifyDispatch(req, { env: (name) => Deno.env.get(name), fetch }));
