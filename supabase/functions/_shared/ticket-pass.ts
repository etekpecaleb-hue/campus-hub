/**
 * Signed ticket passes: the QR code a door phone can check with no signal.
 *
 * Every event has its own Ed25519 key pair, derived from the TICKET_PASS_SECRET function secret and
 * the event's id (HKDF-SHA256). Nothing private is stored anywhere: the database keeps only the
 * public half (events.pass_key), which door phones download with the door list.
 *
 * A pass is "CH1." followed by base64url(body ‖ signature):
 *   body       version 1 · ticket id (16 bytes) · pass serial (uint16, big-endian) · admits (1 byte)
 *              · holder ("Ada O.": a length byte, then UTF-8, at most 24 bytes) · tier (the same)
 *   signature  Ed25519 over "campus-hub-ticket-v1" ‖ event id (16 bytes) ‖ body
 * The event id is signed but not carried, so a pass shown at another event's door fails there. The
 * serial goes up with every transfer, so a pass from before one is recognised as old.
 *
 * The app reads passes with src/lib/tickets/pass.ts, and its tests check the two agree. Web Crypto
 * only (Deno and Node both have Ed25519 and HKDF) and no imports, so those tests can load this file.
 */

export const PASS_PREFIX = 'CH1.';
export const PASS_DOMAIN = 'campus-hub-ticket-v1';
export const PASS_VERSION = 1;
const KEY_SALT = 'campus-hub-ticket-pass';
const NAME_BYTES = 24;
/** PKCS #8 wrapping for a raw 32-byte Ed25519 private key (RFC 8410). */
const PKCS8_ED25519 = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a pass says about its ticket. */
export type PassClaims = { ticketId: string; serial: number; qty: number; holder: string; tier: string };
export type EventKey = { privateKey: CryptoKey; publicKey: string };

const utf8 = new TextEncoder();

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export function uuidBytes(id: string): Uint8Array<ArrayBuffer> {
  if (!isUuid(id)) throw new Error('bad_uuid');
  const hex = id.replace(/-/g, '');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** UTF-8 of `text`, cut to at most `max` bytes without splitting a character. */
export function shortUtf8(text: string, max = NAME_BYTES): Uint8Array<ArrayBuffer> {
  const whole = utf8.encode(text);
  if (whole.length <= max) return whole;
  let kept = '';
  for (const ch of text) {
    if (utf8.encode(kept + ch).length > max) break;
    kept += ch;
  }
  return utf8.encode(kept);
}

export function passBody(c: PassClaims): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(c.serial) || c.serial < 1 || c.serial > 0xffff) throw new Error('bad_serial');
  if (!Number.isInteger(c.qty) || c.qty < 1 || c.qty > 0xff) throw new Error('bad_qty');
  const holder = shortUtf8(c.holder ?? '');
  const tier = shortUtf8(c.tier ?? '');
  const out = new Uint8Array(1 + 16 + 2 + 1 + 1 + holder.length + 1 + tier.length);
  let i = 0;
  out[i++] = PASS_VERSION;
  out.set(uuidBytes(c.ticketId), i);
  i += 16;
  out[i++] = c.serial >> 8;
  out[i++] = c.serial & 0xff;
  out[i++] = c.qty;
  out[i++] = holder.length;
  out.set(holder, i);
  i += holder.length;
  out[i++] = tier.length;
  out.set(tier, i);
  return out;
}

/** The bytes a pass's signature covers. */
export function passMessage(eventId: string, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const domain = utf8.encode(PASS_DOMAIN);
  const out = new Uint8Array(domain.length + 16 + body.length);
  out.set(domain, 0);
  out.set(uuidBytes(eventId), domain.length);
  out.set(body, domain.length + 16);
  return out;
}

/** The event's key pair. The same secret and event always give the same keys. */
export async function eventKey(secret: string, eventId: string): Promise<EventKey> {
  if (!isUuid(eventId)) throw new Error('bad_uuid');
  const ikm = await crypto.subtle.importKey('raw', utf8.encode(secret), 'HKDF', false, ['deriveBits']);
  const seed = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: utf8.encode(KEY_SALT), info: utf8.encode(`event:${eventId.toLowerCase()}`) }, ikm, 256),
  );
  const der = new Uint8Array(PKCS8_ED25519.length + seed.length);
  der.set(PKCS8_ED25519, 0);
  der.set(seed, PKCS8_ED25519.length);
  const privateKey = await crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, true, ['sign']);
  const jwk = await crypto.subtle.exportKey('jwk', privateKey);
  if (!jwk.x) throw new Error('no_public_key');
  return { privateKey, publicKey: jwk.x };
}

export async function signPass(key: EventKey, eventId: string, claims: PassClaims): Promise<string> {
  const body = passBody(claims);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key.privateKey, passMessage(eventId, body)));
  const all = new Uint8Array(body.length + signature.length);
  all.set(body, 0);
  all.set(signature, body.length);
  return PASS_PREFIX + base64url(all);
}
