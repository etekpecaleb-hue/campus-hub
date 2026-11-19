import { SITE_HOST } from '@/lib/share';

/** Links in a message, without the full stop or bracket that often follows them. */
const URL_RE = /https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'’]/gi;

export function findLinks(text?: string): string[] {
  return text ? [...text.matchAll(URL_RE)].map((m) => m[0]) : [];
}

/** Where a link goes: a Campus Hub page we can show as a card, or another website. */
export type LinkTarget =
  | { kind: 'product' | 'store' | 'listing' | 'event' | 'post' | 'profile' | 'invite' | 'community'; id: string }
  | { kind: 'web'; host: string; path: string };

const SECTIONS: Record<string, Exclude<LinkTarget['kind'], 'web'>> = {
  product: 'product',
  store: 'store',
  listing: 'listing',
  event: 'event',
  p: 'post',
  u: 'profile',
  invite: 'invite',
  c: 'community',
};

/** Parsed by hand: React Native's URL class doesn't implement host or pathname everywhere. */
export function parseLink(url: string): LinkTarget {
  const m = /^https?:\/\/([^/?#]+)([^?#]*)/i.exec(url);
  const host = (m?.[1] ?? '').toLowerCase().replace(/^www\./, '');
  const path = m?.[2] ?? '';
  if (host === SITE_HOST) {
    const [, section = '', id = ''] = path.split('/');
    const kind = SECTIONS[section];
    if (kind && id) return { kind, id: decodeURIComponent(id) };
  }
  return { kind: 'web', host, path };
}

export type TextPart = { kind: 'text'; text: string } | { kind: 'link'; text: string } | { kind: 'mention'; text: string; personId: string };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits a message into plain text, links and @mentions of the given people. */
export function splitText(text: string, mentions: { personId: string; name: string }[] = []): TextPart[] {
  const found: { start: number; end: number; part: TextPart }[] = [];
  for (const m of text.matchAll(URL_RE)) found.push({ start: m.index, end: m.index + m[0].length, part: { kind: 'link', text: m[0] } });
  for (const p of mentions) {
    for (const m of text.matchAll(new RegExp(`@${escapeRe(p.name)}\\b`, 'gi'))) {
      found.push({ start: m.index, end: m.index + m[0].length, part: { kind: 'mention', text: m[0], personId: p.personId } });
    }
  }
  found.sort((a, b) => a.start - b.start);
  const parts: TextPart[] = [];
  let at = 0;
  for (const f of found) {
    if (f.start < at) continue;
    if (f.start > at) parts.push({ kind: 'text', text: text.slice(at, f.start) });
    parts.push(f.part);
    at = f.end;
  }
  if (at < text.length) parts.push({ kind: 'text', text: text.slice(at) });
  return parts;
}

/** The @word being typed at the end of the message, or null when there isn't one. */
export function mentionQuery(text: string): string | null {
  const m = /(?:^|\s)@(\w*)$/.exec(text);
  return m ? m[1] : null;
}

/** Swaps the @word being typed for the person's name. */
export function insertMention(text: string, name: string) {
  return text.replace(/@\w*$/, `@${name} `);
}

/** Which of these people the text @mentions, by the name it uses for them. */
export function mentionsIn(text: string, people: { personId: string; name: string }[]) {
  return people.filter((p) => new RegExp(`(^|\\s)@${escapeRe(p.name)}\\b`, 'i').test(text)).map((p) => p.personId);
}
