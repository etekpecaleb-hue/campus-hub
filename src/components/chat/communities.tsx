import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NewCommunitySheet } from '@/components/chat/group-sheets';
import { EventRow } from '@/components/events/event-card';
import { shareLink } from '@/components/share-sheet';
import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { CircleButton } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { communities, communityById, people, type Community, type CommunityKind } from '@/data/chat';
import { duesForCommunity, duesTotal } from '@/data/dues';
import { useUpcomingEvents } from '@/hooks/use-events';
import { compact, naira } from '@/lib/format';
import { communityLink, inviteLink } from '@/lib/share';
import { useChats } from '@/store/chats';
import { useEvents } from '@/store/events';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const KIND_TONE: Record<CommunityKind, 'primary' | 'violet' | 'accent'> = { Official: 'primary', Interest: 'violet', Organization: 'accent' };
const KIND_ICON = { Official: 'shield-checkmark', Interest: 'heart', Organization: 'flag' } as const;

/** Communities you're in (with their groups) plus ones to discover. */
/** `header` scrolls with the list (phones: the search and section switch, so more fits on screen). */
export function CommunitiesList({ selectedId, onOpen, header }: { selectedId?: string; onOpen: (communityId: string) => void; header?: ReactNode }) {
  const t = useTheme();
  const joined = useChats((s) => s.joined);
  const chats = useChats((s) => s.chats);
  const [creating, setCreating] = useState(false);
  const mine = communities.filter((c) => joined[c.id]);
  const discover = communities.filter((c) => !joined[c.id]);

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 140, gap: 10 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {header && <View style={{ marginHorizontal: -12 }}>{header}</View>}
      <Tap
        scaleTo={0.98}
        onPress={() => setCreating(true)}
        style={[styles.newRow, { borderColor: t.border }]}>
        <View style={styles.newIcon}>
          <LinearGradient colors={brandGlow} style={StyleSheet.absoluteFill} />
          <Icon name="people" size={20} tint="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="title">New community</Text>
          <Text variant="small" color="textMuted">
            Bring related groups together — clubs, courses, associations
          </Text>
        </View>
      </Tap>
      {creating && <NewCommunitySheet onClose={() => setCreating(false)} onCreated={onOpen} />}

      {mine.map((c) => {
        const groupChats = c.groups.filter((g) => chats.some((ch) => ch.id === g.chatId));
        const unread = chats.filter((ch) => ch.communityId === c.id).reduce((n, ch) => n + ch.unread, 0);
        return (
          <Tap
            key={c.id}
            scaleTo={0.99}
            onPress={() => onOpen(c.id)}
            style={[styles.card, { backgroundColor: selectedId === c.id ? t.primarySoft : t.surface, borderColor: t.border }]}>
            <View style={styles.cardHead}>
              <CommunityIcon community={c} size={48} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="title" numberOfLines={1}>
                  {c.name}
                </Text>
                <View style={styles.inline}>
                  <Badge label={c.autoJoined ? 'Auto-joined' : c.kind} tone={KIND_TONE[c.kind]} icon={KIND_ICON[c.kind]} />
                  <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
                    {compact(c.members)} members
                  </Text>
                </View>
              </View>
              {unread > 0 && (
                <View style={styles.unread}>
                  <LinearGradient colors={brandGlow} style={StyleSheet.absoluteFill} />
                  <Text variant="caption" style={{ color: '#fff', fontSize: 10, letterSpacing: 0 }}>
                    {unread}
                  </Text>
                </View>
              )}
            </View>
            <View style={{ gap: 2, paddingLeft: 60 }}>
              {groupChats.slice(0, 3).map((g) => (
                <Text key={g.chatId} variant="small" color="textMuted" numberOfLines={1}>
                  {g.emoji} {g.name}
                </Text>
              ))}
              {c.groups.length > groupChats.length && (
                <Text variant="small" color="primary" style={{ fontSize: 12 }}>
                  +{c.groups.length - groupChats.length} more groups you can join
                </Text>
              )}
            </View>
          </Tap>
        );
      })}

      {discover.length > 0 && (
        <Text variant="caption" color="textFaint" style={{ marginTop: 8, marginLeft: 4 }}>
          Discover on campus
        </Text>
      )}
      {discover.map((c) => (
        <Tap
          key={c.id}
          scaleTo={0.99}
          onPress={() => onOpen(c.id)}
          style={[styles.discover, { backgroundColor: selectedId === c.id ? t.primarySoft : t.surface, borderColor: t.border }]}>
          <Photo id={c.photo} requestWidth={120} requestHeight={80} width={84} height={64} radius={14} fallbackEmoji={c.emoji} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text variant="title" numberOfLines={1}>
              {c.name}
            </Text>
            <Text variant="small" color="textMuted" numberOfLines={2} style={{ fontSize: 12 }}>
              {c.description}
            </Text>
            <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
              {compact(c.members)} members · {c.groups.length} groups
            </Text>
          </View>
        </Tap>
      ))}
    </ScrollView>
  );
}

