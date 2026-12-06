/**
 * Signed ticket passes, as the app reads them: the QR on a ticket and the check a door phone makes
 * with no signal. The ticket-pass edge function signs them (supabase/functions/_shared/ticket-pass.ts
 * has the format); this file only reads and verifies, with the event's public key from the door list.
 *
 *   "CH1." + base64url(body ‖ Ed25519 signature)
 *   body: version 1 · ticket id (16 bytes) · serial (uint16 BE) · admits · holder (len + UTF-8) · tier (len + UTF-8)
 *   signed: "campus-hub-ticket-v1" ‖ event id (16 bytes) ‖ body
 *
 * Pure and dependency-light (noble's Ed25519, no Web Crypto, no TextDecoder), so it runs the same on
 * phones, the web and in `npm test`. Relative imports only.
 */
import { ed25519 } from '@noble/curves/ed25519.js';

export const PASS_PREFIX = 'CH1.';
const DOMAIN = 'campus-hub-ticket-v1';
const VERSION = 1;
const SIGNATURE_BYTES = 64;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a pass says about its ticket. */
export type PassClaims = { ticketId: string; serial: number; qty: number; holder: string; tier: string };

/** Does this text look like one of our passes (before checking its signature)? */
export const looksLikePass = (text: string) => text.trim().startsWith(PASS_PREFIX);

function uuidBytes(id: string): Uint8Array | null {
  if (!UUID.test(id)) return null;
  const hex = id.replace(/-/g, '');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function uuidOf(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_INDEX = new Map(Array.from(B64, (c, i) => [c, i] as const));

/** base64url (no padding) → bytes; null for anything that isn't. */
export function fromBase64url(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let o = 0;
  for (const c of text) {
    const v = B64_INDEX.get(c);
    if (v === undefined) return null;
    value = (value << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

/** Strict UTF-8 → text; null when the bytes aren't valid UTF-8. */
function utf8Text(bytes: Uint8Array): string | null {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    let cp: number;
    let extra: number;
    if (b < 0x80) [cp, extra] = [b, 0];
    else if (b >= 0xc2 && b < 0xe0) [cp, extra] = [b & 0x1f, 1];
    else if (b >= 0xe0 && b < 0xf0) [cp, extra] = [b & 0x0f, 2];
    else if (b >= 0xf0 && b < 0xf5) [cp, extra] = [b & 0x07, 3];
    else return null;
    for (let k = 1; k <= extra; k++) {
      const c = bytes[i + k];
      if (c === undefined || (c & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (c & 0x3f);
    }
    if ((extra === 2 && cp < 0x800) || (extra === 3 && (cp < 0x10000 || cp > 0x10ffff)) || (cp >= 0xd800 && cp <= 0xdfff)) return null;
    out += String.fromCodePoint(cp);
    i += extra + 1;
  }
  return out;
}

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

export type ReadPass = { claims: PassClaims; body: Uint8Array; signature: Uint8Array };

/** Splits a pass into what it claims and its signature, without checking the signature. Null if malformed. */
export function readPass(text: string): ReadPass | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith(PASS_PREFIX)) return null;
  const all = fromBase64url(trimmed.slice(PASS_PREFIX.length));
  if (!all || all.length < 1 + 16 + 2 + 1 + 1 + 1 + SIGNATURE_BYTES) return null;
  const body = all.subarray(0, all.length - SIGNATURE_BYTES);
  const signature = all.subarray(all.length - SIGNATURE_BYTES);
  let i = 0;
  if (body[i++] !== VERSION) return null;
  const ticketId = uuidOf(body.subarray(i, i + 16));
  i += 16;
  const serial = (body[i] << 8) | body[i + 1];
  i += 2;
  const qty = body[i++];
  const holderLen = body[i++];
  if (holderLen > 24 || i + holderLen >= body.length) return null;
  const holder = utf8Text(body.subarray(i, i + holderLen));
  i += holderLen;
  const tierLen = body[i++];
  if (tierLen > 24 || i + tierLen !== body.length) return null;
  const tier = utf8Text(body.subarray(i, i + tierLen));
  if (holder === null || tier === null || serial < 1 || qty < 1) return null;
  return { claims: { ticketId, serial, qty, holder, tier }, body, signature };
}

/**
 * The pass's claims if it was signed for this event with this key; null otherwise (forged, changed,
 * for another event, or not a pass at all). `publicKey` is the event's key as the door list gives it
 * (base64url, 32 bytes). Strict RFC 8032 verification.
 */
export function verifyPass(text: string, eventId: string, publicKey: string): PassClaims | null {
  const pass = readPass(text);
  const event = uuidBytes(eventId);
  const key = fromBase64url(publicKey);
  if (!pass || !event || !key || key.length !== 32) return null;
  const domain = ascii(DOMAIN);
  const message = new Uint8Array(domain.length + 16 + pass.body.length);
  message.set(domain, 0);
  message.set(event, domain.length);
  message.set(pass.body, domain.length + 16);
  try {
    return ed25519.verify(pass.signature, message, key, { zip215: false }) ? pass.claims : null;
  } catch {
    return null;
  }
}
