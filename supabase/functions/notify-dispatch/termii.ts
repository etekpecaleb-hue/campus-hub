/**
 * The SMS fallback through Termii, with the same account and settings as the sign-in codes
 * (auth-send-sms): TERMII_API_KEY, TERMII_SENDER_ID, TERMII_CHANNEL (default "dnd"), TERMII_BASE_URL.
 * Only critical order steps for people with no phone registered for pushes ever get a text, at most
 * five a day each (claim_notifications decides). NOTIFY_SMS_FALLBACK=false turns texts off.
 */

export type SmsResult = { ok: true } | { ok: false; retry: boolean; error: string };
export type SendSms = (phone: string, text: string) => Promise<SmsResult>;

/** Termii wants international digits without the plus: 2348031234567. */
export const termiiNumber = (phone: string) => phone.replace(/\D/g, '');

export function termiiSms({
  fetch: doFetch,
  apiKey,
  sender,
  baseUrl,
  channel,
}: {
  fetch: typeof fetch;
  apiKey: string;
  sender: string;
  baseUrl?: string;
  channel?: string;
}): SendSms {
  const base = (baseUrl || 'https://api.ng.termii.com').replace(/\/$/, '');
  return async (phone, text) => {
    let res: Response;
    try {
      res = await doFetch(`${base}/api/sms/send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ api_key: apiKey, to: termiiNumber(phone), from: sender, sms: text, type: 'plain', channel: channel || 'dnd' }),
      });
    } catch {
      return { ok: false, retry: true, error: 'could not reach Termii' };
    }
    // Termii's own error text can echo the request; keep only the status.
    if (res.ok) return { ok: true };
    return { ok: false, retry: res.status === 429 || res.status >= 500, error: `Termii answered ${res.status}` };
  };
}

/** The fallback's settings, or null when texts are off or Termii isn't set up. */
export function smsFromEnv(env: (name: string) => string | undefined, doFetch: typeof fetch): SendSms | null {
  const apiKey = env('TERMII_API_KEY');
  const sender = env('TERMII_SENDER_ID');
  if (env('NOTIFY_SMS_FALLBACK') === 'false' || !apiKey || !sender) return null;
  return termiiSms({ fetch: doFetch, apiKey, sender, baseUrl: env('TERMII_BASE_URL'), channel: env('TERMII_CHANNEL') });
}
