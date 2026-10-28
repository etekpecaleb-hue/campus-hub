import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeOut, useAnimatedStyle, useSharedValue, withTiming, ZoomIn } from 'react-native-reanimated';

import { RichText } from '@/components/feed/rich-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { authors, stories, type Author, type Post } from '@/data/feed';
import { vendorById } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { compact, naira } from '@/lib/format';
import { useSettings } from '@/store/settings';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const hasStory = new Set(stories.filter((s) => !s.seen).map((s) => s.authorId));

export function PostCard({ post, onTag }: { post: Post; onTag?: (tag: string) => void }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const author = authors[post.authorId];
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reposted, setReposted] = useState(false);
  const [burst, setBurst] = useState(0);
  const announcement = post.kind === 'announcement';
  const vendor = post.vendorId ? vendorById(post.vendorId) : undefined;

  const likeFromMedia = () => {
    setLiked(true);
    setBurst(Date.now());
    setTimeout(() => setBurst(0), 700);
  };

  return (
    <View
      style={[
        styles.card,
        { padding: isDesktop ? 20 : 16, backgroundColor: announcement ? t.primarySoft : t.surface, borderColor: announcement ? t.primarySoft : t.border },
      ]}>
      {announcement && <View style={[styles.pinBar, { backgroundColor: t.primary }]} />}
      {post.promoted && (
        <View style={styles.inline}>
          <Icon name="megaphone-outline" size={13} color="textFaint" />
          <Text variant="caption" color="textFaint">
            Promoted
          </Text>
        </View>
      )}

      <View style={styles.header}>
        <Avatar photo={author.avatar} initials={author.initials} size={44} gradient="flame" ring={hasStory.has(author.id)} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.inline}>
            <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
              {author.name}
            </Text>
            <AuthorMark author={author} />
            <Text variant="small" color="textFaint">
              · {post.time}
            </Text>
          </View>
          <Text variant="small" color="textMuted" numberOfLines={1}>
            {post.space ? `${author.meta} · in ${post.space}` : `${author.handle} · ${author.meta}`}
          </Text>
        </View>
        {post.trendingRank && <TrendingPill rank={post.trendingRank} compact={!isDesktop} />}
        <Tap onPress={() => toast('Save, mute or report this post', '⋯')} hitSlop={10} accessibilityLabel="More options">
          <Icon name="ellipsis-horizontal" size={20} color="textMuted" />
        </Tap>
      </View>

      {announcement && (
        <View style={styles.inline}>
          <Icon name="pin" size={13} color="primary" />
          <Text variant="caption" color="primary">
            Official announcement
          </Text>
        </View>
      )}

      <RichText text={post.text} onTag={onTag} />

      {post.media && <Media post={post} onDoubleTap={likeFromMedia} burst={burst} />}
      {post.poll && <Poll poll={post.poll} />}
      {post.event && <EventStrip event={post.event} />}
      {post.listing && <ListingStrip listing={post.listing} />}
      {vendor && (
        <Button
          title={`Order from ${vendor.name}`}
          variant="brand"
          icon="bag-handle"
          iconRight="arrow-forward"
          full
          onPress={() => router.push(`/vendor/${vendor.id}`)}
        />
      )}

      <View style={[styles.actions, { borderColor: announcement ? 'rgba(255,90,31,0.18)' : t.border }]}>
        <Action
          icon={liked ? 'heart' : 'heart-outline'}
          active={liked}
          count={post.likes + (liked ? 1 : 0)}
          label="Like"
          onPress={() => setLiked(!liked)}
        />
        <Action icon="chatbubble-outline" count={post.comments} label="Comment" onPress={() => toast('Comments open here', '💬')} />
        <Action
          icon="repeat"
          active={reposted}
          count={post.reposts + (reposted ? 1 : 0)}
          label="Repost"
          onPress={() => {
            setReposted(!reposted);
            if (!reposted) toast('Reposted to your followers', '🔁');
          }}
        />
        {post.views ? <Action icon="stats-chart-outline" count={post.views} label="Views" /> : null}
        <View style={{ flex: 1 }} />
        <Action
          icon={saved ? 'bookmark' : 'bookmark-outline'}
          active={saved}
          label="Save"
          onPress={() => {
            setSaved(!saved);
            if (!saved) toast('Saved to your collection', '🔖');
          }}
        />
        <Action icon="paper-plane-outline" label="Share" onPress={() => toast('Link copied — share it on WhatsApp', '🔗')} />
      </View>

      {post.topComment && (
        <Tap scaleTo={0.99} onPress={() => toast('Comments open here', '💬')} style={styles.comment}>
          <Avatar photo={authors[post.topComment.authorId].avatar} initials={authors[post.topComment.authorId].initials} size={26} />
          <Text variant="small" style={{ flex: 1 }} numberOfLines={2}>
            <Text variant="smallStrong">{authors[post.topComment.authorId].name} </Text>
            {post.topComment.text}
          </Text>
        </Tap>
      )}
      {post.comments > 1 && (
        <Text variant="small" color="textMuted">
          View all {compact(post.comments)} comments
        </Text>
      )}
    </View>
  );
}

