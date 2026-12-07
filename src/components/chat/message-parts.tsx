import * as Sharing from 'expo-sharing';
import { LinearGradient } from 'expo-linear-gradient';
import { router, type Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';

import { CampusMapView } from '@/components/map/campus-map-view';
import { ArtTile } from '@/components/ui/art-tile';
import { Icon, type IconName } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { placeById } from '@/data/campus';
import { communityById, communityForChat, firstName, people, personName } from '@/data/chat';
import { clipById } from '@/data/clips';
import { eventById } from '@/data/events';
import { posts } from '@/data/feed';
import { productById, vendorById } from '@/data/vendors';
import { useNow } from '@/hooks/use-now';
import { toTrusted, zonedDate } from '@/lib/clock';
import { eventTiming } from '@/lib/events';
import { clockTime, compact, naira } from '@/lib/format';
import { isMediaRef, media, messageOf } from '@/lib/media';
import { parseLink, splitText, type LinkTarget } from '@/lib/message-text';
import { RISK_COPY, type Risk } from '@/lib/safety';
import { snippet } from '@/lib/share';
import { useChats, type Poll, type SharedFile, type SharedLocation } from '@/store/chats';
import { useFeed } from '@/store/feed';
import { useListings } from '@/store/listings';
import { useProfile } from '@/store/profile';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

// ── Links ───────────────────────────────────────────────────────────────────

/** The screen a Campus Hub link opens, or null for other websites. */
function routeFor(target: LinkTarget): Href | null {
  switch (target.kind) {
    case 'product':
      return `/product/${target.id}`;
    case 'store':
      return `/vendor/${target.id}`;
    case 'listing':
      return `/listing/${target.id}`;
    case 'event':
      return `/event/${target.id}`;
    case 'post': {
      const isClip = !!clipById(target.id) || useFeed.getState().myClips.some((c) => c.id === target.id);
      return isClip ? { pathname: '/trends', params: { start: target.id } } : '/feed';
    }
    case 'profile':
      return `/chat/${useChats.getState().openDm(target.id)}`;
    case 'community':
      return `/community/${target.id}`;
    case 'invite': {
      if (communityById(target.id)) return `/community/${target.id}`;
      if (useChats.getState().chats.some((c) => c.id === target.id)) return `/chat/${target.id}`;
      const community = communityForChat(target.id);
      return community ? `/community/${community.id}` : null;
    }
    default:
      return null;
  }
}

/** Campus Hub links open in the app; other sites in the in-app browser (a new tab on the web). */
export function openLink(url: string) {
  const route = routeFor(parseLink(url));
  if (route) router.push(route);
  else WebBrowser.openBrowserAsync(url);
}

type Preview = { tag: string; title: string; subtitle?: string; photo?: string; emoji: string; cta: string };

/** What a link card shows: the product, store, listing, event, post, person or group behind it. */
function useLinkPreview(url: string): Preview | null {
  const listings = useListings((s) => s.items);
  const myPosts = useFeed((s) => s.mine);
  const myClips = useFeed((s) => s.myClips);
  const chats = useChats((s) => s.chats);
  const now = useNow(60_000);
  const target = parseLink(url);
  switch (target.kind) {
    case 'product': {
      const p = productById(target.id);
      if (!p) return null;
      return {
        tag: `Product · ${p.vendor.name}`,
        title: p.item.name,
        subtitle: p.item.oldPrice ? `${naira(p.item.price)} · was ${naira(p.item.oldPrice)}` : naira(p.item.price),
        photo: p.item.photos?.[0] ?? p.vendor.cover,
        emoji: p.item.emoji,
        cta: 'View product',
      };
    }
    case 'store': {
      const v = vendorById(target.id);
      return v ? { tag: 'Store', title: v.name, subtitle: `${v.tagline} · ★ ${v.rating.toFixed(1)}`, photo: v.cover, emoji: v.emoji, cta: 'Open store' } : null;
    }
    case 'listing': {
      const l = listings.find((x) => x.id === target.id);
      if (!l) return null;
      return {
        tag: `Student listing · ${firstName(l.sellerId)}`,
        title: l.title,
        subtitle: l.sold ? 'Sold' : `${naira(l.price)}${l.negotiable ? ' · negotiable' : ''} · ${l.condition}`,
        photo: l.photos[0],
        emoji: l.emoji,
        cta: l.sold ? 'See listing' : 'Buy safely',
      };
    }
    case 'event': {
      const e = eventById(target.id);
      if (!e) return null;
      const timing = eventTiming(e, zonedDate(now));
      const low = Math.min(...e.tiers.map((x) => x.price));
      return { tag: 'Event', title: e.title, subtitle: `${timing.day} ${timing.time} · ${e.venue}`, photo: e.photo, emoji: e.emoji, cta: low === 0 ? 'Get a free ticket' : `Tickets from ${naira(low)}` };
    }
    case 'post': {
      const clip = clipById(target.id) ?? myClips.find((c) => c.id === target.id);
      if (clip) return { tag: `Trends · ${personName(clip.authorId)}`, title: snippet(clip.caption, 70), subtitle: `${compact(clip.views)} views`, photo: clip.poster, emoji: '🎬', cta: 'Watch in Trends' };
      const post = posts.find((p) => p.id === target.id) ?? myPosts.find((p) => p.id === target.id);
      return post ? { tag: `Post · ${personName(post.authorId)}`, title: snippet(post.text, 70), photo: post.media?.photos[0], emoji: '📝', cta: 'Open the feed' } : null;
    }
    case 'profile': {
      const person = people[target.id];
      return person ? { tag: 'Profile', title: person.name, subtitle: `${person.handle} · ${person.meta}`, photo: person.avatar, emoji: '👤', cta: 'Message' } : null;
    }
    case 'community':
    case 'invite': {
      const community = communityById(target.id);
      if (community) {
        const invite = target.kind === 'invite';
        return { tag: invite ? 'Invite' : 'Community', title: community.name, subtitle: `${community.members.toLocaleString()} members · ${community.kind}`, photo: community.photo, emoji: community.emoji, cta: invite ? 'Join community' : 'Open community' };
      }
      const chat = chats.find((c) => c.id === target.id);
      const group = communityForChat(target.id)?.groups.find((g) => g.chatId === target.id);
      const title = chat?.title ?? group?.name;
      if (!title) return null;
      return { tag: 'Group invite', title, subtitle: `${(chat?.members ?? group?.members ?? 0).toLocaleString()} members`, photo: chat?.photo, emoji: chat?.emoji ?? group?.emoji ?? '👥', cta: chat ? 'Open group' : 'View group' };
    }
    case 'web':
      return { tag: target.host, title: `${target.host}${target.path.length > 1 ? target.path : ''}`, subtitle: 'Opens in your browser', emoji: '🔗', cta: 'Open link' };
  }
}

/** A card for the first link in a message, like WhatsApp's preview — richer for Campus Hub pages. */
export function LinkPreview({ url, mine }: { url: string; mine: boolean }) {
  const t = useTheme();
  const preview = useLinkPreview(url);
  if (!preview) return null;
  const fg = mine ? '#fff' : t.text;
  const sub = mine ? 'rgba(255,255,255,0.8)' : t.textMuted;
  return (
    <Tap
      scaleTo={0.98}
      onPress={() => openLink(url)}
      accessibilityRole="link"
      accessibilityLabel={`${preview.tag}: ${preview.title}`}
      style={[styles.card, { backgroundColor: mine ? 'rgba(255,255,255,0.16)' : t.surfaceAlt }]}>
      {preview.photo ? (
        <Photo id={preview.photo} requestWidth={112} requestHeight={112} width={56} height={56} radius={12} fallbackEmoji={preview.emoji} />
      ) : (
        <ArtTile emoji={preview.emoji} gradient="ember" size={56} radius={12} />
      )}
      <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: sub, fontFamily: fonts.semibold, fontSize: 11 }}>
          {preview.tag}
        </Text>
        <Text numberOfLines={2} style={{ color: fg, fontFamily: fonts.bold, fontSize: 13, lineHeight: 17 }}>
          {preview.title}
        </Text>
        {!!preview.subtitle && (
          <Text numberOfLines={1} style={{ color: sub, fontFamily: fonts.medium, fontSize: 12 }}>
            {preview.subtitle}
          </Text>
        )}
        <Text style={{ color: mine ? '#fff' : t.primary, fontFamily: fonts.bold, fontSize: 12 }}>{preview.cta} →</Text>
      </View>
    </Tap>
  );
}

