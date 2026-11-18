import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CampusCamera } from '@/components/camera/campus-camera';
import { callFor } from '@/components/call/call-host';
import { ChatAvatar, chatTitle, formatChatTime, messageSummary, StatusTicks } from '@/components/chat/chat-list';
import { ChatPicker } from '@/components/chat/chat-picker';
import { BookCover } from '@/components/library/book-cover';
import { ActionSheet, contextMenu, longPressHaptic, type SheetAction } from '@/components/ui/action-sheet';
import { Button } from '@/components/ui/button';
import { WEB_BLUR } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { CircleButton } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { communityById, firstName, personName } from '@/data/chat';
import { docById, docs } from '@/data/library';
import { photos } from '@/data/photos';
import { vendorById } from '@/data/vendors';
import { useNow } from '@/hooks/use-now';
import { toTrusted, zonedDate } from '@/lib/clock';
import { clockTime } from '@/lib/format';
import { useCall, type CallKind } from '@/store/calls';
import { useChats, useGroupMembers, useGroupSettings, type Message } from '@/store/chats';
import { useOrders } from '@/store/orders';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const EMPTY: Message[] = [];
const REACTIONS = ['❤️', '😂', '🙏🏾', '🔥', '😮', '👍🏾'];
/** Sender name colours in groups — all from the Ember family. */
const SENDER_COLORS = ['#FF5A1F', '#E0245E', '#D97706', '#C2410C', '#BE185D', '#B45309', '#F97316'];

function senderColor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SENDER_COLORS[h % SENDER_COLORS.length];
}

function dayLabel(at: number) {
  const label = formatChatTime(at);
  return label.includes(':') ? 'Today' : label;
}

