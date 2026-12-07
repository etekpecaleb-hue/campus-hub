import * as Clipboard from 'expo-clipboard';
import { useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionSheet, contextMenu, longPressHaptic, type SheetAction } from '@/components/ui/action-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { seedComments } from '@/data/comments';
import { authors } from '@/data/feed';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { isLive } from '@/lib/backend';
import { authorOf, isMine, liveFeed, useAuthor, useLiveComments, withMine, type FeedComment, type FeedPost } from '@/lib/feed';
import { compact, timeAgo } from '@/lib/format';
import { useFeed } from '@/store/feed';
import { useOps } from '@/store/ops';
import { initialsOf, useProfile } from '@/store/profile';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const QUICK = ['❤️', '🙌🏾', '🔥', '👏🏾', '😂', '😍', '😮', '😢'];

/**
 * A post's comments: read, like, reply (one level deep), and write your own — with quick emoji.
 * Long-press a comment to copy it, delete yours or report someone else's. It fills whatever holds
 * it: the sheet below for posts, or the panel beside (or under) a clip, which never covers the video.
 */
export function Comments({ post, onClose, grabber, on = 'post' }: { post: FeedPost; onClose: () => void; grabber?: boolean; on?: 'post' | 'clip' }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const mine = useFeed((s) => s.comments[post.id]);
  const liked = useFeed((s) => s.likedComments);
  const hidden = useFeed((s) => s.hiddenComments);
  const removed = useOps((s) => s.removed);
  const addComment = useFeed((s) => s.addComment);
  const deleteComment = useFeed((s) => s.deleteComment);
  const toggleLike = useFeed((s) => s.toggleCommentLike);
  const hideComment = useFeed((s) => s.hideComment);
  const now = useNow(30_000);
  // Live: the thread comes from the database; mock seeds a few comments from the sample people.
  const [seeded] = useState(() => (isLive ? [] : seedComments(post)));
  const live = useLiveComments(on, isLive ? post.id : null);
  const target = on === 'post' ? { post: post.id } : { clip: post.id };
  const myPhoto = useProfile((s) => s.photo);
  const myInitials = useProfile((s) => initialsOf(s.firstName, s.lastName));
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<FeedComment | null>(null);
  const [menuFor, setMenuFor] = useState<FeedComment | null>(null);
  // The text box, kept in state (not a ref) so menu actions built during render can focus it.
  const [input, setInput] = useState<ComponentRef<typeof TextInput> | null>(null);
  const author = useAuthor(post.authorId);

  const all: FeedComment[] = (isLive ? live.items : [...seeded, ...(mine ?? [])]).filter((c) => !hidden[c.id] && !removed[c.id]);
  const top = all.filter((c) => !c.parentId);
  // Your new comments go first, like Instagram; then everyone else's.
  const ordered = [...top.filter((c) => isMine(c)).reverse(), ...top.filter((c) => !isMine(c))];
  const count = isLive ? post.comments : post.comments + (mine?.length ?? 0);

  const send = () => {
    const value = text.trim();
    if (!value) return;
    const parent = replyTo ? (replyTo.parentId ?? replyTo.id) : undefined;
    if (isLive) void liveFeed.addComment(target, value, parent).then((ok) => ok || setText(value));
    else addComment(post.id, value, parent);
    setText('');
    setReplyTo(null);
  };

  const reply = (c: FeedComment) => {
    setReplyTo(c);
    const handle = authorOf(c.authorId).handle;
    setText(handle ? `${handle} ` : '');
    input?.focus();
  };

  const menuActions = (c: FeedComment): SheetAction[] => {
    const list: SheetAction[] = [
      { icon: 'arrow-undo', label: 'Reply', onPress: () => reply(c) },
      {
        icon: 'copy-outline',
        label: 'Copy',
        onPress: () => {
          Clipboard.setStringAsync(c.text);
          toast('Copied', '📋');
        },
      },
    ];
    if (isMine(c)) {
      list.push({
        icon: 'trash-outline',
        label: 'Delete comment',
        danger: true,
        confirm: 'Delete your comment?',
        onPress: () => (isLive ? void liveFeed.deleteComment(target, c.id) : deleteComment(post.id, c.id)),
      });
    } else {
      list.push({
        icon: 'flag-outline',
        label: 'Report',
        danger: true,
        detail: 'It’s hidden for you while campus safety takes a look',
        onPress: () => {
          hideComment(c.id);
          if (isLive) void liveFeed.reportComment(c.id, 'Reported comment');
          else useOps.getState().report({ kind: 'comment', targetId: c.id, who: authors[c.authorId].name, excerpt: `“${c.text}”`, reason: 'Reported comment' });
          toast('Reported — thanks for keeping campus safe', '🛡️');
        },
      });
    }
    return list;
  };

  const row = (c: FeedComment, isReply = false) => {
    const a = authorOf(c.authorId);
    const on = isLive ? !!c.liked : !!liked[c.id];
    const likes = withMine(c.likes, c.liked, on);
    const open = () => setMenuFor(c);
    return (
      <Pressable
        key={c.id}
        delayLongPress={350}
        onLongPress={() => {
          longPressHaptic();
          open();
        }}
        {...contextMenu(open)}
        style={[styles.row, isReply && styles.reply]}>
        <Avatar photo={a.avatar} initials={a.initials} size={isReply ? 28 : 36} gradient="flame" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="small" color="textMuted">
            <Text variant="smallStrong">{isMine(c) ? 'You' : a.name}</Text>
            {'  '}
            {timeAgo(c.at, now)}
            {c.authorId === post.authorId && !isMine(c) ? ' · Author' : ''}
          </Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: t.text }}>{c.text}</Text>
          <View style={styles.rowActions}>
            <Tap onPress={() => reply(c)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Reply to ${a.name}`}>
              <Text variant="smallStrong" color="textMuted">
                Reply
              </Text>
            </Tap>
            {likes > 0 && (
              <Text variant="small" color="textFaint">
                {compact(likes)} {likes === 1 ? 'like' : 'likes'}
              </Text>
            )}
          </View>
        </View>
        <Tap scaleTo={0.85} onPress={() => (isLive ? void liveFeed.likeComment(c.id, !on) : toggleLike(c.id))} hitSlop={10} accessibilityRole="button" accessibilityLabel={on ? 'Unlike comment' : 'Like comment'} style={styles.heart}>
          <Icon name={on ? 'heart' : 'heart-outline'} size={16} tint={on ? t.danger : t.textFaint} />
        </Tap>
      </Pressable>
    );
  };

  return (
    <>
            <View style={styles.head}>
              {grabber && <View style={[styles.grabber, { backgroundColor: t.border }]} />}
              <View style={styles.titleRow}>
                <Text variant="h3" style={{ flex: 1 }}>
                  Comments {count > 0 ? <Text variant="h3" color="textMuted">{compact(count)}</Text> : null}
                </Text>
                <Tap onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close comments">
                  <Icon name="close" size={22} color="textMuted" />
                </Tap>
              </View>
            </View>

            <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {ordered.length === 0 && isLive && live.list.loading ? (
                <View style={styles.empty}>
                  <Text variant="small" color="textMuted">
                    Loading comments…
                  </Text>
                </View>
              ) : ordered.length === 0 ? (
                <View style={styles.empty}>
                  <Text style={{ fontSize: 34 }}>💬</Text>
                  <Text variant="title">No comments yet</Text>
                  <Text variant="small" color="textMuted">
                    Start the conversation.
                  </Text>
                </View>
              ) : (
                ordered.map((c) => (
                  <View key={c.id}>
                    {row(c)}
                    {all.filter((r) => r.parentId === c.id).map((r) => row(r, true))}
                  </View>
                ))
              )}
              {post.comments > (isLive ? all.length : seeded.length) && (
                <Text variant="small" color="textFaint" style={{ textAlign: 'center', paddingVertical: 10 }}>
                  Showing the top comments
                </Text>
              )}
            </ScrollView>

            <View style={[styles.composer, { borderTopColor: t.glassBorder, paddingBottom: isDesktop ? 14 : Math.max(insets.bottom, 10) }]}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quick} keyboardShouldPersistTaps="always">
                {QUICK.map((e) => (
                  <Tap key={e} scaleTo={0.85} onPress={() => setText((v) => v + e)} accessibilityLabel={`Add ${e}`}>
                    <Text style={{ fontSize: 24 }}>{e}</Text>
                  </Tap>
                ))}
              </ScrollView>
              {replyTo && (
                <View style={[styles.replyBar, { backgroundColor: t.surfaceAlt }]}>
                  <Text variant="small" color="textMuted" style={{ flex: 1 }}>
                    Replying to <Text variant="smallStrong">{isMine(replyTo) ? 'yourself' : authorOf(replyTo.authorId).name}</Text>
                  </Text>
                  <Tap
                    onPress={() => {
                      setReplyTo(null);
                      setText('');
                    }}
                    hitSlop={8}
                    accessibilityLabel="Cancel reply">
                    <Icon name="close" size={16} color="textMuted" />
                  </Tap>
                </View>
              )}
              <View style={styles.inputRow}>
                <Avatar photo={isLive ? myPhoto : authors.me.avatar} initials={isLive ? myInitials : authors.me.initials} size={34} gradient="flame" />
                <TextInput
                  ref={setInput}
                  value={text}
                  onChangeText={setText}
                  onSubmitEditing={send}
                  placeholder={isMine(post) ? 'Add a comment…' : `Add a comment for ${author.name.split(' ')[0]}…`}
                  placeholderTextColor={t.textFaint}
                  returnKeyType="send"
                  style={[styles.input, { color: t.text, backgroundColor: t.surfaceAlt }]}
                />
                <Tap onPress={send} disabled={!text.trim()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Post comment">
                  <Text variant="bodyStrong" style={{ color: text.trim() ? t.primary : t.textFaint }}>
                    Post
                  </Text>
                </Tap>
              </View>
            </View>
      <ActionSheet visible={!!menuFor} onClose={() => setMenuFor(null)} actions={menuFor ? menuActions(menuFor) : []} />
    </>
  );
}

/** Comments on a post, in a sheet over the feed (a centred card on desktop). */
export function CommentsSheet({ post, onClose }: { post: FeedPost; onClose: () => void }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(150)} style={[styles.scrim, { backgroundColor: t.overlay }, isDesktop && styles.scrimDesk]}>
        <Tap style={StyleSheet.absoluteFill} onPress={onClose} scaleTo={1} accessibilityLabel="Close comments" />
        <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={isDesktop ? styles.deskWrap : styles.phoneWrap} pointerEvents="box-none">
          <Animated.View entering={SlideInDown.duration(220)} style={[styles.sheet, isDesktop && styles.sheetDesk]}>
            <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
            <Comments post={post} onClose={onClose} grabber={!isDesktop} />
          </Animated.View>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end' },
  scrimDesk: { justifyContent: 'center', alignItems: 'center' },
  phoneWrap: { flex: 1, justifyContent: 'flex-end' },
  deskWrap: { width: 560, maxWidth: '92%', height: '80%', justifyContent: 'center' },
  sheet: { height: '82%', borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, overflow: 'hidden' },
  sheetDesk: { height: '100%', borderRadius: radius.xxl },
  head: { paddingHorizontal: 16, paddingTop: 10, gap: 8 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingBottom: 6 },
  list: { flex: 1, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 10 },
  reply: { marginLeft: 46 },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 2 },
  heart: { paddingTop: 6, paddingHorizontal: 4 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 48 },
  composer: { gap: 8, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  quick: { gap: 14, paddingHorizontal: 2 },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, minWidth: 0, height: 42, borderRadius: radius.pill, paddingHorizontal: 16, fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
});