// ── Text ────────────────────────────────────────────────────────────────────

/** Message text with tappable links and @mentions; `query` picks out in-chat search hits. */
export function RichText({ text, color, mine, mentions, query, linksOff }: { text: string; color: string; mine: boolean; mentions?: string[]; query?: string; linksOff?: boolean }) {
  const t = useTheme();
  const openDm = useChats((s) => s.openDm);
  const myName = useProfile((s) => s.firstName);
  const named = (mentions ?? []).map((personId) => ({ personId, name: personId === 'me' ? myName : firstName(personId) }));
  const accent = mine ? '#fff' : t.primary;
  return (
    <Text style={{ color, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 }}>
      {splitText(text, named).map((p, i) => {
        if (p.kind === 'link' && !linksOff) {
          return (
            <Text key={i} onPress={() => openLink(p.text)} accessibilityRole="link" style={{ color: accent, textDecorationLine: 'underline' }}>
              {p.text}
            </Text>
          );
        }
        if (p.kind === 'mention') {
          const isMe = p.personId === 'me';
          return (
            <Text
              key={i}
              onPress={isMe ? undefined : () => router.push(`/chat/${openDm(p.personId)}`)}
              style={[{ color: accent, fontFamily: fonts.bold }, isMe && !mine && { backgroundColor: t.primarySoft }]}>
              {p.text}
            </Text>
          );
        }
        return <Highlighted key={i} text={p.text} query={query} />;
      })}
    </Text>
  );
}

