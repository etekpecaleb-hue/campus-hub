import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { ChatPickerModal } from '@/components/chat/chat-picker';
import { AuthorMark } from '@/components/ui/author-mark';
import { CommentsSheet } from '@/components/feed/comments-sheet';
import { RichText } from '@/components/feed/rich-text';
import { ReportSheet } from '@/components/report-sheet';
import { ActionSheet, contextMenu, longPressHaptic, type SheetAction } from '@/components/ui/action-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { stories, type Post } from '@/data/feed';
import { useVendor } from '@/hooks/use-catalogue';
import { useFeature } from '@/hooks/use-feature';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { isLive } from '@/lib/backend';
import { isMine, liveFeed, pollTally, useAuthor, useLiveFeed, withMine, type FeedPost } from '@/lib/feed';
import { compact, naira, timeAgo } from '@/lib/format';
import { postLink, snippet } from '@/lib/share';
import { useChats } from '@/store/chats';
import { useFeed, type HiddenReason } from '@/store/feed';
import { useSettings } from '@/store/settings';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const hasStory = new Set(stories.filter((s) => !s.seen).map((s) => s.authorId));

/** Opening one sheet while another is still closing trips iOS; give the first a moment to go. */
const later = (open: () => void) => setTimeout(open, 250);