export function CommunityIcon({ community, size }: { community: Community; size: number }) {
  return (
    <View style={{ width: size, height: size }}>
      <Photo id={community.photo} requestWidth={size} requestHeight={size} width={size} height={size} radius={size * 0.3} fallbackEmoji={community.emoji} />
      <View style={[styles.iconBadge, { width: size * 0.46, height: size * 0.46, borderRadius: size * 0.16 }]}>
        <ArtTile emoji={community.emoji} gradient="ember" size={size * 0.46} radius={size * 0.16} emojiScale={0.55} />
      </View>
    </View>
  );
}

/** A community's home: cover, Announcements, your groups, and groups you can join. */
export function CommunityView({ id, onOpenChat, onBack }: { id: string; onOpenChat: (chatId: string) => void; onBack?: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const community = communityById(id);
  const chats = useChats((s) => s.chats);
  const joined = useChats((s) => s.joined[id]);
  const joinGroup = useChats((s) => s.joinGroup);
  const joinCommunity = useChats((s) => s.joinCommunity);
  const leaveCommunity = useChats((s) => s.leaveCommunity);
  const muteCommunity = useChats((s) => s.muteCommunity);
  const upcoming = useUpcomingEvents().filter((e) => e.event.communityId === id);
  if (!community) return null;
  const mine = chats.filter((c) => c.communityId === community.id);
  const muted = mine.length > 0 && mine.every((c) => c.muted);

  const announcements = community.groups.find((g) => g.announcements)!;
  const groups = community.groups.filter((g) => !g.announcements);
  const inGroup = (chatId: string) => chats.some((c) => c.id === chatId);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.background }} contentContainerStyle={{ paddingBottom: 48 }}>
      <View style={styles.cover}>
        <Photo id={community.photo} requestWidth={720} requestHeight={220} style={StyleSheet.absoluteFill} fallbackEmoji={community.emoji} fallbackGradient="dusk" />
        <LinearGradient colors={['rgba(13,12,29,0.35)', 'rgba(42,20,48,0.92)']} style={StyleSheet.absoluteFill} />
        <Stripes color="rgba(255,255,255,0.05)" />
        {onBack && (
          <View style={{ position: 'absolute', top: insets.top + 10, left: 12 }}>
            <CircleButton icon="chevron-back" label="Back" variant="glass" onPress={onBack} />
          </View>
        )}
        <View style={styles.coverBody}>
          <ArtTile emoji={community.emoji} gradient="ember" size={58} radius={18} />
          <Text style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 31, color: '#fff' }}>{community.name}</Text>
          <View style={styles.inline}>
            <Badge label={community.kind} tone="accent" icon={KIND_ICON[community.kind]} />
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.85)' }}>
              {community.members.toLocaleString()} members · {community.groups.length} groups
            </Text>
          </View>
        </View>
      </View>

      <View style={{ padding: 16, gap: 18 }}>
        <Text color="textMuted">{community.description}</Text>
        {community.autoJoined && (
          <View style={[styles.note, { backgroundColor: t.primarySoft }]}>
            <Icon name="shield-checkmark" size={16} color="primary" />
            <Text variant="small" style={{ flex: 1 }}>
              You were added automatically from your verified student profile. Admins are verified staff and class reps.
            </Text>
          </View>
        )}

        {!joined ? (
          <Button
            title="Join community"
            variant="brand"
            icon="add-circle"
            full
            onPress={() => {
              joinCommunity(community.id);
              toast(`Welcome to ${community.name}! 🎉`, '✨');
            }}
          />
        ) : (
          <View style={styles.actions}>
            <Button
              title="Invite"
              icon="person-add-outline"
              size="sm"
              variant="secondary"
              onPress={() => shareLink({ title: community.name, text: `Join ${community.name} on Campus Hub`, url: inviteLink(community.id) })}
            />
            <Button
              title="Share"
              icon="share-social-outline"
              size="sm"
              variant="secondary"
              onPress={() => shareLink({ title: community.name, text: `${community.name} on Campus Hub`, url: communityLink(community.id) })}
            />
            <Button
              title={muted ? 'Unmute' : 'Mute'}
              icon={muted ? 'notifications-outline' : 'notifications-off-outline'}
              size="sm"
              variant="secondary"
              onPress={() => {
                muteCommunity(community.id, !muted);
                toast(muted ? `${community.name} unmuted` : `Muted every ${community.name} chat`, muted ? '🔔' : '🔕');
              }}
            />
          </View>
        )}

        <Tap
          scaleTo={0.99}
          onPress={() => (inGroup(announcements.chatId) ? onOpenChat(announcements.chatId) : toast('Join the community to see announcements', '📣'))}
          style={[styles.announce, { backgroundColor: t.surface, borderColor: t.border }]}>
          <View style={styles.announceIcon}>
            <LinearGradient colors={brandGlow} style={StyleSheet.absoluteFill} />
            <Icon name="megaphone" size={20} tint="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="title">Announcements</Text>
            <Text variant="small" color="textMuted">
              Only admins post here · {announcements.members.toLocaleString()} members
            </Text>
          </View>
          <Icon name="chevron-forward" size={18} color="textFaint" />
        </Tap>

        {joined && <DuesCard communityId={community.id} />}

        {upcoming.length > 0 && (
          <View style={{ gap: 12 }}>
            <Text variant="caption" color="textFaint">
              Upcoming events
            </Text>
            {upcoming.map((e) => (
              <EventRow key={e.event.id} event={e.event} timing={e.timing} />
            ))}
          </View>
        )}

        <View style={{ gap: 8 }}>
          <Text variant="caption" color="textFaint">
            Groups in this community
          </Text>
          {groups.map((g, i) => {
            const member = inGroup(g.chatId);
            return (
              <Animated.View key={g.chatId} entering={FadeInDown.delay(i * 50).duration(220)}>
                <View style={[styles.group, { backgroundColor: t.surface, borderColor: t.border }]}>
                  <ArtTile emoji={g.emoji} gradient="flame" size={44} radius={14} emojiScale={0.5} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {g.name}
                    </Text>
                    <Text variant="small" color="textMuted">
                      {g.members.toLocaleString()} members
                    </Text>
                  </View>
                  {member ? (
                    <Button title="Open" size="sm" variant="secondary" onPress={() => onOpenChat(g.chatId)} />
                  ) : (
                    <Button
                      title="Join"
                      size="sm"
                      variant="inverse"
                      onPress={() => {
                        const chatId = joinGroup(community.id, g);
                        toast(`Joined ${g.name}`, '🎉');
                        onOpenChat(chatId);
                      }}
                    />
                  )}
                </View>
              </Animated.View>
            );
          })}
        </View>

        <View style={{ gap: 10 }}>
          <Text variant="caption" color="textFaint">
            Admins
          </Text>
          {community.admins.map((a) => {
            const p = people[a];
            return (
              <View key={a} style={styles.inline}>
                <Avatar photo={p?.avatar} initials={p?.initials ?? 'A'} size={36} />
                <View style={{ flex: 1 }}>
                  <Text variant="smallStrong">{p?.name}</Text>
                  <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                    {p?.meta}
                  </Text>
                </View>
                <Badge label="Admin" tone="primary" />
              </View>
            );
          })}
        </View>
        {!community.autoJoined && joined && (
          <Tap
            onPress={() => {
              leaveCommunity(community.id);
              toast(`You left ${community.name} — your DMs stay`, '👋🏾');
            }}>
            <Text variant="smallStrong" color="danger">
              Exit community
            </Text>
          </Tap>
        )}
      </View>
    </ScrollView>
  );
}