/** The search words picked out inside a message. */
export function Highlighted({ text, query }: { text: string; query?: string }) {
  if (!query) return <>{text}</>;
  const parts: { s: string; hit: boolean }[] = [];
  const lower = text.toLowerCase();
  for (let i = 0; i < text.length; ) {
    const j = lower.indexOf(query, i);
    if (j < 0) {
      parts.push({ s: text.slice(i), hit: false });
      break;
    }
    if (j > i) parts.push({ s: text.slice(i, j), hit: false });
    parts.push({ s: text.slice(j, j + query.length), hit: true });
    i = j + query.length;
  }
  return (
    <>
      {parts.map((p, k) =>
        p.hit ? (
          <Text key={k} style={styles.hit}>
            {p.s}
          </Text>
        ) : (
          p.s
        ),
      )}
    </>
  );
}

// ── Polls ───────────────────────────────────────────────────────────────────

export function PollCard({ poll, mine, onVote, onViewVotes }: { poll: Poll; mine: boolean; onVote: (optionId: string) => void; onViewVotes: () => void }) {
  const t = useTheme();
  const total = new Set(poll.options.flatMap((o) => o.votes)).size;
  const fg = mine ? '#fff' : t.text;
  const sub = mine ? 'rgba(255,255,255,0.8)' : t.textMuted;
  const fill = mine ? '#fff' : t.primary;
  return (
    <View style={styles.poll}>
      <View style={{ gap: 2 }}>
        <Text style={{ color: fg, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20 }}>{poll.question}</Text>
        <View style={styles.inline}>
          <Icon name="stats-chart" size={12} tint={sub} />
          <Text style={{ color: sub, fontFamily: fonts.medium, fontSize: 12 }}>{poll.multi ? 'Poll · select one or more' : 'Poll · select one'}</Text>
        </View>
      </View>
      {poll.options.map((o) => {
        const picked = o.votes.includes('me');
        const share = total ? o.votes.length / total : 0;
        const icon: IconName = poll.multi ? (picked ? 'checkbox' : 'square-outline') : picked ? 'radio-button-on' : 'radio-button-off';
        return (
          <Tap
            key={o.id}
            scaleTo={0.98}
            onPress={() => onVote(o.id)}
            accessibilityRole={poll.multi ? 'checkbox' : 'radio'}
            aria-checked={picked}
            accessibilityLabel={`${o.text}, ${o.votes.length} vote${o.votes.length === 1 ? '' : 's'}`}
            style={{ gap: 6 }}>
            <View style={styles.inline}>
              <Icon name={icon} size={20} tint={picked ? fill : sub} />
              <Text style={{ flex: 1, color: fg, fontFamily: picked ? fonts.bold : fonts.medium, fontSize: 14 }}>{o.text}</Text>
              <Text style={{ color: sub, fontFamily: fonts.semibold, fontSize: 12 }}>{o.votes.length}</Text>
            </View>
            <View style={[styles.track, { backgroundColor: mine ? 'rgba(255,255,255,0.25)' : t.border }]}>
              <Animated.View layout={LinearTransition.duration(220)} style={[styles.bar, { width: `${Math.round(share * 100)}%`, backgroundColor: fill }]} />
            </View>
          </Tap>
        );
      })}
      <Tap onPress={onViewVotes} accessibilityRole="button" style={[styles.votes, { borderTopColor: mine ? 'rgba(255,255,255,0.25)' : t.border }]}>
        <Text style={{ color: mine ? '#fff' : t.primary, fontFamily: fonts.bold, fontSize: 13 }}>
          {total ? `View votes · ${total} voted` : 'No votes yet'}
        </Text>
      </Tap>
    </View>
  );
}

