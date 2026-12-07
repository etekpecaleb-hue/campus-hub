import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CampusCamera } from '@/components/camera/campus-camera';
import { callFor } from '@/components/call/call-host';
import { ChatAvatar, chatTitle, formatChatTime, messageSummary, presenceLine, StatusTicks } from '@/components/chat/chat-list';
import { ChatPicker } from '@/components/chat/chat-picker';
import { FileCard, formatBytes, LinkPreview, LocationCard, MediaGate, openFile, photoKB, PollCard, RichText, ScamWarning } from '@/components/chat/message-parts';
import { LocationPicker, MessageInfoSheet, PollComposer, PollVotesSheet } from '@/components/chat/message-sheets';
import { DirectionsSheet } from '@/components/events/directions-sheet';
import { BookCover } from '@/components/library/book-cover';
import { ActionSheet, contextMenu, longPressHaptic, type SheetAction } from '@/components/ui/action-sheet';
import { AuthorMark, authorMarkLabel } from '@/components/ui/author-mark';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { WEB_BLUR } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { CircleButton } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { placeById } from '@/data/campus';
import { communityById, firstName, groupsInCommon, inContacts, people, peopleYouMayKnow, personName, unverifiedPeople } from '@/data/chat';
import { docById, docs } from '@/data/library';
import { vendorById } from '@/data/vendors';
import { useNow } from '@/hooks/use-now';
import { useOnChange } from '@/hooks/use-on-change';
import { isLive } from '@/lib/backend/config';
import { ChatError, chatMessage, chatTyping, reportChatMessage, reportChatPerson, useChatView } from '@/lib/chat';
import { toTrusted, zonedDate } from '@/lib/clock';
import { clockTime } from '@/lib/format';
import { findLinks, insertMention, mentionQuery, mentionsIn } from '@/lib/message-text';
import { scamRisk, type Risk } from '@/lib/safety';
import { useCall, type CallKind } from '@/store/calls';
import { useOps } from '@/store/ops';
import { chatOnServer, useChats, useGroupMembers, useGroupSettings, type Chat, type Message } from '@/store/chats';
import { useOrders } from '@/store/orders';
import { seesLastSeen, seesOnline, usePrivacy } from '@/store/privacy';
import { useProfile } from '@/store/profile';
import { useSettings } from '@/store/settings';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const EMPTY: Message[] = [];
const REACTIONS = ['❤️', '😂', '🙏🏾', '🔥', '😮', '👍🏾'];
/** Sender name colours in groups — all from the Ember family. */
const SENDER_COLORS = ['#067C35', '#2E1F73', '#192F59', '#0E7C66', '#5B3FB8', '#B8860B', '#1F6FB2'];
/** Bigger files belong in the E-Library, which compresses and caches them. */
const MAX_FILE_MB = 100;

function senderColor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SENDER_COLORS[h % SENDER_COLORS.length];
}

function dayLabel(at: number) {
  const label = formatChatTime(at);
  return label.includes(':') ? 'Today' : label;
}

/** Scam check for messages from people who aren't official accounts and aren't in your contacts. */
/** Live: a report goes to the campus moderators; if it can't be sent, say so. */
function sendReport(work: Promise<unknown>) {
  void work.catch((e) => toast(e instanceof ChatError ? chatMessage(e.code) : 'Couldn’t send the report — try again', '⚠️'));
}