/** Association dues, paid in-app with an instant receipt. */
function DuesCard({ communityId }: { communityId: string }) {
  const t = useTheme();
  const dues = duesForCommunity(communityId);
  const receipt = useEvents((s) => (dues ? s.dues[dues.id] : undefined));
  if (!dues) return null;
  return (
    <Tap scaleTo={0.99} onPress={() => router.push(`/dues/${dues.id}`)} style={[styles.dues, { backgroundColor: t.surface, borderColor: receipt ? t.border : t.primary }]}>
      <View style={[styles.announceIcon, { backgroundColor: receipt ? t.successSoft : t.primarySoft }]}>
        <Icon name={receipt ? 'checkmark-circle' : 'wallet'} size={20} color={receipt ? 'success' : 'primary'} />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="title">
          {dues.session} {dues.title.toLowerCase()}
        </Text>
        <Text variant="small" color={receipt ? 'success' : 'textMuted'}>
          {receipt ? `Paid · receipt ${receipt.receipt}` : `${naira(duesTotal(dues))} · due in ${dues.dueInDays} days · instant receipt`}
        </Text>
      </View>
      {receipt ? <Icon name="chevron-forward" size={18} color="textFaint" /> : <Button title="Pay" size="sm" variant="brand" onPress={() => router.push(`/dues/${dues.id}`)} />}
    </Tap>
  );
}

const styles = StyleSheet.create({
  dues: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.xl, borderWidth: 1 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.xl, borderWidth: 1, borderStyle: 'dashed' },
  newIcon: { width: 48, height: 48, borderRadius: 15, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 8 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  unread: { minWidth: 22, height: 22, borderRadius: 11, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  discover: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  iconBadge: { position: 'absolute', right: -4, bottom: -4, borderWidth: 2, borderColor: 'transparent' },
  cover: { height: 240, justifyContent: 'flex-end', overflow: 'hidden' },
  coverBody: { padding: 18, gap: 8 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: radius.lg },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  announce: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  announceIcon: { width: 44, height: 44, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  group: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
});