// ── Files ───────────────────────────────────────────────────────────────────

const FILE_TYPES: { ext: string[]; label: string; color: string }[] = [
  { ext: ['pdf'], label: 'PDF', color: '#E5484D' },
  { ext: ['doc', 'docx'], label: 'DOC', color: '#2E90FA' },
  { ext: ['ppt', 'pptx'], label: 'PPT', color: '#F97316' },
  { ext: ['xls', 'xlsx', 'csv'], label: 'XLS', color: '#12B76A' },
  { ext: ['zip', 'rar', '7z'], label: 'ZIP', color: '#7C66DC' },
  { ext: ['jpg', 'jpeg', 'png', 'heic', 'webp'], label: 'IMG', color: '#D97706' },
];

export function fileType(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return FILE_TYPES.find((f) => f.ext.includes(ext)) ?? { ext: [ext], label: ext.slice(0, 4).toUpperCase() || 'FILE', color: '#667085' };
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

/** Opens a file you were sent: the phone's viewer (share sheet) or a new browser tab. */
export async function openFile(file: SharedFile) {
  // Live: a file someone sent is kept privately; a short-lived link opens it (never shown or logged).
  if (!file.uri && file.ref && isMediaRef(file.ref)) return openStored(file.ref, file.name);
  if (!file.uri) {
    toast('Sample file in the prototype — files people send open here for real', '📄');
    return;
  }
  if (Platform.OS === 'web') {
    window.open(file.uri, '_blank', 'noopener');
    return;
  }
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: file.mime, dialogTitle: file.name });
}

async function openStored(ref: string, name: string) {
  // On the web the tab opens with the tap (popup blockers), then goes to the link once it's signed.
  const tab = Platform.OS === 'web' ? window.open('', '_blank') : null;
  if (tab) tab.opener = null;
  try {
    const url = await media.link(ref, { download: name });
    if (Platform.OS !== 'web') await WebBrowser.openBrowserAsync(url);
    else if (tab) tab.location.href = url;
    else window.open(url, '_blank', 'noopener');
  } catch (e) {
    tab?.close();
    toast(messageOf(e), '📄');
  }
}

