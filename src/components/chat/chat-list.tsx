import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ActionSheet, contextMenu, longPressHaptic, type SheetAction } from '@/components/ui/action-sheet';
import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { communityById, firstName, people } from '@/data/chat';
import { docById } from '@/data/library';
import { useOnChange } from '@/hooks/use-on-change';
import { toTrusted, zonedDate } from '@/lib/clock';
import { clockTime } from '@/lib/format';
import { isUnread, useChats, type Chat, type Message } from '@/store/chats';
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
    default:
      return msg.text ?? '';
  }
}

export function ChatAvatar({ chat, size = 52 }: { chat: Chat; size?: number }) {
  const t = useTheme();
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
      {chat.online && <View style={[styles.online, { borderColor: t.surface, backgroundColor: t.success }]} />}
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
  const last = messages?.[messages.length - 1];
  const community = chat.communityId ? communityById(chat.communityId) : undefined;
  const unread = isUnread(chat);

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
          <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
            {chatTitle(chat)}
          </Text>
          {last && (
            <Text variant="small" style={{ fontSize: 12, color: unread ? t.primary : t.textFaint }}>
              {formatChatTime(last.at)}
            </Text>
          )}
        </View>
        {community && chat.kind !== 'dm' && (
          <Text variant="small" numberOfLines={1} style={{ fontSize: 11, color: t.textFaint }}>
            {chat.kind === 'announcement' ? '📣 Announcements' : `in ${community.name}`}
          </Text>
        )}
        <View style={styles.line}>
          <View style={[styles.line, { flex: 1, gap: 4 }]}>
            {last?.from === 'me' && !last.deleted && <StatusTicks status={last.status} />}
            <Text variant="small" numberOfLines={1} style={{ flex: 1, color: typing ? t.primary : unread ? t.text : t.textMuted }}>
              {typing ? `${firstName(typing)} is typing…` : last ? `${prefix}${messageSummary(last)}` : ''}
            </Text>
          </View>
          {archivedTag && chat.archived && <Icon name="archive-outline" size={14} color="textFaint" />}
          {chat.muted && <Icon name="volume-mute" size={14} color="textFaint" />}
          {chat.pinned && !unread && <Icon name="pin" size={14} color="textFaint" />}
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
  const community = chat.communityId ? communityById(chat.communityId) : undefined;
  const sub =
    chat.kind === 'dm'
      ? chat.online
        ? 'online'
        : (chat.lastSeen ?? 'Direct message')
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

type Filter = 'all' | 'unread' | 'favourites' | 'groups' | 'direct';

export function ChatList({ selectedId, onOpen, query, header }: { selectedId?: string; onOpen: (chatId: string) => void; query: string; header?: ReactNode }) {
  const t = useTheme();
  const chats = useChats((s) => s.chats);
  const blocked = useChats((s) => s.blocked);
  const updateChat = useChats((s) => s.updateChat);
  const markRead = useChats((s) => s.markRead);
  const toggleBlock = useChats((s) => s.toggleBlock);
  const leaveGroup = useChats((s) => s.leaveGroup);
  const deleteChat = useChats((s) => s.deleteChat);
  const restoreChat = useChats((s) => s.restoreChat);
  const [filter, setFilter] = useState<Filter>('all');
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const searching = query.trim().length > 0;

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = archiveOpen ? 'all' : filter;
    const filtered = chats.filter((c) => {
      // Search looks everywhere, archive included; otherwise archived chats only show in the archive.
      if (!q && !!c.archived !== archiveOpen) return false;
      if (active === 'unread' && !isUnread(c)) return false;
      if (active === 'favourites' && !c.favorite) return false;
      if (active === 'groups' && c.kind === 'dm') return false;
      if (active === 'direct' && c.kind !== 'dm') return false;
      if (q && !chatTitle(c).toLowerCase().includes(q) && !c.title.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...filtered.filter((c) => c.pinned), ...filtered.filter((c) => !c.pinned)];
  }, [chats, filter, query, archiveOpen]);

  const archived = chats.filter((c) => c.archived);
  const archivedUnread = archived.filter(isUnread).length;
  // Unarchiving the last chat takes you back to the main list.
  useOnChange(archived.length === 0, (none) => {
    if (none) setArchiveOpen(false);
  });
  const unreadCount = chats.filter((c) => isUnread(c) && !c.archived).length;
  const pinnedCount = chats.filter((c) => c.pinned).length;
  const menuChat = menuId ? chats.find((c) => c.id === menuId) : undefined;

  /** What a long-press on a chat offers — the WhatsApp set, with Undo for the things people regret. */
  const actionsFor = (c: Chat): SheetAction[] => {
    const name = chatTitle(c);
    const unread = isUnread(c);
    const list: SheetAction[] = [];
    if (!c.archived) {
      list.push({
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
    list.push({
      icon: unread ? 'mail-open-outline' : 'mail-unread-outline',
      label: unread ? 'Mark as read' : 'Mark as unread',
      onPress: () => (unread ? markRead(c.id) : updateChat(c.id, { markedUnread: true })),
    });
    list.push({
      icon: c.muted ? 'notifications-outline' : 'notifications-off-outline',
      label: c.muted ? 'Unmute' : 'Mute',
      detail: c.muted ? undefined : 'No sounds or pop-ups — messages still arrive',
      onPress: () => {
        updateChat(c.id, { muted: !c.muted });
        toast(c.muted ? `${name} unmuted` : `${name} muted`, c.muted ? '🔔' : '🔕');
      },
    });
    list.push({
      icon: c.favorite ? 'heart' : 'heart-outline',
      label: c.favorite ? 'Remove from favourites' : 'Add to favourites',
      detail: c.favorite ? undefined : 'Find it fast under Favourites',
      onPress: () => {
        updateChat(c.id, { favorite: !c.favorite });
        toast(c.favorite ? 'Removed from favourites' : 'Added to favourites', '❤️');
      },
    });
    list.push({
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
      list.push(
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
      list.push({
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
    list.push({
      icon: 'trash-outline',
      label: 'Delete chat',
      danger: true,
      onPress: () => {
        const index = chats.findIndex((x) => x.id === c.id);
        deleteChat(c.id);
        toast('Chat deleted', '🗑️', { label: 'Undo', onPress: () => restoreChat(c, index) });
      },
    });
    return list;
  };

  const empty = archiveOpen
    ? { emoji: '🗂️', text: 'No archived chats' }
    : searching
      ? { emoji: '🔎', text: `No chats match “${query.trim()}”` }
      : filter === 'unread'
        ? { emoji: '✅', text: 'You’re all caught up' }
        : filter === 'favourites'
          ? { emoji: '❤️', text: 'No favourites yet — long-press a chat to add it' }
          : { emoji: '💬', text: 'No chats here yet' };

  const chrome =
    archiveOpen && !searching ? (
      <View style={styles.archiveHead}>
        <Tap onPress={() => setArchiveOpen(false)} accessibilityRole="button" accessibilityLabel="Back to all chats" hitSlop={8} style={[styles.back, { backgroundColor: t.surfaceAlt }]}>
          <Icon name="arrow-back" size={18} color="text" />
        </Tap>
        <View style={{ flex: 1 }}>
          <Text variant="title">Archived</Text>
          <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
            Chats stay here when new messages arrive. Long-press one to unarchive it.
          </Text>
        </View>
      </View>
    ) : (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={{ flexGrow: 0, flexShrink: 0 }}>
        <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label={`Unread ${unreadCount || ''}`.trim()} selected={filter === 'unread'} onPress={() => setFilter('unread')} />
        <Chip label="Favourites" selected={filter === 'favourites'} onPress={() => setFilter('favourites')} />
        <Chip label="Groups" selected={filter === 'groups'} onPress={() => setFilter('groups')} />
        <Chip label="Direct" selected={filter === 'direct'} onPress={() => setFilter('direct')} />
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
        {!archiveOpen && !searching && filter === 'all' && archived.length > 0 && (
          <Tap scaleTo={0.99} onPress={() => setArchiveOpen(true)} accessibilityRole="button" accessibilityLabel={`Archived chats, ${archived.length}`} style={styles.row}>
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
    </View>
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
});
