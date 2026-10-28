import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { communityById, firstName, people } from '@/data/chat';
import { docById } from '@/data/library';
import { toTrusted, zonedDate } from '@/lib/clock';
import { clockTime } from '@/lib/format';
import { useChats, type Chat, type Message } from '@/store/chats';
import { brandGlow, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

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

function ChatRow({ chat, selected, onPress }: { chat: Chat; selected?: boolean; onPress: () => void }) {
  const t = useTheme();
  const messages = useChats((s) => s.messages[chat.id]);
  const typing = useChats((s) => s.typing[chat.id]);
  const last = messages?.[messages.length - 1];
  const community = chat.communityId ? communityById(chat.communityId) : undefined;
  const unread = chat.unread > 0;

  let prefix = '';
  if (last && last.from !== 'me' && last.from !== 'system' && chat.kind !== 'dm') prefix = `${firstName(last.from)}: `;

  return (
    <Tap
      scaleTo={0.99}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={chatTitle(chat)}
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
            {last?.from === 'me' && <StatusTicks status={last.status} />}
            <Text variant="small" numberOfLines={1} style={{ flex: 1, color: typing ? t.primary : unread ? t.text : t.textMuted }}>
              {typing ? `${firstName(typing)} is typing…` : last ? `${prefix}${messageSummary(last)}` : ''}
            </Text>
          </View>
          {chat.muted && <Icon name="volume-mute" size={14} color="textFaint" />}
          {chat.pinned && !unread && <Icon name="pin" size={14} color="textFaint" />}
          {unread && (
            <View style={[styles.badge, chat.muted && { backgroundColor: t.textFaint }]}>
              {!chat.muted && <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
              <Text variant="caption" style={{ color: '#fff', fontSize: 10, letterSpacing: 0 }}>
                {chat.unread}
              </Text>
            </View>
          )}
        </View>
      </View>
    </Tap>
  );
}

type Filter = 'all' | 'unread' | 'groups' | 'direct';

export function ChatList({ selectedId, onOpen, query }: { selectedId?: string; onOpen: (chatId: string) => void; query: string }) {
  const t = useTheme();
  const chats = useChats((s) => s.chats);
  const [filter, setFilter] = useState<Filter>('all');

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = chats.filter((c) => {
      if (filter === 'unread' && c.unread === 0) return false;
      if (filter === 'groups' && c.kind === 'dm') return false;
      if (filter === 'direct' && c.kind !== 'dm') return false;
      if (q && !chatTitle(c).toLowerCase().includes(q) && !c.title.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...filtered.filter((c) => c.pinned), ...filtered.filter((c) => !c.pinned)];
  }, [chats, filter, query]);

  const unreadCount = chats.filter((c) => c.unread > 0).length;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={{ flexGrow: 0, flexShrink: 0 }}>
        <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label={`Unread ${unreadCount || ''}`.trim()} selected={filter === 'unread'} onPress={() => setFilter('unread')} />
        <Chip label="Groups" selected={filter === 'groups'} onPress={() => setFilter('groups')} />
        <Chip label="Direct" selected={filter === 'direct'} onPress={() => setFilter('direct')} />
      </ScrollView>
      <ScrollView contentContainerStyle={{ paddingBottom: 140 }} showsVerticalScrollIndicator={false}>
        {list.map((chat) => (
          <ChatRow key={chat.id} chat={chat} selected={chat.id === selectedId} onPress={() => onOpen(chat.id)} />
        ))}
        {list.length === 0 && (
          <View style={styles.empty}>
            <Text style={{ fontSize: 36 }}>💬</Text>
            <Text variant="small" color="textMuted">
              No chats here yet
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
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg, marginHorizontal: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, overflow: 'hidden' },
  online: { position: 'absolute', right: 1, bottom: 1, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  filters: { gap: 8, paddingHorizontal: 14, paddingBottom: 10, alignItems: 'center' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 40 },
  footnote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 18, marginHorizontal: 20, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8 },
});
