// Deno entry point for the Send SMS hook (Supabase Edge Functions). The logic lives in handler.ts.
//
// Deploy:  npx supabase functions deploy auth-send-sms --no-verify-jwt
// Secrets: npx supabase secrets set SEND_SMS_HOOK_SECRET='v1,whsec_…' TERMII_API_KEY=… TERMII_SENDER_ID=CampusHub
// Then: Dashboard → Authentication → Hooks → Send SMS → HTTPS → this function's URL. See supabase/README.md.

import { handleSendSms } from './handler.ts';

Deno.serve((req) => handleSendSms(req, { env: (name) => Deno.env.get(name), fetch }));
