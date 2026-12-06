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