export function PostCard({ post, onTag }: { post: FeedPost; onTag?: (tag: string) => void }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const author = useAuthor(post.authorId);
  // Mock keeps your taps here; live posts carry them, and liveFeed settles them with the server.
  const [likedHere, setLikedHere] = useState(false);
  const liked = isLive ? !!post.liked : likedHere;
  const setLiked = (on: boolean) => (isLive ? void liveFeed.likePost(post.id, on) : setLikedHere(on));
  const savedHere = useFeed((s) => !!s.saved[post.id]);
  const saved = isLive ? !!post.saved : savedHere;
  const toggleSaveHere = useFeed((s) => s.toggleSave);
  const toggleSave = (id: string) => (isLive ? void liveFeed.savePost(id, !saved) : toggleSaveHere(id));
  const storyRing = useLiveFeed((s) => isLive && !!s.stories?.bubbles.some((b) => b.authorId === post.authorId && !b.seen));
  const hide = useFeed((s) => s.hide);
  const unhide = useFeed((s) => s.unhide);
  const toggleMuteAuthor = useFeed((s) => s.toggleMuteAuthor);
  const deletePost = useFeed((s) => s.deletePost);
  const send = useChats((s) => s.send);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [peek, setPeek] = useState(false);
  const peekAt = useRef(0);
  const [repostedHere, setRepostedHere] = useState(false);
  const reposted = isLive ? !!post.reposted : repostedHere;
  const setReposted = (on: boolean) => (isLive ? void liveFeed.repost(post.id, on) : setRepostedHere(on));
  const [commentsOpen, setCommentsOpen] = useState(false);
  const myComments = useFeed((s) => s.comments[post.id]);
  const commentCount = post.comments + (myComments?.length ?? 0);
  // Your latest comment shows under the post (like Instagram); otherwise the top one.
  const myLatest = myComments?.filter((c) => !c.parentId).at(-1);
  const preview = myLatest ? { authorId: 'me', text: myLatest.text } : post.topComment;
  const previewAuthor = useAuthor(preview?.authorId);
  const [burst, setBurst] = useState(0);
  const announcement = post.kind === 'announcement';
  // Live posts name stores by their database id; useVendor knows both.
  const vendor = useVendor(post.vendorId);

  const likeFromMedia = () => {
    setLiked(true);
    setBurst(Date.now());
    setTimeout(() => setBurst(0), 700);
  };

  /** Long-press, right-click or ⋯ — what Instagram and TikTok offer, minus what doesn't fit an official notice. */
  const menuActions = (): SheetAction[] => {
    const list: SheetAction[] = [
      {
        icon: saved ? 'bookmark' : 'bookmark-outline',
        label: saved ? 'Remove from saved' : 'Save',
        detail: saved ? undefined : 'Find it later under Saved',
        onPress: () => {
          toggleSave(post.id);
          toast(saved ? 'Removed from saved' : 'Saved', '🔖');
        },
      },
      { icon: 'paper-plane-outline', label: 'Send in a chat', onPress: () => later(() => setSharing(true)) },
      {
        icon: 'link-outline',
        label: 'Copy link',
        onPress: () => {
          Clipboard.setStringAsync(postLink(post.id));
          toast('Link copied', '🔗');
        },
      },
    ];
    if (post.promoted) {
      list.push({ icon: 'information-circle-outline', label: 'Why am I seeing this?', onPress: () => toast(`${author.name} promoted this to students at RSU`, '📣') });
    } else if (post.why?.length) {
      const why = post.why.join(' · ');
      list.push({ icon: 'information-circle-outline', label: 'Why am I seeing this?', onPress: () => toast(why, '💡') });
    }
    if (isMine(post)) {
      list.push({
        icon: 'trash-outline',
        label: 'Delete post',
        detail: 'It’s removed from the feed for everyone',
        danger: true,
        confirm: 'Delete this post?',
        onPress: () => {
          if (isLive) void liveFeed.deletePost(post.id).then((ok) => ok && toast('Post deleted', '🗑️'));
          else {
            deletePost(post.id);
            toast('Post deleted', '🗑️');
          }
        },
      });
      return list;
    }
    if (!announcement) {
      list.push({
        icon: 'eye-off-outline',
        label: 'Not interested',
        detail: 'You’ll see fewer posts like this',
        onPress: () => {
          hide(post.id, 'not-interested');
          if (isLive) void liveFeed.hidePost(post.id, true).then((ok) => ok || unhide(post.id));
        },
      });
      list.push({
        icon: 'volume-mute-outline',
        label: `Mute ${author.name}`,
        detail: 'Hide their posts without unfollowing',
        onPress: () => {
          toggleMuteAuthor(post.authorId);
          if (isLive) void liveFeed.mute(post.authorId, true);
          toast(`${author.name} muted`, '🔇', {
            label: 'Undo',
            onPress: () => {
              toggleMuteAuthor(post.authorId);
              if (isLive) void liveFeed.mute(post.authorId, false);
            },
          });
        },
      });
    }
    list.push({ icon: 'flag-outline', label: 'Report', danger: true, onPress: () => later(() => setReporting(true)) });
    return list;
  };
  const openMenu = () => setMenuOpen(true);
  const onPeek = (on: boolean) => {
    if (on) {
      peekAt.current = Date.now();
      setPeek(true);
    }
    // Android can cancel the touch as the preview window opens; don't let that close it straight away.
    else if (Date.now() - peekAt.current > 250) setPeek(false);
  };

  return (
    <>
      <Pressable
        delayLongPress={400}
        onLongPress={() => {
          longPressHaptic();
          openMenu();
        }}
        {...contextMenu(openMenu)}
        accessibilityHint="Long-press to save, share, hide or report"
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
          <Avatar photo={author.avatar} initials={author.initials} size={44} gradient="flame" ring={isLive ? storyRing : hasStory.has(author.id)} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.inline}>
              <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                {author.name}
              </Text>
              <AuthorMark author={author} />
              <Text variant="small" color="textFaint">
                · {post.at != null ? <Ago at={post.at} /> : post.time}
              </Text>
            </View>
            <Text variant="small" color="textMuted" numberOfLines={1}>
              {post.space ? `${author.meta} · in ${post.space}` : `${author.handle} · ${author.meta}`}
            </Text>
          </View>
          {post.trendingRank && <TrendingPill rank={post.trendingRank} compact={!isDesktop} />}
          <Tap onPress={openMenu} hitSlop={10} accessibilityRole="button" accessibilityLabel="More options">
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

        {post.underReview && (
          <View style={styles.inline}>
            <Icon name="shield-checkmark-outline" size={13} tint={t.trust} />
            <Text variant="caption" color="textMuted">
              Under review · only you can see it while campus safety takes a look
            </Text>
          </View>
        )}

        <RichText text={post.text} onTag={onTag} />

        {post.media && <Media post={post} onDoubleTap={likeFromMedia} burst={burst} onPeek={onPeek} />}
        {post.poll && <Poll poll={post.poll} postId={post.id} />}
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
            count={withMine(post.likes, post.liked, liked)}
            label="Like"
            onPress={() => setLiked(!liked)}
          />
          <Action icon="chatbubble-outline" count={commentCount} label="Comment" onPress={() => setCommentsOpen(true)} />
          <Action
            icon="repeat"
            active={reposted}
            count={withMine(post.reposts, post.reposted, reposted)}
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
              toggleSave(post.id);
              if (!saved) toast('Saved — find it under Saved', '🔖');
            }}
          />
          <Action icon="paper-plane-outline" label="Send in a chat" onPress={() => setSharing(true)} />
        </View>

        {preview && (
          <Tap scaleTo={0.99} onPress={() => setCommentsOpen(true)} accessibilityRole="button" accessibilityLabel="Open comments" style={styles.comment}>
            <Avatar photo={previewAuthor.avatar} initials={previewAuthor.initials} size={26} />
            <Text variant="small" style={{ flex: 1 }} numberOfLines={2}>
              <Text variant="smallStrong">{preview.authorId === 'me' ? 'You' : previewAuthor.name} </Text>
              {preview.text}
            </Text>
          </Tap>
        )}
        {commentCount > 1 && (
          <Tap onPress={() => setCommentsOpen(true)} hitSlop={6} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
            <Text variant="small" color="textMuted">
              View all {compact(commentCount)} comments
            </Text>
          </Tap>
        )}
      </Pressable>

      {/* Outside the card: a press inside a Modal still bubbles to the card's Pressable. */}
      <ActionSheet visible={menuOpen} onClose={() => setMenuOpen(false)} header={<PostMenuHeader post={post} />} actions={menuOpen ? menuActions() : []} />
      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        who={author.name}
        target={{ kind: 'post', targetId: post.id, excerpt: `“${snippet(post.text)}”` }}
        onReport={(reason) => {
          hide(post.id, 'reported');
          if (isLive) void liveFeed.report('post', post.id, reason);
          toast('Thanks — campus safety reviews reports within 24 hours', '🛡️');
        }}
      />
      {sharing && (
        <ChatPickerModal
          title="Send to…"
          onClose={() => setSharing(false)}
          onPick={(chatId) => {
            send(chatId, { kind: 'text', text: `${author.name}: “${snippet(post.text)}”\n${postLink(post.id)}` });
            setSharing(false);
            toast('Sent', '📨');
          }}
        />
      )}
      {peek && post.media && <PhotoPeek post={post} onClose={() => setPeek(false)} />}
      {commentsOpen && <CommentsSheet post={post} onClose={() => setCommentsOpen(false)} />}
    </>
  );
}

