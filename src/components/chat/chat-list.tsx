import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ActionSheet, contextMenu, longPressHaptic, type SheetAction } from '@/components/ui/action-sheet';
import { ArtTile } from '@/components/ui/art-tile';
import { AuthorMark } from '@/components/ui/author-mark';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { communityById, firstName, people, unverifiedPeople } from '@/data/chat';
import { docById } from '@/data/library';
import { useOnChange } from '@/hooks/use-on-change';
import { toTrusted, zonedDate } from '@/lib/clock';
import { clockTime } from '@/lib/format';
import { inFolder, isBusinessChat, isUnread, useChats, type Chat, type ChatFolder, type Message } from '@/store/chats';
import { useOps } from '@/store/ops';
import { seesLastSeen, seesOnline, usePrivacy, type RequestsFrom } from '@/store/privacy';
import { brandGlow, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Like WhatsApp: a few pins keep the top of the list useful. */
const MAX_PINS = 3;

export function chatTitle(chat: Chat) {
  if (chat.kind === 'announcement' && chat.communityId) return communityById(chat.communityId)?.name ?? chat.title;
  return chat.title;
}

export function formatChatTime(at: number) {
  const d = zonedDate(toTrusted(at));
  const today = zonedDate();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return clockTime(at);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
}

export function messageSummary(msg: Message) {
  if (msg.deleted) return '🚫 This message was deleted';
  switch (msg.kind) {
    case 'image':
      return `📷 ${msg.text ?? 'Photo'}`;
    case 'voice':
      return `🎤 Voice note (${msg.duration})`;
    case 'doc':
      return `📄 ${docById(msg.docId ?? '')?.title ?? 'Document'}`;
    case 'order':
      return `🛵 ${msg.text ?? 'Order update'}`;
    case 'poll':
      return `📊 ${msg.poll?.question ?? 'Poll'}`;
    case 'file':
      return `📎 ${msg.file?.name ?? 'Document'}`;
    case 'location':
      return msg.location?.liveUntil ? '📍 Live location' : `📍 ${msg.location?.name ?? 'Location'}`;
    default:
      return msg.text ?? '';
  }
}

/** "online", "last seen …" or the chat's note — within what your privacy settings let you see. */
export function presenceLine(chat: Chat, canSeeOnline: boolean, canSeeLastSeen: boolean) {
  if (chat.online && canSeeOnline) return 'online';
  const line = chat.lastSeen ?? '';
  return line.startsWith('last seen') && !canSeeLastSeen ? '' : line;
}

/** Message requests you'll see, given who you let message you. */
function showsRequest(chat: Chat, from: RequestsFrom) {
  if (!chat.request || from === 'nobody') return false;
  return !(from === 'verified' && !!chat.personId && unverifiedPeople.has(chat.personId));
}

export function ChatAvatar({ chat, size = 52 }: { chat: Chat; size?: number }) {
  const t = useTheme();
  const showOnline = usePrivacy(seesOnline);
  const person = chat.personId ? people[chat.personId] : undefined;
  return (
    <View style={{ width: size, height: size }}>
      {chat.kind === 'dm' ? (
        <Avatar photo={chat.photo ?? person?.avatar} initials={person?.initials ?? '?'} size={size} gradient="flame" />
      ) : chat.photo ? (
        <Avatar photo={chat.photo} initials="G" size={size} />
      ) : (
        <ArtTile emoji={chat.emoji ?? '👥'} gradient={chat.kind === 'announcement' ? 'dusk' : 'ember'} size={size} radius={size * 0.32} emojiScale={0.46} />
      )}
      {chat.online && showOnline && <View style={[styles.online, { borderColor: t.surface, backgroundColor: t.success }]} />}
    </View>
  );
}

export function StatusTicks({ status, color }: { status?: Message['status']; color?: string }) {
  const t = useTheme();
  if (!status) return null;
  if (status === 'pending') return <Icon name="time-outline" size={13} tint={color ?? t.textFaint} />;
  if (status === 'sent') return <Icon name="checkmark" size={15} tint={color ?? t.textFaint} />;
  return <Icon name="checkmark-done" size={15} tint={status === 'read' ? (color ? '#C8F542' : t.primary) : (color ?? t.textFaint)} />;
}

function ChatRow({ chat, selected, archivedTag, onPress, onMenu }: { chat: Chat; selected?: boolean; archivedTag?: boolean; onPress: () => void; onMenu: () => void }) {
  const t = useTheme();
  const messages = useChats((s) => s.messages[chat.id]);
  const typing = useChats((s) => s.typing[chat.id]);
  const readReceipts = usePrivacy((s) => s.readReceipts);
  const last = messages?.[messages.length - 1];
  const community = chat.communityId ? communityById(chat.communityId) : undefined;
  const unread = isUnread(chat);
  // "@" beside the count when one of the unread messages mentions you.
  const mentioned = chat.unread > 0 && !!messages?.slice(-chat.unread).some((m) => m.mentions?.includes('me'));
  // Read receipts off: no blue ticks in direct messages, yours or theirs.
  const lastStatus = chat.kind === 'dm' && !readReceipts && last?.status === 'read' ? 'delivered' : last?.status;
  const risky = chat.request && !!chat.personId && unverifiedPeople.has(chat.personId);

  let prefix = '';
  if (last && last.from !== 'me' && last.from !== 'system' && chat.kind !== 'dm') prefix = `${firstName(last.from)}: `;

  return (
    <Tap
      scaleTo={0.99}
      onPress={onPress}
      delayLongPress={350}
      onLongPress={() => {
        longPressHaptic();
        onMenu();
      }}
      {...contextMenu(onMenu)}
      accessibilityRole="button"
      accessibilityLabel={chatTitle(chat)}
      accessibilityHint="Long-press for pin, mute, archive and more"
      style={[styles.row, selected && { backgroundColor: t.primarySoft }]}>
      <ChatAvatar chat={chat} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={styles.line}>
          <View style={[styles.line, { flex: 1, gap: 4, minWidth: 0 }]}>
            <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
              {chatTitle(chat)}
            </Text>
            <AuthorMark author={chat.personId ? people[chat.personId] : undefined} size={14} />
          </View>
          {last && (
            <Text variant="small" style={{ fontSize: 12, color: unread ? t.primary : t.textFaint }}>
              {formatChatTime(last.at)}
            </Text>
          )}
        </View>
        {risky ? (
          <Text variant="small" color="danger" numberOfLines={1} style={{ fontSize: 11 }}>
            ⚠️ Not verified · not a Campus Hub account
          </Text>
        ) : (
          community &&
          chat.kind !== 'dm' && (
            <Text variant="small" numberOfLines={1} style={{ fontSize: 11, color: t.textFaint }}>
              {chat.kind === 'announcement' ? '📣 Announcements' : `in ${community.name}`}
            </Text>
          )
        )}
        <View style={styles.line}>
          <View style={[styles.line, { flex: 1, gap: 4 }]}>
            {last?.from === 'me' && !last.deleted && <StatusTicks status={lastStatus} />}
            <Text variant="small" numberOfLines={1} style={{ flex: 1, color: typing ? t.primary : unread ? t.text : t.textMuted }}>
              {typing ? `${firstName(typing)} is typing…` : last ? `${prefix}${messageSummary(last)}` : ''}
            </Text>
          </View>
          {archivedTag && chat.archived && <Icon name="archive-outline" size={14} color="textFaint" />}
          {chat.muted && <Icon name="volume-mute" size={14} color="textFaint" />}
          {chat.pinned && !unread && <Icon name="pin" size={14} color="textFaint" />}
          {mentioned && (
            <View style={[styles.badge, { backgroundColor: chat.muted ? t.textFaint : t.primary }]} accessibilityLabel="You were mentioned">
              <Text variant="caption" style={{ color: '#fff', fontSize: 11, letterSpacing: 0 }}>
                @
              </Text>
            </View>
          )}
          {unread && (
            <View style={[styles.badge, chat.unread === 0 && styles.dot, chat.muted && { backgroundColor: t.textFaint }]}>
              {!chat.muted && <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
              {chat.unread > 0 && (
                <Text variant="caption" style={{ color: '#fff', fontSize: 10, letterSpacing: 0 }}>
                  {chat.unread}
                </Text>
              )}
            </View>
          )}
        </View>
      </View>
    </Tap>
  );
}

/** Who or what the long-press menu is about. */
function MenuHeader({ chat }: { chat: Chat }) {
  const t = useTheme();
  const canSeeOnline = usePrivacy(seesOnline);
  const canSeeLastSeen = usePrivacy(seesLastSeen);
  const community = chat.communityId ? communityById(chat.communityId) : undefined;
  const sub =
    chat.kind === 'dm'
      ? presenceLine(chat, canSeeOnline, canSeeLastSeen) || 'Direct message'
      : `${chat.kind === 'announcement' ? 'Announcements' : 'Group'} · ${(chat.members ?? 0).toLocaleString()} members${community && chat.kind === 'group' ? ` · ${community.name}` : ''}`;
  return (
    <View style={[styles.menuHead, { borderBottomColor: t.glassBorder }]}>
      <ChatAvatar chat={chat} size={44} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="title" numberOfLines={1}>
          {chatTitle(chat)}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {sub}
        </Text>
      </View>
    </View>
  );
}

type Filter = 'all' | 'unread' | 'favourites' | 'groups' | 'direct' | `f-${string}`;
type ListView = 'main' | 'archive' | 'requests';

export function ChatList({ selectedId, onOpen, query, header }: { selectedId?: string; onOpen: (chatId: string) => void; query: string; header?: ReactNode }) {
  const t = useTheme();
  const chats = useChats((s) => s.chats);
  const folders = useChats((s) => s.folders);
  const blocked = useChats((s) => s.blocked);
  const updateChat = useChats((s) => s.updateChat);
  const markRead = useChats((s) => s.markRead);
  const toggleBlock = useChats((s) => s.toggleBlock);
  const leaveGroup = useChats((s) => s.leaveGroup);
  const deleteChat = useChats((s) => s.deleteChat);
  const restoreChat = useChats((s) => s.restoreChat);
  const acceptRequest = useChats((s) => s.acceptRequest);
  const toggleInFolder = useChats((s) => s.toggleInFolder);
  const deleteFolder = useChats((s) => s.deleteFolder);
  const requestsFrom = usePrivacy((s) => s.requests);
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<ListView>('main');
  const [menuId, setMenuId] = useState<string | null>(null);
  // "Add to list…" for a chat, the menu of a list's chip, and the sheet that makes or edits a list.
  const [listFor, setListFor] = useState<string | null>(null);
  const [folderMenu, setFolderMenu] = useState<string | null>(null);
  const [folderSheet, setFolderSheet] = useState<{ folder?: ChatFolder; preselect?: string } | null>(null);
  const q = query.trim().toLowerCase();
  const searching = q.length > 0;

  const activeFolder = filter.startsWith('f-') ? folders.find((f) => f.id === filter) : undefined;
  // A list that was deleted falls back to All.
  const active: Filter = view !== 'main' || (filter.startsWith('f-') && !activeFolder) ? 'all' : filter;
  // Accounts Campus Hub's team suspended (ops console) disappear, requests included.
  const suspended = useOps((s) => s.suspended);
  const requests = chats.filter((c) => showsRequest(c, requestsFrom) && !(c.personId && suspended[c.personId]));

  const filtered = chats.filter((c) => {
    if (c.personId && suspended[c.personId]) return false;
    // Requests only show in their own list, until you accept them.
    if (c.request) {
      if (view !== 'requests' || !showsRequest(c, requestsFrom)) return false;
    } else {
      if (view === 'requests') return false;
      // Search looks everywhere, archive included; otherwise archived chats only show in the archive.
      if (!searching && !!c.archived !== (view === 'archive')) return false;
    }
    if (active === 'unread' && !isUnread(c)) return false;
    if (active === 'favourites' && !c.favorite) return false;
    if (active === 'groups' && c.kind === 'dm') return false;
    if (active === 'direct' && c.kind !== 'dm') return false;
    if (activeFolder && view === 'main' && !inFolder(activeFolder, c)) return false;
    if (searching && !chatTitle(c).toLowerCase().includes(q) && !c.title.toLowerCase().includes(q)) return false;
    return true;
  });
  const list = [...filtered.filter((c) => c.pinned), ...filtered.filter((c) => !c.pinned)];

  const archived = chats.filter((c) => c.archived && !c.request);
  const archivedUnread = archived.filter(isUnread).length;
  // Emptying the archive (or the requests) takes you back to the main list.
  useOnChange(archived.length === 0, (none) => {
    if (none && view === 'archive') setView('main');
  });
  useOnChange(requests.length === 0, (none) => {
    if (none && view === 'requests') setView('main');
  });
  const unreadCount = chats.filter((c) => isUnread(c) && !c.archived && !c.request).length;
  const pinnedCount = chats.filter((c) => c.pinned).length;
  const menuChat = menuId ? chats.find((c) => c.id === menuId) : undefined;
  const listChat = listFor ? chats.find((c) => c.id === listFor) : undefined;
  const menuFolder = folderMenu ? folders.find((f) => f.id === folderMenu) : undefined;

  /** What a long-press on a chat offers — the WhatsApp set, with Undo for the things people regret. */
  const actionsFor = (c: Chat): SheetAction[] => {
    const name = chatTitle(c);
    if (c.request) {
      const first = c.personId ? firstName(c.personId) : 'them';
      const personId = c.personId;
      return [
        {
          icon: 'checkmark-circle-outline',
          label: 'Accept',
          detail: 'Moves it to your chats',
          onPress: () => {
            acceptRequest(c.id);
            toast(`You can chat with ${first} now`, '✅');
          },
        },
        ...(personId
          ? [
              {
                icon: 'ban-outline' as IconName,
                label: `Block ${first}`,
                detail: 'They can’t message or call you',
                danger: true,
                confirm: `Block ${name}?`,
                onPress: () => {
                  toggleBlock(personId);
                  deleteChat(c.id);
                  toast(`${first} blocked`, '🚫');
                },
              },
            ]
          : []),
        {
          icon: 'trash-outline',
          label: 'Delete request',
          danger: true,
          onPress: () => {
            const index = chats.findIndex((x) => x.id === c.id);
            deleteChat(c.id);
            toast('Request deleted', '🗑️', { label: 'Undo', onPress: () => restoreChat(c, index) });
          },
        },
      ];
    }
    const unread = isUnread(c);
    const actions: SheetAction[] = [];
    if (!c.archived) {
      actions.push({
        icon: c.pinned ? 'pin' : 'pin-outline',
        label: c.pinned ? 'Unpin chat' : 'Pin chat',
        detail: c.pinned ? undefined : `Keeps it at the top — up to ${MAX_PINS} chats`,
        onPress: () => {
          if (!c.pinned && pinnedCount >= MAX_PINS) {
            toast(`You can pin up to ${MAX_PINS} chats — unpin one first`, '📌');
            return;
          }
          updateChat(c.id, { pinned: !c.pinned });
        },
      });
    }
    actions.push({
      icon: unread ? 'mail-open-outline' : 'mail-unread-outline',
      label: unread ? 'Mark as read' : 'Mark as unread',
      onPress: () => (unread ? markRead(c.id) : updateChat(c.id, { markedUnread: true })),
    });
    actions.push({
      icon: c.muted ? 'notifications-outline' : 'notifications-off-outline',
      label: c.muted ? 'Unmute' : 'Mute',
      detail: c.muted ? undefined : 'No sounds or pop-ups — messages still arrive',
      onPress: () => {
        updateChat(c.id, { muted: !c.muted });
        toast(c.muted ? `${name} unmuted` : `${name} muted`, c.muted ? '🔔' : '🔕');
      },
    });
    actions.push({
      icon: c.favorite ? 'heart' : 'heart-outline',
      label: c.favorite ? 'Remove from favourites' : 'Add to favourites',
      detail: c.favorite ? undefined : 'Find it fast under Favourites',
      onPress: () => {
        updateChat(c.id, { favorite: !c.favorite });
        toast(c.favorite ? 'Removed from favourites' : 'Added to favourites', '❤️');
      },
    });
    const lists = folders.filter((f) => inFolder(f, c)).map((f) => f.name);
    actions.push({
      icon: 'list-outline',
      label: 'Add to list…',
      detail: lists.length ? `In ${lists.join(', ')}` : 'Classes, Hostel, Clubs, Business or your own',
      // After this menu has closed: one sheet at a time.
      onPress: () => setTimeout(() => setListFor(c.id), 250),
    });
    actions.push({
      icon: c.archived ? 'arrow-undo-outline' : 'archive-outline',
      label: c.archived ? 'Unarchive' : 'Archive',
      detail: c.archived ? 'Back to your main list' : 'Stays hidden, even when new messages arrive',
      onPress: () => {
        updateChat(c.id, { archived: !c.archived, pinned: false });
        toast(c.archived ? 'Chat unarchived' : 'Chat archived', '🗂️', {
          label: 'Undo',
          onPress: () => updateChat(c.id, { archived: c.archived, pinned: c.pinned }),
        });
      },
    });
    if (c.kind === 'dm' && c.personId) {
      const personId = c.personId;
      const first = firstName(personId);
      actions.push(
        blocked[personId]
          ? {
              icon: 'ban-outline',
              label: `Unblock ${first}`,
              onPress: () => {
                toggleBlock(personId);
                toast(`${first} unblocked`, '✅');
              },
            }
          : {
              icon: 'ban-outline',
              label: `Block ${first}`,
              detail: 'They can’t message or call you',
              danger: true,
              confirm: `Block ${name}?`,
              onPress: () => {
                toggleBlock(personId);
                toast(`${first} blocked`, '🚫');
              },
            },
      );
    }
    if (c.kind === 'group' && !c.left) {
      actions.push({
        icon: 'exit-outline',
        label: 'Exit group',
        detail: 'You stop getting its messages',
        danger: true,
        confirm: `Exit “${name}”?`,
        onPress: () => {
          leaveGroup(c.id);
          toast('You left the group', '👋🏾');
        },
      });
    }
    actions.push({
      icon: 'trash-outline',
      label: 'Delete chat',
      danger: true,
      onPress: () => {
        const index = chats.findIndex((x) => x.id === c.id);
        deleteChat(c.id);
        toast('Chat deleted', '🗑️', { label: 'Undo', onPress: () => restoreChat(c, index) });
      },
    });
    return actions;
  };

  const empty =
    view === 'archive'
      ? { emoji: '🗂️', text: 'No archived chats' }
      : view === 'requests'
        ? { emoji: '📭', text: 'No message requests' }
        : searching
          ? { emoji: '🔎', text: `No chats match “${query.trim()}”` }
          : activeFolder
            ? { emoji: activeFolder.emoji, text: `Nothing in ${activeFolder.name} yet — long-press a chat and choose Add to list` }
            : active === 'unread'
              ? { emoji: '✅', text: 'You’re all caught up' }
              : active === 'favourites'
                ? { emoji: '❤️', text: 'No favourites yet — long-press a chat to add it' }
                : { emoji: '💬', text: 'No chats here yet' };

  const chrome =
    view !== 'main' && !searching ? (
      <View style={styles.archiveHead}>
        <Tap onPress={() => setView('main')} accessibilityRole="button" accessibilityLabel="Back to all chats" hitSlop={8} style={[styles.back, { backgroundColor: t.surfaceAlt }]}>
          <Icon name="arrow-back" size={18} color="text" />
        </Tap>
        <View style={{ flex: 1 }}>
          <Text variant="title">{view === 'archive' ? 'Archived' : 'Message requests'}</Text>
          <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
            {view === 'archive'
              ? 'Chats stay here when new messages arrive. Long-press one to unarchive it.'
              : 'People who aren’t in your contacts. They can’t see you’ve read their message until you accept. Choose who can message you in Profile → Privacy.'}
          </Text>
        </View>
      </View>
    ) : (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={{ flexGrow: 0, flexShrink: 0 }}>
        <Chip label="All" selected={active === 'all'} onPress={() => setFilter('all')} />
        <Chip label={`Unread ${unreadCount || ''}`.trim()} selected={active === 'unread'} onPress={() => setFilter('unread')} />
        <Chip label="Favourites" selected={active === 'favourites'} onPress={() => setFilter('favourites')} />
        <Chip label="Groups" selected={active === 'groups'} onPress={() => setFilter('groups')} />
        <Chip label="Direct" selected={active === 'direct'} onPress={() => setFilter('direct')} />
        {folders.map((f) => (
          <Chip
            key={f.id}
            label={f.name}
            emoji={f.emoji}
            selected={active === f.id}
            onPress={() => setFilter(f.id as Filter)}
            onLongPress={() => {
              longPressHaptic();
              setFolderMenu(f.id);
            }}
          />
        ))}
        <Chip label="New list" icon="add" onPress={() => setFolderSheet({})} />
      </ScrollView>
    );
  // With a header (phones), the header and the filters scroll away with the list; otherwise the filters stay put.
  const scrollTop = header !== undefined;

  return (
    <View style={{ flex: 1 }}>
      {!scrollTop && chrome}
      <ScrollView contentContainerStyle={{ paddingBottom: 140 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {scrollTop && header}
        {scrollTop && chrome}
        {view === 'main' && !searching && active === 'all' && requests.length > 0 && (
          <Tap scaleTo={0.99} onPress={() => setView('requests')} accessibilityRole="button" accessibilityLabel={`Message requests, ${requests.length}`} style={styles.row}>
            <View style={styles.archiveIcon}>
              <Icon name="mail-unread-outline" size={22} color="primary" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="title">Message requests</Text>
              <Text variant="small" color="textMuted" numberOfLines={1} style={{ fontSize: 12 }}>
                {requests.map(chatTitle).join(', ')}
              </Text>
            </View>
            <View style={[styles.badge, { backgroundColor: t.primary }]}>
              <Text variant="caption" style={{ color: '#fff', fontSize: 10, letterSpacing: 0 }}>
                {requests.length}
              </Text>
            </View>
          </Tap>
        )}
        {view === 'main' && !searching && active === 'all' && archived.length > 0 && (
          <Tap scaleTo={0.99} onPress={() => setView('archive')} accessibilityRole="button" accessibilityLabel={`Archived chats, ${archived.length}`} style={styles.row}>
            <View style={styles.archiveIcon}>
              <Icon name="archive-outline" size={22} color="textMuted" />
            </View>
            <Text variant="title" style={{ flex: 1 }}>
              Archived
            </Text>
            <Text variant="small" style={{ fontSize: 12, color: archivedUnread ? t.primary : t.textFaint }}>
              {archivedUnread ? `${archivedUnread} unread` : archived.length}
            </Text>
          </Tap>
        )}
        {list.map((chat) => (
          <ChatRow key={chat.id} chat={chat} selected={chat.id === selectedId} archivedTag={searching} onPress={() => onOpen(chat.id)} onMenu={() => setMenuId(chat.id)} />
        ))}
        {list.length === 0 && (
          <View style={styles.empty}>
            <Text style={{ fontSize: 36 }}>{empty.emoji}</Text>
            <Text variant="small" color="textMuted" style={{ textAlign: 'center' }}>
              {empty.text}
            </Text>
          </View>
        )}
        <View style={[styles.footnote, { borderColor: t.border }]}>
          <Icon name="cloud-offline-outline" size={14} color="textFaint" />
          <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
            Messages queue offline and send when signal returns.
          </Text>
        </View>
      </ScrollView>
      <ActionSheet visible={!!menuChat} onClose={() => setMenuId(null)} header={menuChat ? <MenuHeader chat={menuChat} /> : undefined} actions={menuChat ? actionsFor(menuChat) : []} />
      <ActionSheet
        visible={!!listChat}
        onClose={() => setListFor(null)}
        header={listChat ? <MenuHeader chat={listChat} /> : undefined}
        actions={
          listChat
            ? [
                ...folders.map((f): SheetAction => {
                  const inside = inFolder(f, listChat);
                  return {
                    icon: inside ? 'checkmark-circle' : 'ellipse-outline',
                    label: `${f.emoji}  ${f.name}`,
                    detail: inside ? 'In this list — tap to take it out' : undefined,
                    onPress: () => {
                      toggleInFolder(f.id, listChat.id);
                      toast(inside ? `Taken out of ${f.name}` : `Added to ${f.name}`, f.emoji);
                    },
                  };
                }),
                { icon: 'add-circle-outline', label: 'New list…', onPress: () => setTimeout(() => setFolderSheet({ preselect: listChat.id }), 250) },
              ]
            : []
        }
      />
      <ActionSheet
        visible={!!menuFolder}
        onClose={() => setFolderMenu(null)}
        header={
          menuFolder ? (
            <Text variant="title">
              {menuFolder.emoji} {menuFolder.name}
            </Text>
          ) : undefined
        }
        actions={
          menuFolder
            ? [
                { icon: 'create-outline', label: 'Edit list', detail: 'Rename it or choose its chats', onPress: () => setTimeout(() => setFolderSheet({ folder: menuFolder }), 250) },
                {
                  icon: 'trash-outline',
                  label: 'Delete list',
                  detail: 'The chats stay — only the list goes',
                  danger: true,
                  confirm: `Delete “${menuFolder.name}”?`,
                  onPress: () => {
                    deleteFolder(menuFolder.id);
                    if (filter === menuFolder.id) setFilter('all');
                    toast('List deleted', '🗑️');
                  },
                },
              ]
            : []
        }
      />
      {folderSheet && <FolderSheet folder={folderSheet.folder} preselect={folderSheet.preselect} onClose={() => setFolderSheet(null)} onSaved={(id) => setFilter(id as Filter)} />}
    </View>
  );
}

const LIST_EMOJIS = ['⭐', '📚', '🏠', '🎉', '💼', '⚽', '🎨', '💻', '🛍️', '❤️', '🙏🏾', '🔥'];

/** Make a chat list, or change one: a name, an emoji and the chats in it. */
function FolderSheet({ folder, preselect, onClose, onSaved }: { folder?: ChatFolder; preselect?: string; onClose: () => void; onSaved: (id: string) => void }) {
  const t = useTheme();
  const chats = useChats((s) => s.chats);
  const saveFolder = useChats((s) => s.saveFolder);
  const [name, setName] = useState(folder?.name ?? '');
  const [emoji, setEmoji] = useState(folder?.emoji ?? LIST_EMOJIS[0]);
  const [picked, setPicked] = useState<string[]>(() => (folder ? chats.filter((c) => inFolder(folder, c)).map((c) => c.id) : preselect ? [preselect] : []));
  const choices = chats.filter((c) => !c.request);
  const save = () => {
    const clean = name.trim();
    // An automatic list (Business) keeps out the chats you unticked.
    const hidden = folder?.auto ? choices.filter((c) => isBusinessChat(c) && !picked.includes(c.id)).map((c) => c.id) : undefined;
    const id = saveFolder({ id: folder?.id, name: clean, emoji, chatIds: picked, hidden });
    toast(folder ? `${clean} updated` : `${clean} added to your lists`, emoji);
    onSaved(id);
    onClose();
  };
  return (
    <Sheet
      title={folder ? 'Edit list' : 'New list'}
      onClose={onClose}
      footer={<Button title={folder ? 'Save list' : 'Create list'} variant="brand" full disabled={!name.trim()} onPress={save} />}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Project team, Church, Family" maxLength={24} />
      <SheetSection title="Emoji">
        <View style={styles.emojiRow}>
          {LIST_EMOJIS.map((e) => (
            <Tap
              key={e}
              onPress={() => setEmoji(e)}
              accessibilityRole="button"
              accessibilityLabel={`Use ${e}`}
              accessibilityState={{ selected: e === emoji }}
              style={[styles.emoji, { backgroundColor: e === emoji ? t.primarySoft : t.surfaceAlt, borderColor: e === emoji ? t.primary : 'transparent' }]}>
              <Text style={{ fontSize: 20 }}>{e}</Text>
            </Tap>
          ))}
        </View>
      </SheetSection>
      <SheetSection title={`Chats · ${picked.length}`}>
        {choices.map((c) => {
          const on = picked.includes(c.id);
          return (
            <Tap
              key={c.id}
              scaleTo={0.99}
              onPress={() => setPicked((list) => (list.includes(c.id) ? list.filter((x) => x !== c.id) : [...list, c.id]))}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={styles.pickRow}>
              <ChatAvatar chat={c} size={38} />
              <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                {chatTitle(c)}
              </Text>
              <Icon name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} tint={on ? t.primary : t.textFaint} />
            </Tap>
          );
        })}
      </SheetSection>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg, marginHorizontal: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, overflow: 'hidden' },
  dot: { minWidth: 12, width: 12, height: 12, borderRadius: 6, paddingHorizontal: 0 },
  online: { position: 'absolute', right: 1, bottom: 1, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  filters: { gap: 8, paddingHorizontal: 14, paddingBottom: 10, alignItems: 'center' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 40, paddingHorizontal: 24 },
  footnote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 18, marginHorizontal: 20, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8 },
  archiveIcon: { width: 52, alignItems: 'center', justifyContent: 'center' },
  archiveHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 10 },
  back: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  menuHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  emoji: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
});