function AuthorMark({ author }: { author: Author }) {
  const t = useTheme();
  if (author.badge === 'official') return <Icon name="shield-checkmark" size={15} tint={t.primary} />;
  if (author.badge === 'vendor') return <Icon name="storefront" size={14} tint={t.primary} />;
  if (author.badge === 'club') return <Icon name="people" size={14} tint={t.violet} />;
  if (author.verified) return <Icon name="checkmark-circle" size={15} tint={t.info} />;
  return null;
}

function TrendingPill({ rank, compact: short }: { rank: number; compact?: boolean }) {
  return (
    <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.trend}>
      <Text variant="caption" style={{ color: '#fff', fontSize: 10, letterSpacing: 0.3 }}>
        🔥 #{rank}
        {short ? '' : ' on campus'}
      </Text>
    </LinearGradient>
  );
}

function Action({ icon, count, label, active, onPress }: { icon: IconName; count?: number; label: string; active?: boolean; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Tap haptic scaleTo={0.85} onPress={onPress} disabled={!onPress} accessibilityLabel={label} style={styles.action} hitSlop={6}>
      <Animated.View key={`${icon}-${active}`} entering={active ? ZoomIn.springify().damping(6) : undefined}>
        <Icon name={icon} size={21} tint={active ? t.primary : t.textMuted} />
      </Animated.View>
      {count !== undefined && (
        <Text variant="smallStrong" style={{ color: active ? t.primary : t.textMuted }}>
          {compact(count)}
        </Text>
      )}
    </Tap>
  );
}

/** Detects a double tap without delaying single taps. */
function DoubleTap({ onDoubleTap, children }: { onDoubleTap: () => void; children: ReactNode }) {
  const last = useRef(0);
  return (
    <Pressable
      onPress={() => {
        const now = Date.now();
        if (now - last.current < 300) onDoubleTap();
        last.current = now;
      }}>
      {children}
    </Pressable>
  );
}

function HeartBurst() {
  return (
    <Animated.View entering={ZoomIn.springify().damping(7)} exiting={FadeOut.duration(250)} style={styles.burst} pointerEvents="none">
      <Icon name="heart" size={110} tint="#FFFFFF" />
    </Animated.View>
  );
}

function Media({ post, onDoubleTap, burst }: { post: Post; onDoubleTap: () => void; burst: number }) {
  const { isDesktop } = useLayout();
  const saver = useSettings((s) => s.dataSaver);
  const media = post.media!;
  const w = isDesktop ? 640 : 420;

  if (media.kind === 'gallery' && media.photos.length > 1) {
    const [a, b, c] = media.photos;
    // Anything not previewed: extra uploads plus albums that say they hold more.
    const hidden = Math.max(0, media.photos.length - 3) + (media.more ?? 0);
    return (
      <DoubleTap onDoubleTap={onDoubleTap}>
        <View style={[styles.gallery, { height: isDesktop ? 320 : 240 }]}>
          <Photo id={a} requestWidth={c ? w * 0.66 : w * 0.5} requestHeight={320} style={{ flex: c ? 2 : 1 }} radius={radius.lg} fallbackGradient="ember">
            {burst ? <HeartBurst /> : null}
          </Photo>
          {c ? (
            <View style={{ flex: 1, gap: 6 }}>
              <Photo id={b} requestWidth={w * 0.33} requestHeight={160} style={{ flex: 1 }} radius={radius.lg} fallbackGradient="flame" />
              <Photo id={c} requestWidth={w * 0.33} requestHeight={160} style={{ flex: 1 }} radius={radius.lg} fallbackGradient="raspberry">
                {hidden > 0 && (
                  <View style={styles.moreOverlay}>
                    <Text variant="h3" style={{ color: '#fff' }}>
                      +{hidden}
                    </Text>
                  </View>
                )}
              </Photo>
            </View>
          ) : (
            <Photo id={b} requestWidth={w * 0.5} requestHeight={320} style={{ flex: 1 }} radius={radius.lg} fallbackGradient="flame" />
          )}
        </View>
      </DoubleTap>
    );
  }

  return (
    <DoubleTap onDoubleTap={onDoubleTap}>
      <Photo id={media.photos[0]} requestWidth={w} requestHeight={Math.round(w * 0.8)} aspectRatio={5 / 4} radius={radius.xl} fallbackGradient="ember">
        {media.kind === 'video' && (
          <>
            <LinearGradient colors={['transparent', 'rgba(13,12,29,0.65)']} style={StyleSheet.absoluteFill} />
            <View style={styles.playWrap}>
              <View style={styles.play}>
                <Icon name="play" size={30} tint="#fff" />
              </View>
              {saver && (
                <Text variant="caption" style={{ color: '#fff', marginTop: 8 }}>
                  Data Saver · tap to play
                </Text>
              )}
            </View>
            <View style={styles.videoMeta}>
              <View style={styles.metaPill}>
                <Icon name="videocam" size={12} tint="#fff" />
                <Text variant="caption" style={{ color: '#fff', fontSize: 10 }}>
                  {media.duration}
                </Text>
              </View>
              {post.views ? (
                <View style={styles.metaPill}>
                  <Icon name="eye" size={12} tint="#fff" />
                  <Text variant="caption" style={{ color: '#fff', fontSize: 10 }}>
                    {compact(post.views)} views
                  </Text>
                </View>
              ) : null}
            </View>
          </>
        )}
        {burst ? <HeartBurst /> : null}
      </Photo>
    </DoubleTap>
  );
}