export function Conversation({ chatId, onBack, onOpenInfo }: { chatId: string; onBack?: () => void; onOpenInfo?: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const chat = useChats((s) => s.chats.find((c) => c.id === chatId));
  const messages = useChats((s) => s.messages[chatId] ?? EMPTY);
  const typing = useChats((s) => s.typing[chatId]);
  const online = useChats((s) => s.online);
  const send = useChats((s) => s.send);
  const markRead = useChats((s) => s.markRead);
  const setOnline = useChats((s) => s.setOnline);
  const react = useChats((s) => s.react);
  const blockedMap = useChats((s) => s.blocked);
  const toggleBlock = useChats((s) => s.toggleBlock);
  const openDm = useChats((s) => s.openDm);
  const startCall = useCall((s) => s.start);
  const groupMembersList = useGroupMembers(chatId);
  const groupRules = useGroupSettings(chatId);
  const starMessage = useChats((s) => s.starMessage);
  const pinMessage = useChats((s) => s.pinMessage);
  const editMessage = useChats((s) => s.editMessage);
  const deleteMessage = useChats((s) => s.deleteMessage);
  const forward = useChats((s) => s.forward);
  const restoreMessage = useChats((s) => s.restoreMessage);
  const now = useNow(30_000);
  const [text, setText] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  // Long-press menu, and what it leads to.
  const [menuFor, setMenuFor] = useState<Message | null>(null);
  const [forwarding, setForwarding] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  // Search inside the chat: matches are highlighted; the arrows step through them, newest first.
  const searchOpen = useChats((s) => s.searching === chatId);
  const setSearching = useChats((s) => s.setSearching);
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null);
  const rowY = useRef<Record<string, number>>({});
  const scrollRef = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    markRead(chatId);
  }, [chatId, messages.length, markRead]);

  const q = searchOpen ? query.trim().toLowerCase() : '';
  const matches = q ? messages.filter((m) => !m.deleted && m.kind !== 'system' && (m.text ?? '').toLowerCase().includes(q)) : [];
  const at = matches.length ? Math.min(pick ?? matches.length - 1, matches.length - 1) : -1;
  const currentMatch = at >= 0 ? matches[at].id : undefined;
  const closeSearch = () => {
    setSearching(null);
    setQuery('');
    setPick(null);
  };

  // Focus the search box once the bar is up (autoFocus gets lost mid-transition).
  useEffect(() => {
    if (!searchOpen) return;
    const timer = setTimeout(() => searchInput.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, [searchOpen]);

  // Bring the current match into view (the DOM on the web, where onLayout misses moves).
  useEffect(() => {
    if (!currentMatch) return;
    if (Platform.OS === 'web') document.getElementById(`msg-${currentMatch}`)?.scrollIntoView({ block: 'center' });
    else scrollRef.current?.scrollTo({ y: Math.max(0, (rowY.current[currentMatch] ?? 0) - 160), animated: true });
  }, [currentMatch]);

  if (!chat) {
    return (
      <View style={[styles.fill, styles.center]}>
        <Text color="textMuted">Chat not found</Text>
      </View>
    );
  }

  const community = chat.communityId ? communityById(chat.communityId) : undefined;
  const isAnnouncements = chat.kind === 'announcement';
  // Announcements are for community admins; a group can be set to admins-only too.
  const amAdmin = isAnnouncements ? !!community?.admins.includes('me') : groupMembersList.some((m) => m.personId === 'me' && m.admin);
  const adminOnly = !amAdmin && (isAnnouncements || (chat.kind === 'group' && groupRules.send === 'admins'));
  const adminToAsk = isAnnouncements ? community?.admins[0] : groupMembersList.find((m) => m.admin)?.personId;
  const call = (kind: CallKind) => {
    if (chat.personId && blockedMap[chat.personId]) return toast(`Unblock ${firstName(chat.personId)} to call`, '🚫');
    startCall(callFor(chat, kind));
  };
  const pending = messages.filter((msg) => msg.status === 'pending').length;
  const subtitle = typing
    ? `${firstName(typing)} is typing…`
    : chat.kind === 'dm'
      ? chat.online
        ? 'online'
        : (chat.lastSeen ?? '')
      : `${chat.members?.toLocaleString()} members${community ? ` · ${community.name}` : ''}`;

  const sendText = () => {
    const value = text.trim();
    if (!value) return;
    if (editing) {
      editMessage(chatId, editing.id, value);
      setEditing(null);
      setText('');
      toast('Message edited', '✏️');
      return;
    }
    send(chatId, { kind: 'text', text: value, replyTo: replyTo ? { from: replyTo.from, text: messageSummary(replyTo) } : undefined });
    setText('');
    setReplyTo(null);
  };

  const readInfo = (m: Message) =>
    chat.kind === 'dm'
      ? m.status === 'read'
        ? `Read · sent ${clockTime(m.at)}`
        : m.status === 'delivered'
          ? `Delivered · sent ${clockTime(m.at)}`
          : 'Sent — not delivered yet'
      : `Read by ${Math.max(1, Math.round((chat.members ?? 10) * 0.4))} of ${chat.members ?? 10} · delivered to everyone`;

  /** What a long-press on a message offers. Deleting for everyone and editing are time-limited, like WhatsApp. */
  const menuActions = (m: Message): SheetAction[] => {
    if (m.deleted) return [{ icon: 'trash-outline', label: 'Delete for me', danger: true, onPress: () => deleteMessage(chatId, m.id, false) }];
    if (m.kind === 'system') return [];
    const mine = m.from === 'me';
    const age = now - toTrusted(m.at);
    const pinned = chat.pinnedMessageId === m.id;
    const list: SheetAction[] = [{ icon: 'arrow-undo', label: 'Reply', onPress: () => setReplyTo(m) }];
    if (m.text) {
      list.push({
        icon: 'copy-outline',
        label: 'Copy',
        onPress: () => {
          Clipboard.setStringAsync(m.text ?? '');
          toast('Copied', '📋');
        },
      });
    }
    list.push({ icon: 'arrow-redo', label: 'Forward', onPress: () => setForwarding(m) });
    list.push({
      icon: pinned ? 'pin' : 'pin-outline',
      label: pinned ? 'Unpin' : 'Pin',
      detail: pinned ? undefined : 'Stays at the top of this chat for everyone',
      onPress: () => {
        pinMessage(chatId, pinned ? undefined : m.id);
        toast(pinned ? 'Unpinned' : 'Pinned to the top of the chat', '📌');
      },
    });
    list.push({ icon: m.starred ? 'star' : 'star-outline', label: m.starred ? 'Unstar' : 'Star', detail: m.starred ? undefined : 'Keep it in Starred messages', onPress: () => starMessage(chatId, m.id) });
    if (mine && m.kind === 'text' && age < 15 * 60_000) {
      list.push({
        icon: 'create-outline',
        label: 'Edit',
        detail: 'You can edit for 15 minutes after sending',
        onPress: () => {
          setEditing(m);
          setReplyTo(null);
          setText(m.text ?? '');
        },
      });
    }
    if (mine) list.push({ icon: 'information-circle-outline', label: 'Info', detail: readInfo(m), onPress: () => toast(readInfo(m), '✓') });
    if (mine && age < 60 * 60_000) {
      list.push({
        icon: 'trash-outline',
        label: 'Delete for everyone',
        detail: 'Everyone in the chat sees “This message was deleted”',
        danger: true,
        confirm: 'Delete for everyone?',
        onPress: () => {
          deleteMessage(chatId, m.id, true);
          toast('Deleted for everyone', '🗑️');
        },
      });
    }
    list.push({
      icon: 'trash-outline',
      label: 'Delete for me',
      danger: true,
      onPress: () => {
        const index = messages.findIndex((x) => x.id === m.id);
        deleteMessage(chatId, m.id, false);
        toast('Deleted for you', '🗑️', { label: 'Undo', onPress: () => restoreMessage(chatId, m, index) });
      },
    });
    if (!mine) list.push({ icon: 'flag-outline', label: 'Report', danger: true, detail: 'Our safety team reviews reports within 24 hours', onPress: () => toast('Reported — thanks for keeping campus safe', '🛡️') });
    return list;
  };
  const pinnedMsg = chat.pinnedMessageId ? messages.find((m) => m.id === chat.pinnedMessageId) : undefined;

  const attach: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'library', label: 'E-Library document', onPress: () => setPickerOpen(true) },
    { icon: 'image', label: 'Photo', onPress: () => send(chatId, { kind: 'image', photo: photos.studying, text: 'Study session at the library 📚' }) },
    { icon: 'bag-handle', label: 'Latest order', onPress: () => send(chatId, { kind: 'order', orderId: 'CH-2291', text: 'Sharing my order' }) },
  ];

  return (
    // Lifts the message box above the phone's keyboard (iPhones would otherwise hide it).
    <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={[styles.fill, { backgroundColor: t.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: onBack ? insets.top + 8 : 12, borderColor: t.border, backgroundColor: t.surface }]}>
        {onBack && <CircleButton icon="chevron-back" label="Back to chats" onPress={onBack} />}
        <Tap
          scaleTo={0.99}
          style={styles.headerInfo}
          accessibilityLabel={chat.kind === 'dm' ? 'Contact info' : 'Group info'}
          onPress={() => (onOpenInfo ? onOpenInfo() : router.push(`/chat-info/${chatId}`))}>
          <ChatAvatar chat={chat} size={42} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="title" numberOfLines={1}>
              {chatTitle(chat)}
              {isAnnouncements ? ' · Announcements' : ''}
            </Text>
            <Text variant="small" numberOfLines={1} style={{ color: typing || chat.online ? t.primary : t.textMuted }}>
              {subtitle}
            </Text>
          </View>
        </Tap>
        {/* Nobody calls an announcements channel; a blocked person can't be called. */}
        {!isAnnouncements && (
          <>
            <Tap onPress={() => call('video')} style={styles.headerBtn} accessibilityLabel="Video call">
              <Icon name="videocam-outline" size={22} />
            </Tap>
            <Tap onPress={() => call('voice')} style={styles.headerBtn} accessibilityLabel="Voice call">
              <Icon name="call-outline" size={20} />
            </Tap>
          </>
        )}
        <Tap
          onPress={() => {
            setOnline(!online);
            toast(online ? 'Offline (prototype) — new messages will wait' : 'Back online — sending queued messages', online ? '📴' : '📶');
          }}
          style={[styles.headerBtn, !online && { backgroundColor: t.warningSoft }]}
          accessibilityLabel="Simulate network">
          <Icon name={online ? 'cloud-done-outline' : 'cloud-offline-outline'} size={20} color={online ? 'textMuted' : 'warning'} />
        </Tap>
      </View>

      {searchOpen && (
        <View style={[styles.searchBar, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Icon name="search" size={16} color="textMuted" />
          <TextInput
            ref={searchInput}
            value={query}
            onChangeText={(v) => {
              setQuery(v);
              setPick(null);
            }}
            placeholder="Search this chat"
            placeholderTextColor={t.textFaint}
            returnKeyType="search"
            style={[styles.searchInput, { color: t.text }]}
          />
          {!!q && (
            <Text variant="small" color="textMuted">
              {matches.length ? `${at + 1} of ${matches.length}` : 'No results'}
            </Text>
          )}
          <Tap onPress={() => setPick(Math.max(0, at - 1))} disabled={at <= 0} hitSlop={6} accessibilityRole="button" accessibilityLabel="Older match">
            <Icon name="chevron-up" size={20} color={at > 0 ? 'text' : 'textFaint'} />
          </Tap>
          <Tap onPress={() => setPick(Math.min(matches.length - 1, at + 1))} disabled={at < 0 || at >= matches.length - 1} hitSlop={6} accessibilityRole="button" accessibilityLabel="Newer match">
            <Icon name="chevron-down" size={20} color={at >= 0 && at < matches.length - 1 ? 'text' : 'textFaint'} />
          </Tap>
          <Tap onPress={closeSearch} hitSlop={6} accessibilityRole="button" accessibilityLabel="Close search">
            <Text variant="smallStrong" color="primary">
              Done
            </Text>
          </Tap>
        </View>
      )}

      {!online && (
        <Animated.View entering={FadeInDown} style={[styles.offline, { backgroundColor: t.warningSoft }]}>
          <Icon name="cloud-offline" size={16} color="warning" />
          <Text variant="small" style={{ flex: 1 }}>
            You’re offline. {pending ? `${pending} message${pending > 1 ? 's' : ''} will send` : 'Messages will send'} as soon as you’re back.
          </Text>
          <Tap onPress={() => setOnline(true)}>
            <Text variant="smallStrong" color="warning">
              Go online
            </Text>
          </Tap>
        </Animated.View>
      )}

      {pinnedMsg && (
        <View style={[styles.pinned, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Icon name="pin" size={15} color="primary" />
          <View style={{ flex: 1 }}>
            <Text variant="caption" color="primary" style={{ fontSize: 10 }}>
              Pinned
            </Text>
            <Text variant="small" numberOfLines={1}>
              {messageSummary(pinnedMsg)}
            </Text>
          </View>
          <Tap onPress={() => pinMessage(chatId, undefined)} accessibilityLabel="Unpin" hitSlop={8}>
            <Icon name="close" size={16} color="textMuted" />
          </Tap>
        </View>
      )}

      {/* Messages */}
      <View style={styles.fill}>
        <Stripes color={t.primary} spacing={22} thickness={1} style={{ opacity: 0.05 }} />
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.messages}
          onContentSizeChange={() => !searchOpen && scrollRef.current?.scrollToEnd({ animated: true })}
          showsVerticalScrollIndicator={false}>
          {messages.map((msg, i) => {
            const prev = messages[i - 1];
            const showDay = !prev || zonedDate(toTrusted(prev.at)).toDateString() !== zonedDate(toTrusted(msg.at)).toDateString();
            const mine = msg.from === 'me';
            const showSender = chat.kind !== 'dm' && !mine && msg.from !== 'system' && prev?.from !== msg.from;
            return (
              <View
                key={msg.id}
                nativeID={`msg-${msg.id}`}
                onLayout={(e) => {
                  rowY.current[msg.id] = e.nativeEvent.layout.y;
                }}>
                {showDay && (
                  <View style={[styles.dayPill, { backgroundColor: t.surface, borderColor: t.border }]}>
                    <Text variant="caption" color="textMuted" style={{ fontSize: 10 }}>
                      {dayLabel(msg.at)}
                    </Text>
                  </View>
                )}
                {msg.kind === 'system' ? (
                  <View style={[styles.system, { backgroundColor: t.primarySoft }]}>
                    <Text variant="small" color="primary" center style={{ fontSize: 12 }}>
                      {msg.text}
                    </Text>
                  </View>
                ) : (
                  <Bubble
                    msg={msg}
                    mine={mine}
                    showSender={showSender}
                    query={q}
                    current={msg.id === currentMatch}
                    onLongPress={() => setMenuFor(msg)}
                    onDoubleTap={() => !msg.deleted && react(chatId, msg.id, '❤️')}
                  />
                )}
              </View>
            );
          })}
          {typing && <TypingBubble />}
        </ScrollView>
      </View>

      {/* Composer */}
      {chat.personId && blockedMap[chat.personId] ? (
        <View style={[styles.adminOnly, { borderColor: t.border, backgroundColor: t.surface, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Icon name="ban-outline" size={16} color="danger" />
          <Text variant="small" color="textMuted" style={{ flex: 1 }}>
            You blocked {firstName(chat.personId)}. They can’t message you.
          </Text>
          <Tap onPress={() => toggleBlock(chat.personId!)}>
            <Text variant="smallStrong" color="primary">
              Unblock
            </Text>
          </Tap>
        </View>
      ) : chat.left ? (
        <View style={[styles.adminOnly, { borderColor: t.border, backgroundColor: t.surface, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Icon name="exit-outline" size={16} color="textMuted" />
          <Text variant="small" color="textMuted" style={{ flex: 1 }}>
            You left this group, so you can’t send messages here.
          </Text>
        </View>
      ) : adminOnly ? (
        <View style={[styles.adminOnly, { borderColor: t.border, backgroundColor: t.surface, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Icon name={isAnnouncements ? 'megaphone-outline' : 'shield-checkmark-outline'} size={16} color="textMuted" />
          <Text variant="small" color="textMuted" style={{ flex: 1 }}>
            {isAnnouncements ? 'Only community admins can post in Announcements.' : 'Only admins can send messages in this group.'}
          </Text>
          <Tap
            onPress={() => {
              if (adminToAsk) router.push(`/chat/${openDm(adminToAsk)}`);
            }}
            accessibilityRole="button">
            <Text variant="smallStrong" color="primary">
              Message admins
            </Text>
          </Tap>
        </View>
      ) : (
        <View style={[styles.composerWrap, { borderColor: t.border, backgroundColor: t.surface, paddingBottom: Math.max(insets.bottom, 10) }]}>
          {editing && (
            <Animated.View entering={FadeInUp} style={[styles.replyBar, { backgroundColor: t.surfaceAlt, borderLeftColor: t.warning }]}>
              <View style={{ flex: 1 }}>
                <Text variant="smallStrong" color="warning">
                  Editing message
                </Text>
                <Text variant="small" color="textMuted" numberOfLines={1}>
                  {editing.text}
                </Text>
              </View>
              <Tap
                onPress={() => {
                  setEditing(null);
                  setText('');
                }}
                accessibilityLabel="Cancel edit">
                <Icon name="close" size={18} color="textMuted" />
              </Tap>
            </Animated.View>
          )}
          {replyTo && (
            <Animated.View entering={FadeInUp} style={[styles.replyBar, { backgroundColor: t.surfaceAlt, borderLeftColor: t.primary }]}>
              <View style={{ flex: 1 }}>
                <Text variant="smallStrong" color="primary">
                  Replying to {replyTo.from === 'me' ? 'yourself' : firstName(replyTo.from)}
                </Text>
                <Text variant="small" color="textMuted" numberOfLines={1}>
                  {messageSummary(replyTo)}
                </Text>
              </View>
              <Tap onPress={() => setReplyTo(null)} accessibilityLabel="Cancel reply">
                <Icon name="close" size={18} color="textMuted" />
              </Tap>
            </Animated.View>
          )}
          {attachOpen && (
            <Animated.View entering={FadeInUp.duration(180)} style={[styles.attachMenu, WEB_BLUR, { backgroundColor: t.glassThick, borderColor: t.glassBorder, shadowColor: t.shadow }]}>
              {attach.map((a) => (
                <Tap
                  key={a.label}
                  onPress={() => {
                    setAttachOpen(false);
                    a.onPress();
                  }}
                  style={styles.attachItem}>
                  <View style={[styles.attachIcon, { backgroundColor: t.primarySoft }]}>
                    <Icon name={a.icon} size={18} color="primary" />
                  </View>
                  <Text variant="bodyStrong">{a.label}</Text>
                </Tap>
              ))}
            </Animated.View>
          )}
          <View style={styles.composer}>
            <Tap
              haptic
              onPress={() => setAttachOpen(!attachOpen)}
              accessibilityLabel="Attach"
              style={[styles.roundBtn, { backgroundColor: attachOpen ? t.primarySoft : t.surfaceAlt }]}>
              <Icon name={attachOpen ? 'close' : 'add'} size={22} color={attachOpen ? 'primary' : 'text'} />
            </Tap>
            <View style={[styles.inputPill, { backgroundColor: t.surfaceAlt }]}>
              <Tap onPress={() => setText((v) => `${v}😂`)} accessibilityLabel="Emoji">
                <Icon name="happy-outline" size={21} color="textMuted" />
              </Tap>
              <TextInput
                value={text}
                onChangeText={setText}
                onSubmitEditing={sendText}
                blurOnSubmit={false}
                placeholder={online ? 'Message' : 'Message (will send when online)'}
                placeholderTextColor={t.textFaint}
                style={[styles.input, { color: t.text }]}
              />
              <Tap onPress={() => setCameraOpen(true)} accessibilityLabel="Camera">
                <Icon name="camera-outline" size={21} color="textMuted" />
              </Tap>
            </View>
            <Tap
              haptic
              scaleTo={0.9}
              onPress={() => {
                if (text.trim()) sendText();
                else {
                  send(chatId, { kind: 'voice', duration: '0:07' });
                  toast('Voice note sent — compressed to ~20 KB', '🎤');
                }
              }}
              accessibilityLabel={text.trim() ? 'Send' : 'Record voice note'}
              style={styles.sendBtn}>
              <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <Icon name={text.trim() ? 'send' : 'mic'} size={20} tint="#fff" />
            </Tap>
          </View>
        </View>
      )}

      {pickerOpen && (
        <DocPicker
          onClose={() => setPickerOpen(false)}
          onPick={(docId) => {
            send(chatId, { kind: 'doc', docId });
            setPickerOpen(false);
          }}
        />
      )}

      <ActionSheet
        visible={!!menuFor}
        onClose={() => setMenuFor(null)}
        actions={menuFor ? menuActions(menuFor) : []}
        header={
          menuFor && !menuFor.deleted ? (
            <View style={{ gap: 8 }}>
              <View style={styles.reactRow}>
                {REACTIONS.map((e) => (
                  <Tap
                    key={e}
                    scaleTo={0.85}
                    onPress={() => {
                      react(chatId, menuFor.id, e);
                      setMenuFor(null);
                    }}
                    accessibilityLabel={`React ${e}`}>
                    <Text style={{ fontSize: 28 }}>{e}</Text>
                  </Tap>
                ))}
              </View>
              <Text variant="small" color="textMuted" numberOfLines={2}>
                {menuFor.from === 'me' ? 'You' : personName(menuFor.from)}: {messageSummary(menuFor)}
              </Text>
            </View>
          ) : undefined
        }
      />
      {forwarding && (
        <ChatPicker
          title="Forward to…"
          onClose={() => setForwarding(null)}
          onPick={(to) => {
            forward(chatId, forwarding.id, to);
            setForwarding(null);
            toast('Forwarded', '↪️');
          }}
        />
      )}
      <CampusCamera
        visible={cameraOpen}
        purpose="chat"
        onClose={() => setCameraOpen(false)}
        onDone={(capture) => {
          setCameraOpen(false);
          const stickers = capture.stickers.map((s) => s.label).join('  ');
          send(chatId, { kind: 'image', photo: capture.uri, filter: capture.filter, text: [capture.caption, stickers].filter(Boolean).join('  ') || undefined });
        }}
      />
    </KeyboardAvoidingView>
  );
}

function Bubble({
  msg,
  mine,
  showSender,
  query,
  current,
  onLongPress,
  onDoubleTap,
}: {
  msg: Message;
  mine: boolean;
  showSender: boolean;
  /** In-chat search: matching words are highlighted; `current` is the match the arrows are on. */
  query?: string;
  current?: boolean;
  onLongPress: () => void;
  onDoubleTap: () => void;
}) {
  const t = useTheme();
  const fg = mine ? '#fff' : t.text;
  const meta = mine ? 'rgba(255,255,255,0.78)' : t.textFaint;
  const lastTap = useRef(0);

  return (
    <View style={[styles.bubbleRow, mine ? styles.rowMine : styles.rowTheirs]}>
      <Pressable
        delayLongPress={350}
        onLongPress={() => {
          longPressHaptic();
          onLongPress();
        }}
        {...contextMenu(onLongPress)}
        onPress={() => {
          // Double-tap = ❤️, like Instagram.
          const at = Date.now();
          if (at - lastTap.current < 300) onDoubleTap();
          lastTap.current = at;
        }}
        accessibilityHint="Long-press for reactions and more"
        style={{ maxWidth: '82%' }}>
        <Animated.View
          entering={mine ? FadeInUp.duration(200) : FadeIn.duration(200)}
          style={[
            styles.bubble,
            mine && !msg.deleted ? [styles.mine, { backgroundColor: t.primary }] : [styles.theirs, { backgroundColor: t.surface, borderColor: t.border }],
            current && { borderWidth: 2, borderColor: t.warning },
          ]}>
          {showSender && (
            <Text variant="smallStrong" style={{ color: senderColor(msg.from), fontSize: 12 }}>
              {personName(msg.from)}
            </Text>
          )}
          {msg.deleted ? (
            <View style={styles.inline}>
              <Icon name="ban-outline" size={14} color="textFaint" />
              <Text style={{ color: t.textMuted, fontFamily: fonts.medium, fontSize: 14, fontStyle: 'italic' }}>
                {mine ? 'You deleted this message' : 'This message was deleted'}
              </Text>
            </View>
          ) : (
            <>
              {msg.forwarded && (
                <View style={styles.inline}>
                  <Icon name="arrow-redo" size={12} tint={meta} />
                  <Text style={{ color: meta, fontFamily: fonts.medium, fontSize: 11, fontStyle: 'italic' }}>Forwarded</Text>
                </View>
              )}
              {msg.replyTo && (
                <View style={[styles.quote, { backgroundColor: mine ? 'rgba(255,255,255,0.16)' : t.surfaceAlt, borderLeftColor: mine ? '#fff' : t.primary }]}>
                  <Text variant="smallStrong" style={{ color: mine ? '#fff' : t.primary, fontSize: 12 }}>
                    {msg.replyTo.from === 'me' ? 'You' : personName(msg.replyTo.from)}
                  </Text>
                  <Text variant="small" numberOfLines={2} style={{ color: mine ? 'rgba(255,255,255,0.85)' : t.textMuted, fontSize: 12 }}>
                    {msg.replyTo.text}
                  </Text>
                </View>
              )}
              {msg.kind === 'image' && msg.photo && <Photo id={msg.photo} filter={msg.filter} requestWidth={260} requestHeight={190} width={250} height={180} radius={14} fallbackGradient="ember" />}
              {msg.kind === 'voice' && <VoiceNote mine={mine} duration={msg.duration ?? '0:10'} />}
              {msg.kind === 'doc' && msg.docId && <DocAttachment docId={msg.docId} mine={mine} />}
              {msg.kind === 'order' && msg.orderId && <OrderAttachment orderId={msg.orderId} mine={mine} />}
              {!!msg.text && (
                <Text style={{ color: fg, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 }}>
                  <Highlighted text={msg.text} query={query} />
                </Text>
              )}
            </>
          )}
          <View style={styles.meta}>
            {msg.starred && <Icon name="star" size={11} tint={mine ? '#fff' : t.warning} />}
            {msg.edited && !msg.deleted && <Text style={{ color: meta, fontFamily: fonts.medium, fontSize: 11 }}>edited</Text>}
            <Text style={{ color: mine && !msg.deleted ? meta : t.textFaint, fontFamily: fonts.medium, fontSize: 11 }}>{clockTime(msg.at)}</Text>
            {mine && !msg.deleted && <StatusTicks status={msg.status} color="rgba(255,255,255,0.9)" />}
          </View>
        </Animated.View>
      </Pressable>
      {!!msg.reactions?.length && !msg.deleted && (
        <View style={[styles.reactions, { backgroundColor: t.surface, borderColor: t.border }, mine ? { alignSelf: 'flex-end', marginRight: 10 } : { marginLeft: 10 }]}>
          <Text style={{ fontSize: 13 }}>{msg.reactions.join(' ')}</Text>
        </View>
      )}
    </View>
  );
}


function VoiceNote({ mine, duration }: { mine: boolean; duration: string }) {
  const t = useTheme();
  const [playing, setPlaying] = useState(false);
  const p = useSharedValue(0);
  const bars = Array.from({ length: 26 }, (_, i) => 6 + Math.abs(Math.sin(i * 1.7) * 18));
  const fill = useAnimatedStyle(() => ({ width: `${p.value * 100}%` }));
  const color = mine ? '#fff' : t.primary;
  return (
    <View style={styles.voice}>
      <Tap
        scaleTo={0.85}
        onPress={() => {
          setPlaying(true);
          p.set(0);
          p.set(withTiming(1, { duration: 3000 }));
          setTimeout(() => setPlaying(false), 3000);
        }}
        style={[styles.play, { backgroundColor: mine ? 'rgba(255,255,255,0.22)' : t.primarySoft }]}
        accessibilityLabel="Play voice note">
        <Icon name={playing ? 'pause' : 'play'} size={18} tint={color} />
      </Tap>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.wave}>
          {bars.map((h, i) => (
            <View key={i} style={{ width: 3, height: h, borderRadius: 2, backgroundColor: mine ? 'rgba(255,255,255,0.55)' : t.border }} />
          ))}
          <Animated.View style={[styles.waveFill, fill]} pointerEvents="none">
            <View style={styles.wave}>
              {bars.map((h, i) => (
                <View key={i} style={{ width: 3, height: h, borderRadius: 2, backgroundColor: color }} />
              ))}
            </View>
          </Animated.View>
        </View>
        <Text style={{ color: mine ? 'rgba(255,255,255,0.85)' : t.textMuted, fontFamily: fonts.semibold, fontSize: 11 }}>{duration}</Text>
      </View>
    </View>
  );
}

function DocAttachment({ docId, mine }: { docId: string; mine: boolean }) {
  const t = useTheme();
  const doc = docById(docId);
  if (!doc) return null;
  return (
    <Tap scaleTo={0.98} onPress={() => router.push(`/library/${doc.id}`)} style={[styles.attachCard, { backgroundColor: mine ? 'rgba(255,255,255,0.16)' : t.surfaceAlt }]}>
      <BookCover doc={doc} width={46} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="smallStrong" numberOfLines={2} style={{ color: mine ? '#fff' : t.text }}>
          {doc.title}
        </Text>
        <Text variant="small" style={{ color: mine ? 'rgba(255,255,255,0.8)' : t.textMuted, fontSize: 12 }}>
          PDF · {doc.pages} pages · {doc.sizeMB} MB
        </Text>
        <Text variant="smallStrong" style={{ color: mine ? '#fff' : t.primary, fontSize: 12 }}>
          Open in E-Library →
        </Text>
      </View>
    </Tap>
  );
}

function OrderAttachment({ orderId, mine }: { orderId: string; mine: boolean }) {
  const t = useTheme();
  const order = useOrders((s) => s.orders.find((o) => o.id === orderId));
  const vendor = order ? vendorById(order.vendorId) : undefined;
  if (!order || !vendor) return null;
  return (
    <Tap scaleTo={0.98} onPress={() => router.push(`/order/${order.id}`)} style={[styles.attachCard, { backgroundColor: mine ? 'rgba(255,255,255,0.16)' : t.surfaceAlt }]}>
      <Photo id={vendor.cover} requestWidth={48} requestHeight={48} width={46} height={46} radius={12} fallbackEmoji={vendor.emoji} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="smallStrong" style={{ color: mine ? '#fff' : t.text }}>
          Order {order.id} · {vendor.name}
        </Text>
        <Text variant="small" style={{ color: mine ? 'rgba(255,255,255,0.8)' : t.textMuted, fontSize: 12 }}>
          {order.lines.map((l) => l.name).join(', ')}
        </Text>
        <Text variant="smallStrong" style={{ color: mine ? '#fff' : t.primary, fontSize: 12 }}>
          View order →
        </Text>
      </View>
    </Tap>
  );
}

/** The search words picked out inside a message. */
function Highlighted({ text, query }: { text: string; query?: string }) {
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

function TypingBubble() {
  const t = useTheme();
  return (
    <Animated.View entering={FadeIn} style={[styles.bubble, styles.theirs, styles.typing, { backgroundColor: t.surface, borderColor: t.border }]}>
      {[0, 1, 2].map((i) => (
        <Dot key={i} delay={i * 160} />
      ))}
    </Animated.View>
  );
}

function Dot({ delay }: { delay: number }) {
  const t = useTheme();
  const o = useSharedValue(0.3);
  useEffect(() => {
    const timer = setTimeout(() => {
      o.set(withRepeat(withSequence(withTiming(1, { duration: 380 }), withTiming(0.3, { duration: 380 })), -1));
    }, delay);
    return () => clearTimeout(timer);
  }, [delay, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ translateY: (1 - o.value) * 2 }] }));
  return <Animated.View style={[{ width: 7, height: 7, borderRadius: 4, backgroundColor: t.primary }, style]} />;
}

/** Pick a document from the E-Library to send into the chat. */
function DocPicker({ onPick, onClose }: { onPick: (docId: string) => void; onClose: () => void }) {
  const t = useTheme();
  return (
    <Animated.View entering={FadeIn.duration(150)} style={[StyleSheet.absoluteFill, styles.pickerWrap, { backgroundColor: t.overlay }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View entering={FadeInUp.duration(220)} style={[styles.picker, { backgroundColor: t.surface }]}>
        <View style={styles.pickerHead}>
          <Text variant="h3" style={{ flex: 1 }}>
            Share from E-Library
          </Text>
          <Tap onPress={onClose} accessibilityLabel="Close">
            <Icon name="close" size={22} color="textMuted" />
          </Tap>
        </View>
        <ScrollView contentContainerStyle={{ gap: 6, paddingBottom: 12 }}>
          {docs.map((d) => (
            <Tap key={d.id} scaleTo={0.99} onPress={() => onPick(d.id)} style={styles.pickRow}>
              <BookCover doc={d} width={40} />
              <View style={{ flex: 1 }}>
                <Text variant="smallStrong" numberOfLines={1}>
                  {d.title}
                </Text>
                <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                  {d.course} · {d.type} · {d.sizeMB} MB
                </Text>
              </View>
              <Icon name="send" size={16} color="primary" />
            </Tap>
          ))}
        </ScrollView>
        <Button title="Cancel" variant="secondary" full onPress={onClose} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  headerInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  headerBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10 },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  searchInput: { flex: 1, minWidth: 0, height: 36, fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
  hit: { backgroundColor: 'rgba(255,212,0,0.6)', color: '#0D0C1D', borderRadius: 3 },
  messages: { padding: 14, gap: 4, paddingBottom: 20 },
  dayPill: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, marginVertical: 10 },
  system: { alignSelf: 'center', maxWidth: '85%', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md, marginVertical: 6 },
  bubbleRow: { marginVertical: 2 },
  rowMine: { alignItems: 'flex-end' },
  rowTheirs: { alignItems: 'flex-start' },
  bubble: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6, gap: 6, borderRadius: 18 },
  mine: { borderBottomRightRadius: 6 },
  theirs: { borderBottomLeftRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  quote: { borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  reactions: { marginTop: -6, paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  reactRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6 },
  pinned: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  typing: { flexDirection: 'row', gap: 5, paddingVertical: 12, alignSelf: 'flex-start', marginTop: 4 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 10, width: 230 },
  play: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2.5, height: 26 },
  waveFill: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  attachCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 14, width: 260 },
  adminOnly: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  composerWrap: { paddingHorizontal: 10, paddingTop: 8, gap: 8, borderTopWidth: StyleSheet.hairlineWidth },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, borderLeftWidth: 3 },
  attachMenu: {
    position: 'absolute',
    left: 10,
    bottom: 70,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
    gap: 2,
    zIndex: 10,
    shadowOpacity: 1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  attachItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 8, borderRadius: radius.md },
  attachIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roundBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  inputPill: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, borderRadius: radius.pill, paddingHorizontal: 14 },
  input: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
  sendBtn: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pickerWrap: { justifyContent: 'flex-end', alignItems: 'center', zIndex: 40 },
  picker: { width: '100%', maxWidth: 560, maxHeight: '75%', borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: 18, gap: 10 },
  pickerHead: { flexDirection: 'row', alignItems: 'center' },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 6, borderRadius: radius.md },
});
