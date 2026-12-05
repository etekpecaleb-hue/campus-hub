// Settings for the payment functions, read from the edge functions' secrets
// (`supabase secrets set …`). SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are
// provided by Supabase; the rest are ours. See supabase/README.md → Payments.

import { PAYSTACK_BASE_URL } from './paystack.ts';

/** Paystack sends webhooks only from these addresses (test and live). */
export const PAYSTACK_WEBHOOK_IPS = ['52.31.139.75', '52.49.173.169', '52.214.14.220'];

export type Config = {
  supabaseUrl: string;
  anonKey: string;
  serviceKey: string;
  paystackSecretKey: string;
  paystackBaseUrl: string;
  mode: 'test' | 'live';
  webhookSecrets: string[];
  requireSigningSecret: boolean;
  enforceWebhookIps: boolean;
  callbackUrl?: string;
  emailDomain?: string;
  workerSecret?: string;
  allowedOrigins: string[];
};

export class ConfigError extends Error {}

const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const flag = (v: string | undefined) => /^(1|true|yes|on)$/i.test((v ?? '').trim());

export function loadConfig(get: (name: string) => string | undefined): Config {
  const missing = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'PAYSTACK_SECRET_KEY'].filter((k) => !get(k));
  if (missing.length) throw new ConfigError(`Missing secrets: ${missing.join(', ')}`);
  const secretKey = get('PAYSTACK_SECRET_KEY')!.trim();
  const mode = secretKey.startsWith('sk_live_') ? 'live' : secretKey.startsWith('sk_test_') ? 'test' : null;
  if (!mode) throw new ConfigError('PAYSTACK_SECRET_KEY must be a Paystack secret key (sk_test_… or sk_live_…)');
  // Real money needs a second, deliberate switch, so a live key pasted by mistake does nothing.
  if (mode === 'live' && !flag(get('PAYSTACK_LIVE'))) throw new ConfigError('A live Paystack key is set but PAYSTACK_LIVE is not "true"');
  const secrets = list(get('PAYSTACK_WEBHOOK_SECRET'));
  if (secrets.some((s) => !s.startsWith('whsec_'))) throw new ConfigError('PAYSTACK_WEBHOOK_SECRET must be whsec_… signing secrets, comma-separated');
  return {
    supabaseUrl: get('SUPABASE_URL')!.replace(/\/+$/, ''),
    anonKey: get('SUPABASE_ANON_KEY')!,
    serviceKey: get('SUPABASE_SERVICE_ROLE_KEY')!,
    paystackSecretKey: secretKey,
    paystackBaseUrl: (get('PAYSTACK_BASE_URL') || PAYSTACK_BASE_URL).replace(/\/+$/, ''),
    mode,
    webhookSecrets: secrets,
    requireSigningSecret: flag(get('PAYSTACK_REQUIRE_SIGNING_SECRET')),
    enforceWebhookIps: flag(get('PAYSTACK_ENFORCE_WEBHOOK_IPS')),
    callbackUrl: get('PAYSTACK_CALLBACK_URL') || undefined,
    emailDomain: get('PAYSTACK_EMAIL_DOMAIN') || undefined,
    workerSecret: get('PAYMENTS_WORKER_SECRET') || undefined,
    allowedOrigins: list(get('PAYMENTS_ALLOWED_ORIGINS')),
  };
}
