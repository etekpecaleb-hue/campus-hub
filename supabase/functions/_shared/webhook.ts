/**
 * Standard Webhooks signatures (https://www.standardwebhooks.com), which Supabase Auth uses to sign
 * its HTTP hooks (the Send SMS hook). Web Crypto only, so it runs in Deno and in the Node tests.
 *
 * The secret looks like `v1,whsec_<base64>` (as the Supabase dashboard shows it) or `whsec_<base64>`.
 * Signed content is `${webhook-id}.${webhook-timestamp}.${body}`; `webhook-signature` holds one or
 * more space-separated `v1,<base64 HMAC-SHA256>` values (several during a key rotation).
 */

const TOLERANCE_S = 5 * 60;

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Compare without leaking where the first difference is. */
function sameString(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function secretBytes(secret: string) {
  return base64ToBytes(secret.trim().replace(/^v1,/, '').replace(/^whsec_/, ''));
}

export async function sign(secret: string, id: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', secretBytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  return `v1,${bytesToBase64(new Uint8Array(mac))}`;
}

export type Verdict = { ok: true } | { ok: false; reason: 'missing_headers' | 'stale' | 'bad_signature' | 'bad_secret' };

/** Check a signed request's headers against the raw body. `nowS` is for tests. */
export async function verifyWebhook(secret: string, headers: Headers, body: string, nowS = Math.floor(Date.now() / 1000)): Promise<Verdict> {
  const id = headers.get('webhook-id');
  const timestamp = headers.get('webhook-timestamp');
  const signatures = headers.get('webhook-signature');
  if (!id || !timestamp || !signatures) return { ok: false, reason: 'missing_headers' };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowS - ts) > TOLERANCE_S) return { ok: false, reason: 'stale' };
  let expected: string;
  try {
    expected = await sign(secret, id, timestamp, body);
  } catch {
    return { ok: false, reason: 'bad_secret' };
  }
  const match = signatures.split(' ').some((s) => sameString(s.trim(), expected));
  return match ? { ok: true } : { ok: false, reason: 'bad_signature' };
}

/** A shared secret in a header (the records sync), compared in constant time. */
export function sameSecret(given: string | null | undefined, expected: string | undefined) {
  if (!given || !expected) return false;
  return sameString(given, expected);
}