export function FileCard({ file, mine, gated, onPress }: { file: SharedFile; mine: boolean; /** Data Saver: not downloaded yet. */ gated: boolean; onPress: () => void }) {
  const t = useTheme();
  const type = fileType(file.name);
  return (
    <Tap
      scaleTo={0.98}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${file.name}, ${formatBytes(file.size)}${gated ? ', tap to download' : ''}`}
      style={[styles.card, { backgroundColor: mine ? 'rgba(255,255,255,0.16)' : t.surfaceAlt }]}>
      <View style={[styles.fileIcon, { backgroundColor: type.color }]}>
        <Icon name="document" size={18} tint="#fff" />
        <Text style={styles.fileExt}>{type.label}</Text>
      </View>
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <Text numberOfLines={2} style={{ color: mine ? '#fff' : t.text, fontFamily: fonts.bold, fontSize: 13, lineHeight: 17 }}>
          {file.name}
        </Text>
        <Text style={{ color: mine ? 'rgba(255,255,255,0.8)' : t.textMuted, fontFamily: fonts.medium, fontSize: 12 }}>
          {type.label} · {formatBytes(file.size)}
          {gated ? ' · tap to download' : ''}
        </Text>
      </View>
      <Icon name={gated ? 'arrow-down-circle' : 'open-outline'} size={22} tint={mine ? '#fff' : t.primary} />
    </Tap>
  );
}

// ── Data Saver ──────────────────────────────────────────────────────────────

/** A photo's rough size, for "tap to download" (the real size comes with the upload). */
export function photoKB(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 90 + (h % 160);
}

/** Data Saver keeps photos from downloading by themselves: this stands in until you tap. */
export function MediaGate({ kb, onDownload }: { kb: number; onDownload: () => void }) {
  return (
    <Tap scaleTo={0.98} onPress={onDownload} accessibilityRole="button" accessibilityLabel={`Download photo, ${kb} KB`} style={styles.gate}>
      <LinearGradient colors={['#3A2440', '#0D0C1D']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.gateIcon}>
        <Icon name="arrow-down" size={22} tint="#fff" />
      </View>
      <Text style={{ color: '#fff', fontFamily: fonts.bold, fontSize: 13 }}>Photo · {kb} KB</Text>
      <Text style={{ color: 'rgba(255,255,255,0.7)', fontFamily: fonts.medium, fontSize: 11 }}>Data Saver is on · tap to download</Text>
    </Tap>
  );
}

// ── Location ────────────────────────────────────────────────────────────────

export function LocationCard({ location, mine, onDirections, onStop }: { location: SharedLocation; mine: boolean; onDirections: () => void; onStop: () => void }) {
  const t = useTheme();
  const now = useNow(15_000);
  const place = placeById(location.placeId);
  const until = location.liveUntil;
  const live = !!until && !location.stopped && toTrusted(until) > now;
  const fg = mine ? '#fff' : t.text;
  const sub = mine ? 'rgba(255,255,255,0.8)' : t.textMuted;
  const line = until
    ? live
      ? `Near ${place.name} · until ${clockTime(until)}`
      : `Live location ended · last near ${place.name}`
    : (location.detail ?? 'On the campus map');
  return (
    <View style={styles.location}>
      <View style={styles.map} pointerEvents="none">
        <CampusMapView to={place} focus={place.door} interactive={false} label={`Map showing ${place.name}`} />
      </View>
      <View style={{ gap: 1 }}>
        <View style={styles.inline}>
          {live && <View style={[styles.liveDot, { backgroundColor: mine ? '#fff' : t.success }]} />}
          <Text style={{ color: fg, fontFamily: fonts.bold, fontSize: 14 }}>{until ? 'Live location' : location.name}</Text>
        </View>
        <Text style={{ color: sub, fontFamily: fonts.medium, fontSize: 12 }}>{line}</Text>
      </View>
      <View style={styles.inline}>
        <Tap onPress={onDirections} accessibilityRole="button" style={[styles.pill, { backgroundColor: mine ? 'rgba(255,255,255,0.2)' : t.primarySoft }]}>
          <Icon name="navigate" size={13} tint={mine ? '#fff' : t.primary} />
          <Text style={{ color: mine ? '#fff' : t.primary, fontFamily: fonts.bold, fontSize: 12 }}>Directions</Text>
        </Tap>
        {mine && live && (
          <Tap onPress={onStop} accessibilityRole="button" style={[styles.pill, { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
            <Icon name="stop-circle-outline" size={13} tint="#fff" />
            <Text style={{ color: '#fff', fontFamily: fonts.bold, fontSize: 12 }}>Stop sharing</Text>
          </Tap>
        )}
      </View>
    </View>
  );
}

// ── Safety ──────────────────────────────────────────────────────────────────

/** Under a message that asks for a code, a payment outside the app, or announces a prize. */
export function ScamWarning({ risk, onReport }: { risk: Risk; onReport: () => void }) {
  const t = useTheme();
  const copy = RISK_COPY[risk];
  return (
    <View style={[styles.warn, { backgroundColor: t.dangerSoft, borderColor: t.danger }]}>
      <Icon name="warning" size={16} color="danger" />
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="smallStrong" color="danger">
          {copy.title}
        </Text>
        <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
          {copy.body}
        </Text>
      </View>
      <Tap onPress={onReport} hitSlop={8} accessibilityRole="button">
        <Text variant="smallStrong" color="danger">
          Report
        </Text>
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 14, width: 260 },
  hit: { backgroundColor: 'rgba(255,212,0,0.6)', color: '#0D0C1D', borderRadius: 3 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  poll: { width: 260, gap: 12, paddingTop: 2 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', marginLeft: 28 },
  bar: { height: '100%', borderRadius: 3 },
  votes: { alignItems: 'center', paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  fileIcon: { width: 44, height: 52, borderRadius: 10, alignItems: 'center', justifyContent: 'center', gap: 1 },
  fileExt: { color: '#fff', fontFamily: fonts.extrabold, fontSize: 9, letterSpacing: 0.3 },
  gate: { width: 250, height: 180, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 6 },
  gateIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)' },
  location: { width: 250, gap: 8 },
  map: { borderRadius: 14, overflow: 'hidden' },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill },
  warn: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, maxWidth: 320, marginTop: 4 },
});
