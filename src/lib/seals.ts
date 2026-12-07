/**
 * Prototype: the next numbered seal from the vendor's roll (C3 supplies the tamper-evident stickers).
 * TODO(live): the store scans the sticker it actually puts on the bag; until then live orders use
 * this number too, so the runner's and the student's scans have something to match.
 */
export function sealFor(id: string) {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const n = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1_000_003, 7);
  return `${L[n % 24]}${L[Math.floor(n / 24) % 24]}${L[Math.floor(n / 576) % 24]}-${String(n % 1000).padStart(3, '0')}`;
}

/**
 * Where a live order's seal number comes from:
 *  · `order-code` (default): `sealFor(order number)`, set by the store's "Mark ready".
 *  · `stickers`: the store scans the real numbered sticker it puts on the bag at "Mark ready"
 *    (EXPO_PUBLIC_SEALS=stickers). Switch it on once the printed stickers exist.
 * Either way the runner scans it at the counter and the student at the door.
 */
export type SealSource = 'order-code' | 'stickers';
export const SEAL_SOURCE: SealSource = process.env.EXPO_PUBLIC_SEALS === 'stickers' ? 'stickers' : 'order-code';

/**
 * The seal number in what a camera (or a person) read: the sticker's QR may hold the bare number
 * or a link ending in it (`…/s/ABC-123`, `…?seal=ABC-123`). Upper case, no spaces, and `ABC123`
 * reads as `ABC-123`. Empty when there's nothing usable. The database compares the same way.
 */
export function sealFromScan(raw: string): string {
  let text = (raw ?? '').trim();
  const query = /[?&]seal=([^&#\s]+)/i.exec(text);
  if (query) {
    try {
      text = decodeURIComponent(query[1]);
    } catch {
      text = query[1];
    }
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = text.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() ?? '';
  const seal = text.toUpperCase().replace(/\s+/g, '').replace(/[^A-Z0-9-]/g, '').slice(0, 40);
  return /^[A-Z]{3}\d{3}$/.test(seal) ? `${seal.slice(0, 3)}-${seal.slice(3)}` : seal;
}

/** Two seal numbers are the same seal (however they were typed or scanned). */
export const sameSeal = (a?: string | null, b?: string | null) => !!a && !!b && sealFromScan(a) !== '' && sealFromScan(a) === sealFromScan(b);
