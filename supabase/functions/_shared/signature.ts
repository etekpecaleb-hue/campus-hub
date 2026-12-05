// Paystack webhook signatures. Paystack signs every event in one of two ways:
//
//  · Paystack-Signature: t=<unix seconds>,v1=<key id>:<hex>[,v1=…] — HMAC-SHA512 of `${t}.` + the raw
//    body with the webhook signing secret (whsec_…, Developers → API configuration). Events older or
//    newer than 5 minutes are refused, so an old event can't be replayed. Used once a signing secret
//    exists for the mode (test or live).
//  · x-paystack-signature: <hex> — HMAC-SHA512 of the raw body with the secret key (sk_…). Sent until
//    a signing secret is created.
//
// Both are checked on the raw bytes before any JSON parsing. Web Crypto only, so this file runs the
// same in Deno (edge functions) and Node (tests).

const enc = new TextEncoder();

export const SIGNATURE_TOLERANCE_SECONDS = 300;

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export async function hmacSha512Hex(key: string, data: Uint8Array): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', k, concat(new Uint8Array(0), data)));
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', concat(new Uint8Array(0), data)));
}

/** Compares two strings in time that depends only on their length (which is public: 128 hex digits). */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** x-paystack-signature: hex HMAC-SHA512 of the raw body, keyed with the secret key. */
export async function verifySecretKeySignature(raw: Uint8Array, header: string | null, secretKey: string): Promise<boolean> {
  if (!header || !secretKey) return false;
  const given = header.trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(given)) return false;
  return timingSafeEqual(await hmacSha512Hex(secretKey, raw), given);
}

/**
 * Paystack-Signature: returns the key id of the v1 signature that matched one of `secrets`
 * (two during a secret rotation), or null.
 */
export async function verifySigningSecretHeader(
  raw: Uint8Array,
  header: string | null,
  secrets: string[],
  nowSeconds: number,
  toleranceSeconds = SIGNATURE_TOLERANCE_SECONDS,
): Promise<string | null> {
  if (!header || secrets.length === 0) return null;
  let t: number | null = null;
  const entries: { kid: string; hex: string }[] = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === 't') {
      if (t !== null || !/^[0-9]+$/.test(value)) return null;
      t = Number(value);
    } else if (key === 'v1') {
      const j = value.indexOf(':');
      if (j !== -1) entries.push({ kid: value.slice(0, j), hex: value.slice(j + 1).toLowerCase() });
    }
  }
  if (t === null || entries.length === 0) return null;
  if (Math.abs(nowSeconds - t) > toleranceSeconds) return null;
  const signed = concat(enc.encode(`${t}.`), raw);
  for (const secret of secrets) {
    const expected = await hmacSha512Hex(secret, signed);
    for (const { kid, hex } of entries) {
      if (/^[0-9a-f]{128}$/.test(hex) && timingSafeEqual(expected, hex)) return kid;
    }
  }
  return null;
}

export type SignatureConfig = {
  /** sk_test_… or sk_live_… */
  secretKey: string;
  /** whsec_… signing secrets (two while rotating). Empty until one is created on the dashboard. */
  webhookSecrets: string[];
  /** Refuse events signed only with the secret key (turn on once events carry Paystack-Signature). */
  requireSigningSecret: boolean;
};

export type SignatureCheck = { ok: true; scheme: 'signing-secret' | 'secret-key'; keyId?: string } | { ok: false; reason: string };

/** Checks a webhook request's signature headers against the raw body. */
export async function verifyWebhookSignature(raw: Uint8Array, headers: Headers, cfg: SignatureConfig, nowSeconds: number): Promise<SignatureCheck> {
  const signed = headers.get('paystack-signature');
  if (signed && cfg.webhookSecrets.length > 0) {
    const keyId = await verifySigningSecretHeader(raw, signed, cfg.webhookSecrets, nowSeconds);
    return keyId ? { ok: true, scheme: 'signing-secret', keyId } : { ok: false, reason: 'bad or expired Paystack-Signature' };
  }
  if (cfg.requireSigningSecret) return { ok: false, reason: 'Paystack-Signature required' };
  const legacy = headers.get('x-paystack-signature');
  if (await verifySecretKeySignature(raw, legacy, cfg.secretKey)) return { ok: true, scheme: 'secret-key' };
  return { ok: false, reason: legacy ? 'bad x-paystack-signature' : 'no signature' };
}

// ── Signing, as Paystack does it (tests and the local webhook script) ─────────────────────────
export function signWithSecretKey(raw: Uint8Array, secretKey: string): Promise<string> {
  return hmacSha512Hex(secretKey, raw);
}

export async function signWithSigningSecret(raw: Uint8Array, secret: string, keyId: string, t: number): Promise<string> {
  return `t=${t},v1=${keyId}:${await hmacSha512Hex(secret, concat(enc.encode(`${t}.`), raw))}`;
}
