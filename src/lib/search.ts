import type { Href } from 'expo-router';

import type { IconName } from '@/components/ui/icon';
import { communities, people } from '@/data/chat';
import { events as sampleEvents, type CampusEvent } from '@/data/events';
import { posts, type Post } from '@/data/feed';
import { docs } from '@/data/library';
import type { Listing } from '@/data/listings';
import { isSoldOut, vendors as sampleVendors, type Vendor } from '@/data/vendors';
import { zonedDate } from '@/lib/clock';
import { eventTiming } from '@/lib/events';
import { compact, naira } from '@/lib/format';
import type { GradientName } from '@/theme/tokens';

export type SearchKind = 'vendors' | 'dishes' | 'events' | 'listings' | 'communities' | 'people' | 'library' | 'posts';

export const SEARCH_KINDS: { key: SearchKind; label: string; icon: IconName }[] = [
  { key: 'vendors', label: 'Stores', icon: 'storefront-outline' },
  { key: 'dishes', label: 'Products & dishes', icon: 'bag-handle-outline' },
  { key: 'events', label: 'Events', icon: 'calendar-outline' },
  { key: 'listings', label: 'From students', icon: 'pricetag-outline' },
  { key: 'communities', label: 'Communities', icon: 'people-outline' },
  { key: 'people', label: 'People', icon: 'person-outline' },
  { key: 'library', label: 'Library', icon: 'library-outline' },
  { key: 'posts', label: 'Posts', icon: 'chatbubbles-outline' },
];

export type SearchHit = {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle: string;
  /** Where tapping goes. People have no page of their own — tapping opens the DM. */
  href?: Href;
  personId?: string;
  photo?: string;
  avatar?: { initials: string; photo?: string };
  emoji?: string;
  gradient?: GradientName;
  icon?: IconName;
  score: number;
};

/**
 * 4 = title starts with the query, 3 = a word in the title does, 2 = title contains it,
 * 1 = only a secondary field matches, 0 = no match.
 */
function score(q: string, title: string, ...rest: (string | undefined)[]) {
  const t = title.toLowerCase();
  if (t.startsWith(q)) return 4;
  if (t.split(/[\s()·—–/&,-]+/).some((w) => w.startsWith(q))) return 3;
  if (t.includes(q)) return 2;
  if (rest.some((r) => r?.toLowerCase().includes(q))) return 1;
  return 0;
}

const byScore = (a: SearchHit, b: SearchHit) => b.score - a.score;

/**
 * Everything on campus that matches `query`, grouped by kind and best match first. Stores and events
 * come from the catalogue (hooks/use-catalogue); the sample data when none is given.
 */
export function searchAll(
  query: string,
  listings: Listing[],
  myPosts: Post[],
  { vendors, events }: { vendors: Vendor[]; events: CampusEvent[] } = { vendors: sampleVendors, events: sampleEvents },
): Record<SearchKind, SearchHit[]> {
  const q = query.trim().toLowerCase().replace(/^#/, '');
  const empty = { vendors: [], dishes: [], events: [], listings: [], communities: [], people: [], library: [], posts: [] };
  if (q.length < 2) return empty;
  const out: Record<SearchKind, SearchHit[]> = empty;

  for (const v of vendors) {
    const s = score(q, v.name, v.tagline, v.category, v.location);
    if (s) out.vendors.push({ kind: 'vendors', id: v.id, title: v.name, subtitle: `${v.tagline} · ${v.location}`, href: `/vendor/${v.id}`, photo: v.cover, emoji: v.emoji, gradient: v.gradient, score: s });
    for (const item of v.menu.flatMap((m) => m.items)) {
      // Products match on their name or brand — descriptions would flood the list.
      const d = Math.max(score(q, item.name), item.brand && item.brand.toLowerCase().startsWith(q) ? 3 : 0);
      if (d >= 2) {
        out.dishes.push({
          kind: 'dishes',
          id: `${v.id}:${item.id}`,
          title: item.name,
          subtitle: `${naira(item.price)} · ${v.name}${isSoldOut(item) ? ' · sold out' : item.condition === 'uk-used' ? ' · UK-used' : ''}`,
          href: `/product/${item.id}`,
          photo: item.photos?.[0],
          emoji: item.emoji,
          gradient: v.gradient,
          score: d,
        });
      }
    }
  }

  const now = zonedDate();
  for (const e of events) {
    const s = score(q, e.title, e.venue, e.category, e.about);
    if (!s) continue;
    const timing = eventTiming(e, now);
    out.events.push({ kind: 'events', id: e.id, title: e.title, subtitle: `${timing.live ? 'Happening now' : `${timing.day} · ${timing.time}`} · ${e.venue}`, href: `/event/${e.id}`, photo: e.photo, emoji: e.emoji, gradient: e.gradient, score: s });
  }

  for (const l of listings) {
    if (l.sold) continue;
    const s = score(q, l.title, l.category, l.description);
    if (s) out.listings.push({ kind: 'listings', id: l.id, title: l.title, subtitle: `${naira(l.price)} · ${l.condition} · ${l.meetup}`, href: `/listing/${l.id}`, photo: l.photos[0], emoji: l.emoji, gradient: l.gradient, score: s });
  }

  for (const c of communities) {
    const s = score(q, c.name, c.description, c.kind);
    if (s) out.communities.push({ kind: 'communities', id: c.id, title: c.name, subtitle: `${c.kind} · ${compact(c.members)} members`, href: `/community/${c.id}`, photo: c.photo, emoji: c.emoji, score: s });
  }

  for (const p of Object.values(people)) {
    // Clubs, vendors and offices show up as communities and vendors instead.
    if (p.id === 'me' || p.badge) continue;
    const s = score(q, p.name, p.handle, p.meta);
    if (s) out.people.push({ kind: 'people', id: p.id, title: p.name, subtitle: `${p.handle} · ${p.meta}`, personId: p.id, avatar: { initials: p.initials, photo: p.avatar }, score: s });
  }

  for (const d of docs) {
    const s = score(q, d.title, d.course, d.courseTitle, d.summary);
    if (s) out.library.push({ kind: 'library', id: d.id, title: d.title, subtitle: `${d.courseTitle} · ${d.type} · ${compact(d.downloads)} downloads`, href: `/library/${d.id}`, icon: 'document-text', gradient: d.cover, score: s });
  }

  for (const p of [...myPosts, ...posts]) {
    if (!p.text.toLowerCase().includes(q)) continue;
    const author = people[p.authorId];
    out.posts.push({
      kind: 'posts',
      id: p.id,
      title: p.text.length > 90 ? `${p.text.slice(0, 90).trimEnd()}…` : p.text,
      subtitle: `${author?.name ?? 'Someone'} · ${p.time}`,
      href: { pathname: '/feed', params: { tag: query.trim() } },
      avatar: author ? { initials: author.initials, photo: author.avatar } : undefined,
      score: 2,
    });
  }

  for (const kind of Object.keys(out) as SearchKind[]) out[kind].sort(byScore);
  return out;
}

export const TRY_SEARCHING = ['jollof', 'iPhone', 'fan', 'CSC 305', 'charger', 'hackathon', 'Amaka', 'printing'];
