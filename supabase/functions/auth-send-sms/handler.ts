/**
 * auth-send-sms: Supabase Auth's "Send SMS" hook, delivering sign-in codes through Termii (a
 * Nigerian SMS provider). Supabase makes the 6-digit code; this only delivers it.
 *
 * Supabase signs each call (Standard Webhooks); we check the signature with SEND_SMS_HOOK_SECRET
 * before sending anything. Payload: `{ user: { phone, … }, sms: { otp } }`. An empty 200 means sent.
 *
 * Termii settings (all secrets, never in the app):
 *   TERMII_API_KEY     the account's API key
 *   TERMII_SENDER_ID   an approved sender ID, e.g. "CampusHub" (Termii approves these per network)
 *   TERMII_CHANNEL     "dnd" (default: reaches lines with Do-Not-Disturb on, needed for codes),
 *                      "generic" or "whatsapp"
 *   TERMII_BASE_URL    default https://api.ng.termii.com (use the base URL on your Termii dashboard)
 *
 * The code never goes anywhere else: not to logs, not into a notification.
 */

import { verifyWebhook } from '../_shared/webhook.ts';

export type SmsDeps = {
  env: (name: string) => string | undefined;
  fetch: typeof fetch;
};

const reply = (status: number, message?: string) =>
  new Response(message ? JSON.stringify({ error: { http_code: status, message } }) : '{}', { status, headers: { 'content-type': 'application/json' } });

/** The text of the SMS. Short enough for one message, and says what the code is for. */
export const smsText = (otp: string) => `${otp} is your Campus Hub code. It expires in 10 minutes. Never share it: Campus Hub will never ask you for it.`;

/** Termii wants international digits without the plus: 2348031234567. */
export const termiiNumber = (phone: string) => phone.replace(/\D/g, '');

export async function handleSendSms(req: Request, deps: SmsDeps): Promise<Response> {
  if (req.method !== 'POST') return reply(405, 'POST only');
  const secret = deps.env('SEND_SMS_HOOK_SECRET');
  const apiKey = deps.env('TERMII_API_KEY');
  const sender = deps.env('TERMII_SENDER_ID');
  if (!secret || !apiKey || !sender) return reply(500, 'SMS hook is not configured');

  const body = await req.text();
  const verdict = await verifyWebhook(secret, req.headers, body);
  if (!verdict.ok) return reply(401, `invalid signature (${verdict.reason})`);

  let phone: string | undefined;
  let otp: string | undefined;
  try {
    const payload = JSON.parse(body) as { user?: { phone?: string }; sms?: { otp?: string } };
    phone = payload.user?.phone;
    otp = payload.sms?.otp;
  } catch {
    return reply(400, 'payload is not JSON');
  }
  if (!phone || !otp || !/^\d{6}$/.test(otp)) return reply(400, 'payload needs user.phone and a 6-digit sms.otp');

  const base = (deps.env('TERMII_BASE_URL') ?? 'https://api.ng.termii.com').replace(/\/$/, '');
  let res: Response;
  try {
    res = await deps.fetch(`${base}/api/sms/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        to: termiiNumber(phone),
        from: sender,
        sms: smsText(otp),
        type: 'plain',
        channel: deps.env('TERMII_CHANNEL') ?? 'dnd',
      }),
    });
  } catch {
    return reply(502, 'could not reach the SMS provider');
  }
  // Termii's own error text can echo the request; keep only the status.
  if (!res.ok) return reply(502, `SMS provider answered ${res.status}`);
  return reply(200);
}