function riskOf(m: Message): Risk | null {
  if (m.from === 'me' || m.kind === 'system' || m.deleted) return null;
  if (people[m.from]?.badge === 'official' || inContacts(m.from)) return null;
  return scamRisk(m.text);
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
  const votePoll = useChats((s) => s.votePoll);
  const stopLiveLocation = useChats((s) => s.stopLiveLocation);
  const downloaded = useChats((s) => s.downloaded);
  const download = useChats((s) => s.download);
  const acceptRequest = useChats((s) => s.acceptRequest);
  const deleteChat = useChats((s) => s.deleteChat);
  const restoreChat = useChats((s) => s.restoreChat);
  const dataSaver = useSettings((s) => s.dataSaver);
  const readReceipts = usePrivacy((s) => s.readReceipts);
  const canSeeOnline = usePrivacy(seesOnline);
  const canSeeLastSeen = usePrivacy(seesLastSeen);
  const myName = useProfile((s) => s.firstName);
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
  // Select mode: several messages at once — star, copy, forward or delete them together.
  const [selecting, setSelecting] = useState<string[] | null>(null);
  const [bulk, setBulk] = useState<'forward' | 'delete' | null>(null);
  // Sheets opened from a message (kept as ids, so they follow live changes like new votes).
  const [infoFor, setInfoFor] = useState<string | null>(null);
  const [votesFor, setVotesFor] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'poll' | 'location' | 'block' | null>(null);
  const [directions, setDirections] = useState<{ venue: string; placeId: string } | null>(null);
  // A message you jumped to (from the pinned bar or a quoted reply) glows for a moment.
  const [flashId, setFlashId] = useState<string | null>(null);
  // Search inside the chat: matches are highlighted; the arrows step through them, newest first.
  const searchOpen = useChats((s) => s.searching === chatId);
  const setSearching = useChats((s) => s.setSearching);
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null);
  const rowY = useRef<Record<string, number>>({});
  const scrollRef = useRef<ScrollViewInstance>(null);
  // What the list showed last, so it only jumps to the bottom for new messages — not votes or downloads.
  const seen = useRef<{ chatId: string; count: number; typing: boolean } | null>(null);
  // Live: older messages arriving at the top keep your place (no jump to the bottom).
  const keepPlace = useRef(false);

  useEffect(() => {
    markRead(chatId);
  }, [chatId, messages.length, markRead]);
  // Live: this conversation is on screen (history, members, ticks; no alerts while you look). Mock: nothing.
  useChatView(chatId);
  const older = useChats((s) => s.history[chatId]);
  const loadOlder = useChats((s) => s.loadOlder);

  // Another chat (desktop keeps this screen mounted): drop the selection.
  useOnChange(chatId, () => {
    setSelecting(null);
    setBulk(null);
  });

  useEffect(() => {
    if (!flashId) return;
    const timer = setTimeout(() => setFlashId(null), 1600);
    return () => clearTimeout(timer);
  }, [flashId]);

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
  const person = chat.personId ? people[chat.personId] : undefined;
  const first = chat.personId ? firstName(chat.personId) : '';
  const isAnnouncements = chat.kind === 'announcement';
  // Announcements are for community admins; a group can be set to admins-only too.
  // Live: moderators may post in announcement channels and admins-only groups too (chat_can_post).
  const amAdmin =
    (isAnnouncements ? !!community?.admins.includes('me') : groupMembersList.some((m) => m.personId === 'me' && m.admin)) ||
    (isLive && groupMembersList.some((m) => m.personId === 'me' && (m.admin || m.role === 'moderator')));
  const adminOnly = !amAdmin && (isAnnouncements || (chat.kind === 'group' && groupRules.send === 'admins'));
  const adminToAsk = isAnnouncements ? community?.admins[0] : groupMembersList.find((m) => m.admin)?.personId;
  const call = (kind: CallKind) => {
    if (chat.personId && blockedMap[chat.personId]) return toast(`Unblock ${first} to call`, '🚫');
    if (chat.request) return toast(`Accept ${first}’s request first`, '✋🏾');
    startCall(callFor(chat, kind));
  };
  const pending = messages.filter((msg) => msg.status === 'pending').length;
  const subtitle = typing
    ? `${firstName(typing)} is typing…`
    : chat.kind === 'dm'
      ? presenceLine(chat, canSeeOnline, canSeeLastSeen)
      : `${chat.members?.toLocaleString()} members${community ? ` · ${community.name}` : ''}`;

  // @mentions: group members by first name; suggestions show while you type "@…".
  const mentionable = chat.kind === 'group' ? groupMembersList.filter((m) => m.personId !== 'me').map((m) => ({ personId: m.personId, name: firstName(m.personId) })) : [];
  const typed = mentionable.length ? mentionQuery(text) : null;
  const suggestions = typed === null ? [] : mentionable.filter((p) => personName(p.personId).toLowerCase().includes(typed.toLowerCase())).slice(0, 5);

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
    const mentions = mentionsIn(value, mentionable);
    send(chatId, {
      kind: 'text',
      text: value,
      mentions: mentions.length ? mentions : undefined,
      replyTo: replyTo ? { id: replyTo.id, from: replyTo.from, text: messageSummary(replyTo) } : undefined,
    });
    setText('');
    setReplyTo(null);
  };

  /** Scrolls to a message and makes it glow, like tapping a pinned message or a quote on WhatsApp. */
  const jumpTo = (id: string) => {
    if (!messages.some((m) => m.id === id)) {
      toast('That message isn’t in this chat anymore', '🔎');
      return;
    }
    if (Platform.OS === 'web') document.getElementById(`msg-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    else scrollRef.current?.scrollTo({ y: Math.max(0, (rowY.current[id] ?? 0) - 160), animated: true });
    setFlashId(id);
  };

  const statusLabel = (m: Message) =>
    m.status === 'pending' ? 'Waiting for network' : m.status === 'sent' ? 'Sent' : m.status === 'read' && (chat.kind !== 'dm' || readReceipts) ? 'Read' : 'Delivered';

  /** What a long-press on a message offers. Deleting for everyone and editing are time-limited, like WhatsApp. */
  const menuActions = (m: Message): SheetAction[] => {
    if (m.deleted) return [{ icon: 'trash-outline', label: 'Delete for me', danger: true, onPress: () => deleteMessage(chatId, m.id, false) }];
    if (m.kind === 'system') return [];
    const mine = m.from === 'me';
    const age = now - toTrusted(m.at);
    const pinned = chat.pinnedMessageId === m.id;
    const live = !!m.location?.liveUntil && !m.location.stopped && toTrusted(m.location.liveUntil) > now;
    const list: SheetAction[] = [
      { icon: 'arrow-undo', label: 'Reply', onPress: () => setReplyTo(m) },
      { icon: 'checkmark-circle-outline', label: 'Select', detail: 'Pick several to star, copy, forward or delete', onPress: () => setSelecting([m.id]) },
    ];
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
    // Polls stay in their chat: the votes belong to it.
    if (m.kind !== 'poll') list.push({ icon: 'arrow-redo', label: 'Forward', onPress: () => setForwarding(m) });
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
    if (mine && live) {
      list.push({
        icon: 'stop-circle-outline',
        label: 'Stop sharing live location',
        onPress: () => {
          stopLiveLocation(chatId, m.id);
          toast('Stopped sharing your location', '📍');
        },
      });
    }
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
    if (mine) {
      list.push({
        icon: 'information-circle-outline',
        label: 'Info',
        detail: chat.kind === 'dm' ? `${statusLabel(m)} · sent ${clockTime(m.at)}` : 'Who has read it, and when',
        // After the menu has closed: one sheet at a time.
        onPress: () => setTimeout(() => setInfoFor(m.id), 250),
      });
    }
    if (mine && m.status === 'pending') {
      list.push({
        icon: 'close-circle-outline',
        label: 'Cancel sending',
        detail: 'It hasn’t left your phone yet',
        danger: true,
        onPress: () => {
          deleteMessage(chatId, m.id, false);
          toast('Not sent', '✋🏾');
        },
      });
    } else if (mine && age < 60 * 60_000) {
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
    if (!mine) {
      list.push({
        icon: 'flag-outline',
        label: 'Report',
        danger: true,
        detail: 'Our safety team reviews reports within 24 hours',
        onPress: () => {
          if (chatOnServer(chatId)) sendReport(reportChatMessage(m.id, 'Reported from a chat'));
          else useOps.getState().report({ kind: 'message', targetId: m.from, who: personName(m.from), excerpt: `“${messageSummary(m)}”`, reason: 'Reported from a chat' });
          toast('Reported — thanks for keeping campus safe', '🛡️');
        },
      });
    }
    return list;
  };
  const pinnedMsg = chat.pinnedMessageId ? messages.find((m) => m.id === chat.pinnedMessageId) : undefined;
  const infoMsg = infoFor ? messages.find((m) => m.id === infoFor) : undefined;
  const votesMsg = votesFor ? messages.find((m) => m.id === votesFor) : undefined;

  // ── Select mode ──
  const picked = selecting ? messages.filter((m) => selecting.includes(m.id)) : [];
  const allStarred = picked.length > 0 && picked.every((m) => m.starred);
  const canCopy = picked.some((m) => !!m.text && !m.deleted);
  const canForward = picked.length > 0 && picked.every((m) => !m.deleted && m.kind !== 'poll' && m.kind !== 'system');
  const canUnsend = picked.length > 0 && picked.every((m) => m.from === 'me' && !m.deleted && m.status !== 'pending' && now - toTrusted(m.at) < 60 * 60_000);
  const plural = (n: number) => `${n} message${n === 1 ? '' : 's'}`;
  const toggleSelect = (id: string) =>
    setSelecting((list) => {
      if (!list) return [id];
      const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
      return next.length ? next : null;
    });
  const doneSelecting = () => {
    setSelecting(null);
    setBulk(null);
  };
  const bulkStar = () => {
    for (const m of allStarred ? picked : picked.filter((x) => !x.starred)) starMessage(chatId, m.id);
    toast(allStarred ? `Unstarred ${plural(picked.length)}` : `Starred ${plural(picked.length)}`, '⭐');
    doneSelecting();
  };
  const bulkCopy = () => {
    const lines = picked.filter((m) => m.text && !m.deleted).map((m) => `[${clockTime(m.at)}] ${m.from === 'me' ? myName : personName(m.from)}: ${m.text}`);
    Clipboard.setStringAsync(lines.join('\n'));
    toast(`Copied ${plural(lines.length)}`, '📋');
    doneSelecting();
  };
  const bulkDeleteActions: SheetAction[] = [
    ...(canUnsend
      ? [
          {
            icon: 'trash-outline' as IconName,
            label: 'Delete for everyone',
            detail: 'Everyone sees “This message was deleted”',
            danger: true,
            confirm: `Delete ${plural(picked.length)} for everyone?`,
            onPress: () => {
              for (const m of picked) deleteMessage(chatId, m.id, true);
              toast('Deleted for everyone', '🗑️');
              doneSelecting();
            },
          },
        ]
      : []),
    {
      icon: 'trash-outline',
      label: 'Delete for me',
      danger: true,
      onPress: () => {
        // Put back in the original order, so each lands where it was.
        const kept = picked.map((m) => ({ m, index: messages.findIndex((x) => x.id === m.id) })).sort((a, b) => a.index - b.index);
        for (const m of picked) deleteMessage(chatId, m.id, false);
        toast(`Deleted ${plural(picked.length)} for you`, '🗑️', { label: 'Undo', onPress: () => kept.forEach(({ m, index }) => restoreMessage(chatId, m, index)) });
        doneSelecting();
      },
    },
  ];

  // ── Message requests ──
  /** Delete the request (or block them too). Undo puts it all back. */
  const removeRequest = (block: boolean, report = false) => {
    const snapshot = chat;
    const personId = chat.personId;
    const index = useChats.getState().chats.findIndex((c) => c.id === chatId);
    if (report && personId) {
      const last = [...messages].reverse().find((m) => m.from === personId);
      if (chatOnServer(chatId)) sendReport(reportChatPerson(personId, 'Scam or fraud', chatId));
      else useOps.getState().report({ kind: 'account', targetId: personId, who: chat.title, excerpt: last ? `“${messageSummary(last)}”` : 'Message request', reason: 'Scam or fraud' });
    }
    if (block && personId) toggleBlock(personId);
    deleteChat(chatId);
    onBack?.();
    toast(block ? (report ? `Reported and blocked ${first}` : `${first} blocked`) : 'Request deleted', block ? '🚫' : '🗑️', {
      label: 'Undo',
      onPress: () => {
        if (block && personId) toggleBlock(personId);
        restoreChat(snapshot, index);
      },
    });
  };

  // ── Attachments ──
  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    const asset = res.canceled ? undefined : res.assets[0];
    if (asset) send(chatId, { kind: 'image', photo: asset.uri });
  };
  const pickDocument = async () => {
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    const asset = res.canceled ? undefined : res.assets[0];
    if (!asset) return;
    const size = asset.size ?? 0;
    if (size > MAX_FILE_MB * 1_048_576) {
      toast(`Files can be up to ${MAX_FILE_MB} MB — share bigger ones through the E-Library`, '📦');
      return;
    }
    send(chatId, { kind: 'file', file: { name: asset.name, size, mime: asset.mimeType, uri: asset.uri } });
  };
  const attach: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'images', label: 'Photo', onPress: pickPhoto },
    { icon: 'document-attach', label: 'Document', onPress: pickDocument },
    { icon: 'library', label: 'From the E-Library', onPress: () => setPickerOpen(true) },
    { icon: 'stats-chart', label: 'Poll', onPress: () => setSheet('poll') },
    { icon: 'location', label: 'Location', onPress: () => setSheet('location') },
    { icon: 'bag-handle', label: 'Latest order', onPress: () => send(chatId, { kind: 'order', orderId: 'CH-2291', text: 'Sharing my order' }) },
  ];

  const bar = [styles.header, { paddingTop: onBack ? insets.top + 8 : 12, borderColor: t.border, backgroundColor: t.surface }];

  return (
    // Lifts the message box above the phone's keyboard (iPhones would otherwise hide it).
    <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={[styles.fill, { backgroundColor: t.background }]}>
      {/* Header — or the selection bar while you pick messages */}
      {selecting ? (
        <View style={bar}>
          <CircleButton icon="close" label="Cancel selection" onPress={doneSelecting} />
          <Text variant="title" style={{ flex: 1, paddingHorizontal: 4 }}>
            {picked.length} selected
          </Text>
          <HeaderAction icon={allStarred ? 'star' : 'star-outline'} label={allStarred ? 'Unstar' : 'Star'} onPress={bulkStar} />
          {canCopy && <HeaderAction icon="copy-outline" label="Copy" onPress={bulkCopy} />}
          {canForward && <HeaderAction icon="arrow-redo-outline" label="Forward" onPress={() => setBulk('forward')} />}
          <HeaderAction icon="trash-outline" label="Delete" onPress={() => setBulk('delete')} />
        </View>
      ) : (
        <View style={bar}>
          {onBack && <CircleButton icon="chevron-back" label="Back to chats" onPress={onBack} />}
          <Tap
            scaleTo={0.99}
            style={styles.headerInfo}
            accessibilityLabel={chat.kind === 'dm' ? 'Contact info' : 'Group info'}
            onPress={() => (onOpenInfo ? onOpenInfo() : router.push(`/chat-info/${chatId}`))}>
            <ChatAvatar chat={chat} size={42} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.titleRow}>
                <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {chatTitle(chat)}
                  {isAnnouncements ? ' · Announcements' : ''}
                </Text>
                <AuthorMark author={person} size={15} />
              </View>
              {!!subtitle && (
                <Text variant="small" numberOfLines={1} style={{ color: typing || subtitle === 'online' ? t.primary : t.textMuted }}>
                  {subtitle}
                </Text>
              )}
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
          {/* The prototype's network switch; live mode follows the real connection. */}
          {!isLive && (
            <Tap
              onPress={() => {
                setOnline(!online);
                toast(online ? 'Offline (prototype) — new messages will wait' : 'Back online — sending queued messages', online ? '📴' : '📶');
              }}
              style={[styles.headerBtn, !online && { backgroundColor: t.warningSoft }]}
              accessibilityLabel="Simulate network">
              <Icon name={online ? 'cloud-done-outline' : 'cloud-offline-outline'} size={20} color={online ? 'textMuted' : 'warning'} />
            </Tap>
          )}
        </View>
      )}

      {chat.request && chat.personId && <RequestBanner personId={chat.personId} />}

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
        <Tap
          scaleTo={0.995}
          onPress={() => jumpTo(pinnedMsg.id)}
          accessibilityRole="button"
          accessibilityLabel="Go to the pinned message"
          style={[styles.pinned, { backgroundColor: t.surface, borderColor: t.border }]}>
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
        </Tap>
      )}

      {/* Messages */}
      <View style={styles.fill}>
        <Stripes color={t.primary} spacing={22} thickness={1} style={{ opacity: 0.05 }} />
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.messages}
          onContentSizeChange={() => {
            const prev = seen.current;
            seen.current = { chatId, count: messages.length, typing: !!typing };
            if (searchOpen) return;
            const fresh = !prev || prev.chatId !== chatId;
            if (keepPlace.current && !fresh && messages.length > prev.count) {
              keepPlace.current = false;
              return;
            }
            if (fresh || messages.length > prev.count || (!!typing && !prev.typing)) scrollRef.current?.scrollToEnd({ animated: !fresh });
          }}
          showsVerticalScrollIndicator={false}>
          {(older === 'more' || older === 'loading') && (
            <Tap
              onPress={() => {
                if (older !== 'more') return;
                keepPlace.current = true;
                loadOlder(chatId);
              }}
              accessibilityRole="button"
              style={styles.loadOlder}>
              <Text variant="smallStrong" color="primary">
                {older === 'loading' ? 'Loading…' : 'Load earlier messages'}
              </Text>
            </Tap>
          )}
          {messages.map((msg, i) => {
            const prev = messages[i - 1];
            const showDay = !prev || zonedDate(toTrusted(prev.at)).toDateString() !== zonedDate(toTrusted(msg.at)).toDateString();
            const mine = msg.from === 'me';
            const showSender = chat.kind !== 'dm' && !mine && msg.from !== 'system' && prev?.from !== msg.from;
            // Data Saver: photos and files people send wait for a tap.
            const gated = dataSaver && !mine && !downloaded[msg.id] && (msg.kind === 'image' || msg.kind === 'file');
            const location = msg.location;
            return (
              <View
                key={msg.id}
                nativeID={`msg-${msg.id}`}
                onLayout={(e) => {
                  rowY.current[msg.id] = e.nativeEvent.layout.y;
                }}>
                {flashId === msg.id && (
                  <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(600)} pointerEvents="none" style={[styles.flash, { backgroundColor: t.primarySoft }]} />
                )}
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
                    chatKind={chat.kind}
                    readReceipts={readReceipts}
                    query={q}
                    current={msg.id === currentMatch}
                    selecting={!!selecting}
                    selected={!!selecting?.includes(msg.id)}
                    linksOff={!!chat.request}
                    gated={gated}
                    risk={riskOf(msg)}
                    onToggle={() => toggleSelect(msg.id)}
                    onLongPress={() => setMenuFor(msg)}
                    onDoubleTap={() => !msg.deleted && react(chatId, msg.id, '❤️')}
                    onJump={jumpTo}
                    onDownload={() => {
                      download(msg.id);
                      if (msg.file) toast(`Downloaded · ${formatBytes(msg.file.size)}`, '⬇️');
                    }}
                    onVote={(optionId) => votePoll(chatId, msg.id, optionId)}
                    onViewVotes={() => setVotesFor(msg.id)}
                    onDirections={() => location && setDirections({ venue: location.liveUntil ? placeById(location.placeId).name : location.name, placeId: location.placeId })}
                    onStopLive={() => {
                      stopLiveLocation(chatId, msg.id);
                      toast('Stopped sharing your location', '📍');
                    }}
                    onReport={() => {
                      if (chatOnServer(chatId)) sendReport(reportChatMessage(msg.id, 'Scam or fraud'));
                      else useOps.getState().report({ kind: 'account', targetId: msg.from, who: personName(msg.from), excerpt: `“${msg.text ?? messageSummary(msg)}”`, reason: 'Scam or fraud' });
                      const blockable = chat.kind === 'dm' && chat.personId && !blockedMap[chat.personId] ? chat.personId : undefined;
                      toast('Reported — our safety team looks at it within 24 hours', '🛡️', blockable ? { label: 'Block', onPress: () => toggleBlock(blockable) } : undefined);
                    }}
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
            You blocked {first}. They can’t message you.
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
      ) : chat.request ? (
        <View style={[styles.requestBar, { borderColor: t.border, backgroundColor: t.surface, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Text variant="small" color="textMuted" center>
            {first} won’t know you’ve seen this until you accept. Links stay switched off until then.
          </Text>
          <View style={styles.requestButtons}>
            <Button title="Block" icon="ban-outline" variant="secondary" size="sm" onPress={() => setSheet('block')} style={{ flex: 1 }} />
            <Button title="Delete" icon="trash-outline" variant="secondary" size="sm" onPress={() => removeRequest(false)} style={{ flex: 1 }} />
            <Button
              title="Accept"
              icon="checkmark"
              variant="brand"
              size="sm"
              onPress={() => {
                acceptRequest(chatId);
                toast(`You can chat with ${first} now`, '✅');
              }}
              style={{ flex: 1 }}
            />
          </View>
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
          {suggestions.length > 0 && (
            <Animated.View entering={FadeInUp.duration(180)} style={[styles.mentions, { backgroundColor: t.surfaceSolid, borderColor: t.border }]}>
              {suggestions.map((p) => (
                <Tap
                  key={p.personId}
                  scaleTo={0.99}
                  onPress={() => setText((v) => insertMention(v, p.name))}
                  accessibilityRole="button"
                  accessibilityLabel={`Mention ${personName(p.personId)}`}
                  style={styles.mentionRow}>
                  <Avatar photo={people[p.personId]?.avatar} initials={people[p.personId]?.initials ?? '?'} size={30} gradient="flame" />
                  <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {personName(p.personId)}
                  </Text>
                  <AuthorMark author={people[p.personId]} size={13} />
                </Tap>
              ))}
            </Animated.View>
          )}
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
                  accessibilityRole="button"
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
                onChangeText={(v) => {
                  setText(v);
                  if (v) chatTyping(chatId);
                }}
                onSubmitEditing={sendText}
                blurOnSubmit={false}
                placeholder={online ? (mentionable.length ? 'Message · @ to mention' : 'Message') : 'Message (will send when online)'}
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
                  // Live: real voice notes need the recorder (expo-audio), not added yet.
                  if (chatOnServer(chatId)) return toast('Voice notes are coming soon — type a message for now', '🎤');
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
      <ActionSheet
        visible={bulk === 'delete'}
        onClose={() => setBulk(null)}
        actions={bulkDeleteActions}
        header={<Text variant="title">Delete {plural(picked.length)}?</Text>}
      />
      <ActionSheet
        visible={sheet === 'block'}
        onClose={() => setSheet(null)}
        header={
          <Text variant="small" color="textMuted">
            {first} won’t be able to message or call you. They aren’t told you blocked them.
          </Text>
        }
        actions={[
          { icon: 'flag-outline', label: 'Report and block', detail: 'Our safety team reviews it within 24 hours', danger: true, onPress: () => removeRequest(true, true) },
          { icon: 'ban-outline', label: `Block ${first}`, danger: true, onPress: () => removeRequest(true) },
        ]}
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
      {bulk === 'forward' && (
        <ChatPicker
          title={`Forward ${plural(picked.length)} to…`}
          onClose={() => setBulk(null)}
          onPick={(to) => {
            for (const m of picked) forward(chatId, m.id, to);
            toast(`Forwarded ${plural(picked.length)}`, '↪️');
            doneSelecting();
          }}
        />
      )}
      {infoMsg && <MessageInfoSheet chat={chat} message={infoMsg} onClose={() => setInfoFor(null)} />}
      {votesMsg?.poll && <PollVotesSheet poll={votesMsg.poll} onClose={() => setVotesFor(null)} />}
      {sheet === 'poll' && (
        <PollComposer
          onClose={() => setSheet(null)}
          onSend={(poll) => {
            send(chatId, { kind: 'poll', poll });
            setSheet(null);
          }}
        />
      )}
      {sheet === 'location' && (
        <LocationPicker
          onClose={() => setSheet(null)}
          onSend={(location) => {
            send(chatId, { kind: 'location', location });
            setSheet(null);
            if (location.liveUntil) toast(`Sharing your live location until ${clockTime(location.liveUntil)}`, '📍');
          }}
        />
      )}
      {directions && <DirectionsSheet venue={directions.venue} placeId={directions.placeId} onClose={() => setDirections(null)} />}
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

function HeaderAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} style={styles.headerBtn} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={21} />
    </Tap>
  );
}

/** Who's behind a message request: verified or not, and what you have in common. */
function RequestBanner({ personId }: { personId: string }) {
  const t = useTheme();
  const person = people[personId];
  const unverified = unverifiedPeople.has(personId);
  const shared = groupsInCommon(personId).length;
  const facts = [inContacts(personId) ? 'In your contacts' : 'Not in your contacts', shared ? `In ${shared} of your groups` : peopleYouMayKnow.find((p) => p.personId === personId)?.reason]
    .filter(Boolean)
    .join(' · ');
  return (
    <Animated.View entering={FadeInDown.duration(220)} style={[styles.request, { backgroundColor: unverified ? t.dangerSoft : t.surface, borderColor: t.border }]}>
      <Avatar photo={person?.avatar} initials={person?.initials ?? '?'} size={44} gradient="flame" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {person?.name ?? 'Someone'} wants to message you
        </Text>
        <View style={styles.inline}>
          <Icon name={unverified ? 'warning' : 'shield-checkmark'} size={13} color={unverified ? 'danger' : 'trust'} />
          <Text variant="small" color={unverified ? 'danger' : 'trust'} style={{ fontSize: 12, flexShrink: 1 }}>
            {unverified ? 'Not verified — this isn’t a Campus Hub account' : (authorMarkLabel(person) ?? 'Verified RSU student')}
          </Text>
        </View>
        <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
          {facts}
        </Text>
      </View>
    </Animated.View>
  );
}

type BubbleProps = {
  msg: Message;
  mine: boolean;
  showSender: boolean;
  chatKind: Chat['kind'];
  readReceipts: boolean;
  /** In-chat search: matching words are highlighted; `current` is the match the arrows are on. */
  query?: string;
  current?: boolean;
  /** Select mode: a tap ticks the message instead of liking it. */
  selecting: boolean;
  selected: boolean;
  /** Message requests: links stay plain text until you accept. */
  linksOff: boolean;
  /** Data Saver: the photo or file waits for a tap. */
  gated: boolean;
  risk: Risk | null;
  onToggle: () => void;
  onLongPress: () => void;
  onDoubleTap: () => void;
  onJump: (messageId: string) => void;
  onDownload: () => void;
  onVote: (optionId: string) => void;
  onViewVotes: () => void;
  onDirections: () => void;
  onStopLive: () => void;
  onReport: () => void;
};

function Bubble(props: BubbleProps) {
  const { msg, mine, showSender, chatKind, readReceipts, query, current, selecting, selected, linksOff, gated, risk } = props;
  const t = useTheme();
  const fg = mine ? '#fff' : t.text;
  const meta = mine ? 'rgba(255,255,255,0.78)' : t.textFaint;
  const lastTap = useRef(0);
  const link = linksOff || msg.kind !== 'text' ? undefined : findLinks(msg.text)[0];
  // With your read receipts off you don't see blue ticks in direct messages either.
  const status = chatKind === 'dm' && !readReceipts && msg.status === 'read' ? 'delivered' : msg.status;
  const replyId = msg.replyTo?.id;

  return (
    <View style={[styles.bubbleRow, selecting && styles.selectRow, selected && { backgroundColor: t.primarySoft }]}>
      {/* While selecting, a tap anywhere on the row ticks it. */}
      {selecting && <Pressable style={StyleSheet.absoluteFill} onPress={props.onToggle} accessibilityRole="checkbox" aria-checked={selected} accessibilityLabel="Select message" />}
      {selecting && (
        <View style={styles.check} pointerEvents="none">
          <Icon name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={22} tint={selected ? t.primary : t.textFaint} />
        </View>
      )}
      <View style={[styles.bubbleCol, mine ? styles.rowMine : styles.rowTheirs]} pointerEvents="box-none">
        <Pressable
          delayLongPress={350}
          onLongPress={() => {
            longPressHaptic();
            if (selecting) props.onToggle();
            else props.onLongPress();
          }}
          {...contextMenu(selecting ? props.onToggle : props.onLongPress)}
          onPress={() => {
            if (selecting) return props.onToggle();
            // Double-tap = ❤️, like Instagram.
            const at = Date.now();
            if (at - lastTap.current < 300) props.onDoubleTap();
            lastTap.current = at;
          }}
          accessibilityHint={selecting ? 'Tap to select' : 'Long-press for reactions and more'}
          style={{ maxWidth: '82%' }}>
          <Animated.View
            entering={mine ? FadeInUp.duration(200) : FadeIn.duration(200)}
            // While selecting, taps go to the bubble itself (no voting, links or downloads by accident).
            pointerEvents={selecting ? 'none' : 'auto'}
            style={[
              styles.bubble,
              mine && !msg.deleted ? [styles.mine, { backgroundColor: t.primary }] : [styles.theirs, { backgroundColor: t.surface, borderColor: t.border }],
              current && { borderWidth: 2, borderColor: t.warning },
            ]}>
            {showSender && (
              <View style={styles.inline}>
                <Text variant="smallStrong" style={{ color: senderColor(msg.from), fontSize: 12 }}>
                  {personName(msg.from)}
                </Text>
                <AuthorMark author={people[msg.from]} size={12} />
              </View>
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
                  <Tap
                    scaleTo={0.99}
                    disabled={!replyId}
                    onPress={() => replyId && props.onJump(replyId)}
                    accessibilityRole="button"
                    accessibilityLabel="Go to the original message"
                    style={[styles.quote, { backgroundColor: mine ? 'rgba(255,255,255,0.16)' : t.surfaceAlt, borderLeftColor: mine ? '#fff' : t.primary }]}>
                    <Text variant="smallStrong" style={{ color: mine ? '#fff' : t.primary, fontSize: 12 }}>
                      {msg.replyTo.from === 'me' ? 'You' : personName(msg.replyTo.from)}
                    </Text>
                    <Text variant="small" numberOfLines={2} style={{ color: mine ? 'rgba(255,255,255,0.85)' : t.textMuted, fontSize: 12 }}>
                      {msg.replyTo.text}
                    </Text>
                  </Tap>
                )}
                {msg.kind === 'image' &&
                  msg.photo &&
                  (gated ? (
                    <MediaGate kb={photoKB(msg.photo)} onDownload={props.onDownload} />
                  ) : (
                    <Photo id={msg.photo} filter={msg.filter} requestWidth={260} requestHeight={190} width={250} height={180} radius={14} fallbackGradient="ember" />
                  ))}
                {msg.kind === 'voice' && <VoiceNote mine={mine} duration={msg.duration ?? '0:10'} />}
                {msg.kind === 'doc' && msg.docId && <DocAttachment docId={msg.docId} mine={mine} />}
                {msg.kind === 'order' && msg.orderId && <OrderAttachment orderId={msg.orderId} mine={mine} />}
                {msg.kind === 'file' && msg.file && (
                  <FileCard file={msg.file} mine={mine} gated={gated} onPress={gated ? props.onDownload : () => msg.file && openFile(msg.file)} />
                )}
                {msg.kind === 'poll' && msg.poll && <PollCard poll={msg.poll} mine={mine} onVote={props.onVote} onViewVotes={props.onViewVotes} />}
                {msg.kind === 'location' && msg.location && <LocationCard location={msg.location} mine={mine} onDirections={props.onDirections} onStop={props.onStopLive} />}
                {link && <LinkPreview url={link} mine={mine} />}
                {!!msg.text && <RichText text={msg.text} color={fg} mine={mine} mentions={msg.mentions} query={query} linksOff={linksOff} />}
              </>
            )}
            <View style={styles.meta}>
              {msg.starred && <Icon name="star" size={11} tint={mine ? '#fff' : t.warning} />}
              {msg.edited && !msg.deleted && <Text style={{ color: meta, fontFamily: fonts.medium, fontSize: 11 }}>edited</Text>}
              <Text style={{ color: mine && !msg.deleted ? meta : t.textFaint, fontFamily: fonts.medium, fontSize: 11 }}>{clockTime(msg.at)}</Text>
              {mine && !msg.deleted && <StatusTicks status={status} color="rgba(255,255,255,0.9)" />}
            </View>
          </Animated.View>
        </Pressable>
        {!!msg.reactions?.length && !msg.deleted && (
          <View style={[styles.reactions, { backgroundColor: t.surface, borderColor: t.border }, mine ? { alignSelf: 'flex-end', marginRight: 10 } : { marginLeft: 10 }]}>
            <Text style={{ fontSize: 13 }}>{msg.reactions.join(' ')}</Text>
          </View>
        )}
        {risk && !msg.deleted && <ScamWarning risk={risk} onReport={props.onReport} />}
      </View>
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
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10 },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  searchInput: { flex: 1, minWidth: 0, height: 36, fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
  request: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  messages: { padding: 14, gap: 4, paddingBottom: 20 },
  flash: { position: 'absolute', top: -2, bottom: -2, left: -14, right: -14 },
  dayPill: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, marginVertical: 10 },
  system: { alignSelf: 'center', maxWidth: '85%', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md, marginVertical: 6 },
  bubbleRow: { marginVertical: 2, flexDirection: 'row', alignItems: 'center' },
  // Spans the whole row while selecting, so the tint reaches the edges.
  selectRow: { marginHorizontal: -14, paddingHorizontal: 14, paddingVertical: 2, gap: 8 },
  check: { width: 26, alignItems: 'center' },
  bubbleCol: { flex: 1 },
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
  loadOlder: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 14 },
  adminOnly: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  requestBar: { paddingHorizontal: 14, paddingTop: 12, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  requestButtons: { flexDirection: 'row', gap: 8 },
  composerWrap: { paddingHorizontal: 10, paddingTop: 8, gap: 8, borderTopWidth: StyleSheet.hairlineWidth },
  mentions: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: 4, gap: 2 },
  mentionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 7, borderRadius: radius.md },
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