/** A live post's time ("12m"), kept fresh; sample posts carry their own label. */
function Ago({ at }: { at: number }) {
  const now = useNow(60_000);
  return <>{timeAgo(at, now)}</>;
}

function PostMenuHeader({ post }: { post: Post }) {
  const t = useTheme();
  const author = useAuthor(post.authorId);
  return (
    <View style={[styles.menuHead, { borderBottomColor: t.glassBorder }]}>
      <Avatar photo={author.avatar} initials={author.initials} size={40} gradient="flame" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="title" numberOfLines={1}>
          {author.name}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {snippet(post.text, 60)}
        </Text>
      </View>
      {post.media && <Photo id={post.media.photos[0]} filter={post.media.filter} requestWidth={96} requestHeight={96} width={44} height={44} radius={10} fallbackGradient="ember" />}
    </View>
  );
}

/** Press and hold a photo: it fills the screen until you let go (a tap closes it too). */
function PhotoPeek({ post, onClose }: { post: Post; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const author = useAuthor(post.authorId);
  const media = post.media!;
  const w = Math.min(width - 24, 620);
  const more = media.photos.length - 1 + (media.more ?? 0);
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityLabel="Close preview" style={styles.peek}>
        <Animated.View entering={FadeIn.duration(150)} style={{ width: w, gap: 12 }}>
          <View style={styles.inline}>
            <Avatar photo={author.avatar} initials={author.initials} size={32} gradient="flame" />
            <Text variant="title" numberOfLines={1} style={{ color: '#fff', flexShrink: 1 }}>
              {author.name}
            </Text>
            {more > 0 && (
              <Text variant="small" style={{ color: 'rgba(255,255,255,0.7)', marginLeft: 'auto' }}>
                +{more} more
              </Text>
            )}
          </View>
          <Photo id={media.photos[0]} filter={media.filter} requestWidth={Math.round(w * 2)} requestHeight={Math.round(w * 1.6)} width={w} aspectRatio={5 / 4} radius={radius.xl} fallbackGradient="ember" />
          {!!post.text && (
            <Text numberOfLines={3} style={{ color: 'rgba(255,255,255,0.88)', fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 }}>
              {post.text}
            </Text>
          )}
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.55)', textAlign: 'center' }}>
            Let go or tap to close
          </Text>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

/** What's left of a post you hid or reported: a slim note, with Undo for "Not interested". */
export function HiddenPostCard({ reason, onUndo }: { reason: HiddenReason; onUndo: () => void }) {
  const t = useTheme();
  const reported = reason === 'reported';
  return (
    <View style={[styles.hiddenCard, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={[styles.hiddenIcon, { backgroundColor: t.surfaceAlt }]}>
        <Icon name={reported ? 'shield-checkmark-outline' : 'eye-off-outline'} size={18} color="textMuted" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{reported ? 'Thanks for reporting' : 'Post hidden'}</Text>
        <Text variant="small" color="textMuted">
          {reported ? 'Campus safety reviews reports within 24 hours.' : 'You’ll see fewer posts like this.'}
        </Text>
      </View>
      {!reported && <Button title="Undo" size="sm" variant="secondary" onPress={onUndo} />}
    </View>
  );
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
      <Animated.View key={`${icon}-${active}`} entering={active ? FadeIn.duration(220) : undefined}>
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

/** Detects a double tap without delaying single taps. Press and hold to peek at the photo. */
function DoubleTap({ onDoubleTap, onHold, children }: { onDoubleTap: () => void; onHold: (holding: boolean) => void; children: ReactNode }) {
  const last = useRef(0);
  return (
    <Pressable
      delayLongPress={300}
      onLongPress={() => {
        longPressHaptic();
        onHold(true);
      }}
      onPressOut={() => onHold(false)}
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
    <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(250)} style={styles.burst} pointerEvents="none">
      <Icon name="heart" size={110} tint="#FFFFFF" />
    </Animated.View>
  );
}

function Media({ post, onDoubleTap, burst, onPeek }: { post: Post; onDoubleTap: () => void; burst: number; onPeek: (on: boolean) => void }) {
  const { isDesktop } = useLayout();
  const saver = useSettings((s) => s.dataSaver);
  // Videos open in Trends; when CaChi HQ switches Trends off, the play button goes too.
  const trends = useFeature('trends');
  const media = post.media!;
  const w = isDesktop ? 640 : 420;

  if (media.kind === 'gallery' && media.photos.length > 1) {
    const [a, b, c] = media.photos;
    // Anything not previewed: extra uploads plus albums that say they hold more.
    const hidden = Math.max(0, media.photos.length - 3) + (media.more ?? 0);
    return (
      <DoubleTap onDoubleTap={onDoubleTap} onHold={onPeek}>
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
    <DoubleTap onDoubleTap={onDoubleTap} onHold={onPeek}>
      <Photo id={media.photos[0]} filter={media.filter} requestWidth={w} requestHeight={Math.round(w * 0.8)} aspectRatio={5 / 4} radius={radius.xl} fallbackGradient="ember">
        {media.kind === 'video' && (
          <>
            <LinearGradient colors={['transparent', 'rgba(13,12,29,0.65)']} style={StyleSheet.absoluteFill} />
            <View style={styles.playWrap}>
              {/* Videos play in Trends, full screen. */}
              {trends && (
                <Tap
                  onPress={() => router.push({ pathname: '/trends', params: media.clipId ? { start: media.clipId } : {} })}
                  accessibilityRole="button"
                  accessibilityLabel="Play in Trends"
                  style={styles.play}>
                  <Icon name="play" size={30} tint="#fff" />
                </Tap>
              )}
              {trends && saver && (
                <Text variant="caption" style={{ color: '#fff', marginTop: 8 }}>
                  Data Saver · tap to play
                </Text>
              )}
            </View>
            <View style={styles.videoMeta}>
              {media.duration ? (
                <View style={styles.metaPill}>
                  <Icon name="videocam" size={12} tint="#fff" />
                  <Text variant="caption" style={{ color: '#fff', fontSize: 10 }}>
                    {media.duration}
                  </Text>
                </View>
              ) : null}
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
    w.set(withTiming(pct, { duration: 700 }));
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

function Poll({ poll, postId }: { poll: NonNullable<FeedPost['poll']>; postId: string }) {
  const t = useTheme();
  // Mock keeps your vote here; a live poll carries it (votes are final, as on the server).
  const [voteHere, setVoteHere] = useState<number | null>(null);
  const vote = isLive ? (poll.mine ?? null) : voteHere;
  const setVote = (i: number) => (isLive ? void liveFeed.vote(postId, i) : setVoteHere(i));
  const tally = pollTally(poll.options, poll.mine, vote);
  const total = tally.total;

  return (
    <View style={{ gap: 8 }}>
      {poll.options.map((o, i) => {
        const votes = tally.votes[i];
        const pct = total > 0 ? Math.round((votes / total) * 100) : 0;
        if (vote === null && !poll.closed) {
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
  menuHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  peek: { flex: 1, backgroundColor: 'rgba(13,12,29,0.94)', alignItems: 'center', justifyContent: 'center', padding: 12 },
  hiddenCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth },
  hiddenIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