function PollBar({ pct, highlight }: { pct: number; highlight: boolean }) {
  const t = useTheme();
  const w = useSharedValue(0);
  useEffect(() => {
    w.value = withTiming(pct, { duration: 700 });
  }, [pct, w]);
  const style = useAnimatedStyle(() => ({ width: `${w.value}%` }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { right: undefined, borderRadius: radius.md, overflow: 'hidden' }, style]}>
      {highlight ? (
        <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: t.primarySoft }]} />
      )}
    </Animated.View>
  );
}

function Poll({ poll }: { poll: NonNullable<Post['poll']> }) {
  const t = useTheme();
  const [vote, setVote] = useState<number | null>(null);
  const total = poll.options.reduce((n, o) => n + o.votes, 0) + (vote !== null ? 1 : 0);

  return (
    <View style={{ gap: 8 }}>
      {poll.options.map((o, i) => {
        const votes = o.votes + (vote === i ? 1 : 0);
        const pct = Math.round((votes / total) * 100);
        if (vote === null) {
          return (
            <Tap key={o.label} haptic scaleTo={0.98} onPress={() => setVote(i)} style={[styles.pollOption, { borderColor: t.primary }]}>
              <Text variant="bodyStrong" color="primary">
                {o.label}
              </Text>
            </Tap>
          );
        }
        const highlight = vote === i;
        return (
          <View key={o.label} style={[styles.pollResult, { backgroundColor: t.surfaceAlt }]}>
            <PollBar pct={pct} highlight={highlight} />
            <View style={styles.pollRow}>
              <Text variant="bodyStrong" style={{ color: highlight ? '#fff' : t.text }}>
                {o.label} {vote === i ? '✓' : ''}
              </Text>
              <Text style={{ fontFamily: fonts.extrabold, fontSize: 15, color: highlight ? '#fff' : t.text }}>{pct}%</Text>
            </View>
          </View>
        );
      })}
      <Text variant="small" color="textMuted">
        {total.toLocaleString()} votes · {poll.endsIn}
      </Text>
    </View>
  );
}

function EventStrip({ event }: { event: NonNullable<Post['event']> }) {
  const t = useTheme();
  const [day, time] = event.when.split(' · ');
  return (
    <View style={[styles.strip, { backgroundColor: t.surfaceAlt }]}>
      <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.dateBlock}>
        <Stripes color="rgba(255,255,255,0.12)" spacing={10} thickness={4} />
        <Text variant="caption" style={{ color: '#fff' }}>
          {day}
        </Text>
        <Text style={{ fontFamily: fonts.display, fontSize: 15, color: '#fff' }}>{time}</Text>
      </LinearGradient>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="title" numberOfLines={1}>
          {event.title}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {event.where} · {event.going} going
        </Text>
      </View>
      <Button
        title={event.price ? naira(event.price) : 'Register'}
        size="sm"
        variant={event.price ? 'brand' : 'inverse'}
        onPress={() => router.push(`/event/${event.id}`)}
      />
    </View>
  );
}

function ListingStrip({ listing }: { listing: NonNullable<Post['listing']> }) {
  const t = useTheme();
  return (
    <View style={[styles.strip, { backgroundColor: t.surfaceAlt }]}>
      <View style={[styles.tagIcon, { backgroundColor: t.primarySoft }]}>
        <Icon name="pricetag" size={18} color="primary" />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="smallStrong" numberOfLines={1}>
          {listing.title}
        </Text>
        <Text variant="small" color="textMuted">
          {listing.condition} · <Text variant="smallStrong" color="primary">{naira(listing.price)}</Text>
        </Text>
      </View>
      <Button title="View" icon="pricetag-outline" size="sm" variant="inverse" onPress={() => router.push(`/listing/${listing.id}`)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, gap: 12, overflow: 'hidden' },
  pinBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  trend: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  comment: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  burst: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  gallery: { flexDirection: 'row', gap: 6 },
  moreOverlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(13,12,29,0.45)', alignItems: 'center', justifyContent: 'center' },
  playWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(255,90,31,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 4,
  },
  videoMeta: { position: 'absolute', left: 12, right: 12, bottom: 12, flexDirection: 'row', justifyContent: 'space-between' },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(13,12,29,0.55)',
  },
  pollOption: { height: 48, borderRadius: radius.md, borderWidth: 1.5, justifyContent: 'center', paddingHorizontal: 14 },
  pollResult: { height: 48, borderRadius: radius.md, justifyContent: 'center', overflow: 'hidden' },
  pollRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14 },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.lg },
  dateBlock: { width: 64, height: 64, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  tagIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
