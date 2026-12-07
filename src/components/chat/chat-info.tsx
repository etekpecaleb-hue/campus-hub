import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { callFor } from '@/components/call/call-host';
import { ChatAvatar, chatTitle } from '@/components/chat/chat-list';
import { AddMembersSheet, GroupSettingsSheet } from '@/components/chat/group-sheets';
import { BookCover } from '@/components/library/book-cover';
import { ReportSheet } from '@/components/report-sheet';
import { shareLink } from '@/components/share-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Icon, type IconName } from '@/components/ui/icon';
import { Divider } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { PhotoViewer } from '@/components/ui/photo-viewer';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { abouts, communityById, firstName, groupDetails, groupsInCommon, people, personName, phoneContactFor, type GroupMember } from '@/data/chat';
import { docById } from '@/data/library';
import { ChatError, chatMessage, reportChatPerson, reportWholeChat } from '@/lib/chat';
import { inviteLink, profileLink } from '@/lib/share';
import { useCall } from '@/store/calls';
import { chatOnServer, useChats, useGroupMembers, useGroupSettings, type Chat } from '@/store/chats';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const DISAPPEARING: NonNullable<Chat['disappearing']>[] = ['off', '24h', '7d', '90d'];
const DISAPPEARING_LABEL = { off: 'Off', '24h': '24 hours', '7d': '7 days', '90d': '90 days' } as const;

type Props = {
  chatId: string;
  onClose: () => void;
  /** Panel = desktop side panel (close button); screen = phone (back button). */
  mode: 'panel' | 'screen';
  onOpenChat: (chatId: string) => void;
};

/** WhatsApp-style Contact info / Group info for a chat. */
/** Live: a report goes to the campus moderators; if it can't be sent, say so. */
function sendReport(work: Promise<unknown>) {
  void work.catch((e) => toast(e instanceof ChatError ? chatMessage(e.code) : 'Couldn’t send the report — try again', '⚠️'));
}

export function ChatInfo({ chatId, onClose, mode, onOpenChat }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const chat = useChats((s) => s.chats.find((c) => c.id === chatId));
  if (!chat) return null;
  const isDm = chat.kind === 'dm';

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <View style={[styles.bar, { paddingTop: mode === 'screen' ? insets.top + 8 : 12, borderColor: t.border, backgroundColor: t.surface }]}>
        <Tap onPress={onClose} accessibilityLabel={mode === 'panel' ? 'Close' : 'Back'} style={[styles.barBtn, { backgroundColor: t.surfaceAlt }]}>
          <Icon name={mode === 'panel' ? 'close' : 'chevron-back'} size={20} />
        </Tap>
        <Text variant="h3" style={{ flex: 1 }}>
          {isDm ? 'Contact info' : chat.kind === 'announcement' ? 'Announcements info' : 'Group info'}
        </Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} showsVerticalScrollIndicator={false}>
        {isDm ? <PersonInfo chat={chat} onOpenChat={onOpenChat} onClose={onClose} /> : <GroupInfo chat={chat} onClose={onClose} />}
      </ScrollView>
    </View>
  );
}

// ── Person ──────────────────────────────────────────────────────────────────

function PersonInfo({ chat, onOpenChat, onClose }: { chat: Chat; onOpenChat: (chatId: string) => void; onClose: () => void }) {
  const t = useTheme();
  const personId = chat.personId!;
  const person = people[personId];
  const about = abouts[personId];
  const contact = phoneContactFor(personId);
  const blocked = useChats((s) => !!s.blocked[personId]);
  const toggleBlock = useChats((s) => s.toggleBlock);
  const clearChat = useChats((s) => s.clearChat);
  const deleteChat = useChats((s) => s.deleteChat);
  const updateChat = useChats((s) => s.updateChat);
  const allChats = useChats((s) => s.chats);
  const common = groupsInCommon(personId).filter((id) => allChats.some((c) => c.id === id));
  const name = firstName(personId);
  const student = !person?.badge;
  const startCall = useCall((s) => s.start);
  const setSearching = useChats((s) => s.setSearching);
  // Back in the conversation, the search bar is waiting.
  const searchChat = () => {
    setSearching(chat.id);
    onClose();
  };
  const photo = chat.photo ?? person?.avatar;
  const [viewing, setViewing] = useState(false);
  const [reporting, setReporting] = useState(false);

  return (
    <>
      <Animated.View entering={FadeInDown.duration(220)} style={[styles.hero, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Tap onPress={() => setViewing(true)} disabled={!photo} scaleTo={0.97} accessibilityLabel="View profile photo">
          <Avatar photo={chat.photo ?? person?.avatar} initials={person?.initials ?? '?'} size={112} gradient="flame" ring={!!chat.online} />
        </Tap>
        <Text style={[styles.name, { color: t.text }]}>{person?.name ?? chat.title}</Text>
        <Text color="textMuted">{person?.handle}</Text>
        <View style={[styles.inline, { flexWrap: 'wrap', justifyContent: 'center' }]}>
          {student ? (
            <Badge label="Verified student" tone="trust" icon="shield-checkmark" />
          ) : (
            <Badge label={person?.badge === 'vendor' ? 'Verified vendor' : person?.badge === 'club' ? 'Club' : 'Official'} tone="trust" icon="shield-checkmark" />
          )}
          {chat.online ? <Badge label="Online" tone="success" icon="radio" /> : chat.lastSeen ? <Badge label={chat.lastSeen} tone="neutral" /> : null}
        </View>
        <View style={[styles.phone, { backgroundColor: t.surfaceAlt }]}>
          <Icon name={contact ? 'call' : 'lock-closed'} size={15} color={contact ? 'textMuted' : 'trust'} />
          <Text variant="small" color="textMuted" style={{ flex: 1 }}>
            {contact ? `${contact.phone} · saved as “${contact.name}”` : 'Phone number hidden — only shared between saved contacts'}
          </Text>
        </View>
      </Animated.View>

      <ActionRow
        actions={[
          { icon: 'call-outline', label: 'Audio', onPress: () => (blocked ? toast(`Unblock ${name} to call`, '🚫') : startCall(callFor(chat, 'voice'))) },
          { icon: 'videocam-outline', label: 'Video', onPress: () => (blocked ? toast(`Unblock ${name} to call`, '🚫') : startCall(callFor(chat, 'video'))) },
          { icon: 'search-outline', label: 'Search', onPress: () => searchChat() },
          {
            icon: 'share-social-outline',
            label: 'Share',
            onPress: () => shareLink({ title: person?.name ?? chat.title, text: `${person?.name ?? chat.title} on Campus Hub`, url: profileLink(personId) }),
          },
        ]}
      />

      {about && (
        <Section title="About">
          <Text>{about.text}</Text>
          <Text variant="small" color="textFaint">
            Updated {about.since}
          </Text>
        </Section>
      )}

      {student && (
        <Section title="On campus">
          <InfoLine icon="school-outline" text={person?.meta ?? 'Rivers State University'} />
          <InfoLine trust icon="shield-checkmark-outline" text="Identity verified with an RSU student ID" />
        </Section>
      )}

      <SharedMedia chatId={chat.id} />

      <Section>
        <ToggleRow icon="notifications-off-outline" label="Mute notifications" value={!!chat.muted} onChange={(v) => updateChat(chat.id, { muted: v })} />
        <Divider />
        <DisappearingRow chat={chat} />
        <Divider />
        <ToggleRow icon="lock-closed-outline" label="Chat lock" detail="Hide this chat behind your phone’s screen lock" value={!!chat.locked} onChange={(v) => updateChat(chat.id, { locked: v })} />
        <Divider />
        <InfoLine icon="key-outline" text="Encryption: end-to-end encryption is planned for launch" />
      </Section>

      {common.length > 0 && (
        <Section title={`${common.length} group${common.length > 1 ? 's' : ''} in common`}>
          {common.map((id) => (
            <CommonGroup key={id} chatId={id} onPress={() => onOpenChat(id)} />
          ))}
        </Section>
      )}

      <Section>
        <ActionLine
          icon={chat.favorite ? 'heart' : 'heart-outline'}
          label={chat.favorite ? 'Remove from favourites' : 'Add to favourites'}
          onPress={() => {
            updateChat(chat.id, { favorite: !chat.favorite });
            toast(chat.favorite ? 'Removed from favourites' : 'Added to favourites', '❤️');
          }}
        />
        <Divider />
        <ActionLine
          icon="ban-outline"
          label={blocked ? `Unblock ${name}` : `Block ${name}`}
          danger
          onPress={() => {
            toggleBlock(personId);
            toast(blocked ? `${name} unblocked` : `${name} blocked — they can’t message you`, '🚫');
          }}
        />
        <Divider />
        <ActionLine icon="flag-outline" label={`Report ${name}`} danger onPress={() => setReporting(true)} />
        <Divider />
        <ActionLine
          icon="trash-outline"
          label="Clear chat"
          danger
          onPress={() => {
            clearChat(chat.id);
            toast('Chat cleared', '🧹');
          }}
        />
        <Divider />
        <ActionLine
          icon="close-circle-outline"
          label="Delete chat"
          danger
          onPress={() => {
            deleteChat(chat.id);
            onClose();
            toast('Chat deleted', '🗑️');
            router.navigate('/chats');
          }}
        />
      </Section>
      {viewing && photo && <PhotoViewer photo={photo} title={person?.name ?? chat.title} onClose={() => setViewing(false)} />}
      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        who={person?.name ?? name}
        target={{ kind: 'account', targetId: personId, excerpt: person?.meta ?? 'Reported from their contact info' }}
        onReport={(reason) => {
          if (chatOnServer(chat.id) && personId) sendReport(reportChatPerson(personId, reason, chat.id));
          toast(`Report sent — campus safety reviews it within 24 hours. You can also block ${name}.`, '🛡️');
        }}
      />
    </>
  );
}

// ── Group / announcements ───────────────────────────────────────────────────

function GroupInfo({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const t = useTheme();
  const updateChat = useChats((s) => s.updateChat);
  const leaveGroup = useChats((s) => s.leaveGroup);
  const community = chat.communityId ? communityById(chat.communityId) : undefined;
  const announcements = chat.kind === 'announcement';
  const details = groupDetails[chat.id];
  const listed = useGroupMembers(chat.id);
  const members: GroupMember[] = listed.length ? listed : [...(community?.admins ?? []).map((personId) => ({ personId, admin: true })), { personId: 'me' }];
  const settings = useGroupSettings(chat.id);
  const amAdmin = members.some((m) => m.personId === 'me' && m.admin);
  const [sheet, setSheet] = useState<'add' | 'rules' | null>(null);
  const addPeople = () =>
    settings.addMembers === 'admins' && !amAdmin
      ? toast(`Only admins can add people here — ask ${members.filter((m) => m.admin).map((m) => firstName(m.personId)).join(' or ')}`, '🛡️')
      : setSheet('add');
  const [query, setQuery] = useState('');
  const [reporting, setReporting] = useState(false);
  const startCall = useCall((s) => s.start);
  const setSearching = useChats((s) => s.setSearching);
  const searchChat = () => {
    setSearching(chat.id);
    onClose();
  };
  const shown = members.filter((m) => !query || personName(m.personId).toLowerCase().includes(query.toLowerCase()));

  return (
    <>
      <Animated.View entering={FadeInDown.duration(220)} style={[styles.hero, { backgroundColor: t.surface, borderColor: t.border }]}>
        <ChatAvatar chat={chat} size={112} />
        <Text style={[styles.name, { color: t.text }]}>{chatTitle(chat)}</Text>
        <Text color="textMuted">
          {announcements ? 'Announcements' : 'Group'} · {(chat.members ?? members.length).toLocaleString()} members
        </Text>
        {community && (
          <Tap
            scaleTo={0.97}
            onPress={() => {
              onClose();
              router.navigate({ pathname: '/chats', params: { community: community.id } });
            }}
            style={[styles.community, { backgroundColor: t.primarySoft }]}>
            <Icon name="people" size={15} color="primary" />
            <Text variant="smallStrong" color="primary">
              Part of {community.name} →
            </Text>
          </Tap>
        )}
      </Animated.View>

      <ActionRow
        actions={[
          { icon: 'call-outline', label: 'Audio', onPress: () => startCall(callFor(chat, 'voice')) },
          { icon: 'videocam-outline', label: 'Video', onPress: () => startCall(callFor(chat, 'video')) },
          ...(announcements ? [] : [{ icon: 'person-add-outline' as IconName, label: 'Add', onPress: addPeople }]),
          { icon: 'search-outline', label: 'Search', onPress: () => searchChat() },
        ]}
      />

      <Section title="Description">
        <Text>{announcements ? `Official updates from ${community?.name ?? 'the community'} admins. Only admins can post here.` : (details?.description ?? 'No description yet.')}</Text>
        {details && (
          <Text variant="small" color="textFaint">
            Created by {personName(details.createdBy)} · {details.createdOn}
          </Text>
        )}
      </Section>

      <SharedMedia chatId={chat.id} />

      <Section>
        <ToggleRow icon="notifications-off-outline" label="Mute notifications" value={!!chat.muted} onChange={(v) => updateChat(chat.id, { muted: v })} />
        <Divider />
        {!announcements && (
          <>
            <DisappearingRow chat={chat} />
            <Divider />
          </>
        )}
        <ActionLine
          icon="settings-outline"
          label="Group permissions"
          detail={
            announcements
              ? 'Only admins can send messages'
              : `${settings.send === 'admins' ? 'Only admins send' : 'Everyone can send'} · ${settings.editInfo === 'admins' ? 'admins edit info' : 'anyone edits info'}${settings.approveJoins ? ' · admins approve new members' : ''}`
          }
          onPress={() => (announcements ? toast('Only community admins post here', '📣') : setSheet('rules'))}
        />
        <Divider />
        <ToggleRow icon="lock-closed-outline" label="Chat lock" value={!!chat.locked} onChange={(v) => updateChat(chat.id, { locked: v })} />
      </Section>

      <Section title={`${(chat.members ?? members.length).toLocaleString()} members`}>
        <View style={[styles.search, { backgroundColor: t.surfaceAlt }]}>
          <Icon name="search" size={16} color="textMuted" />
          <TextInput value={query} onChangeText={setQuery} placeholder="Search members" placeholderTextColor={t.textFaint} style={[styles.searchInput, { color: t.text }]} />
        </View>
        {!announcements && (
          <>
            <ActionLine icon="person-add" label="Add members" accent onPress={addPeople} />
            <ActionLine
              icon="link"
              label="Invite via link"
              accent
              onPress={() => shareLink({ title: chatTitle(chat), text: `Join “${chatTitle(chat)}” on Campus Hub`, url: inviteLink(chat.id) })}
            />
          </>
        )}
        {shown.map((m) => {
          const p = people[m.personId];
          const me = m.personId === 'me';
          return (
            <Animated.View key={m.personId} entering={FadeIn} style={styles.member}>
              <Avatar photo={me ? people.me?.avatar : p?.avatar} initials={me ? 'TA' : (p?.initials ?? '?')} size={42} gradient="flame" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {me ? 'You' : (p?.name ?? m.personId)}
                </Text>
                <Text variant="small" color="textMuted" numberOfLines={1}>
                  {abouts[m.personId]?.text ?? p?.meta ?? ''}
                </Text>
              </View>
              {m.admin && <Badge label="Admin" tone="primary" />}
            </Animated.View>
          );
        })}
        {(chat.members ?? 0) > members.length && (
          <Text variant="small" color="textMuted">
            + {((chat.members ?? 0) - members.length).toLocaleString()} more members
          </Text>
        )}
      </Section>

      <Section>
        {community?.autoJoined && announcements ? (
          <InfoLine trust icon="shield-checkmark-outline" text={`You’re in ${community.name} because of your verified student profile.`} />
        ) : chat.left ? (
          <InfoLine icon="exit-outline" text="You left this group. Old messages stay until you delete the chat." />
        ) : (
          <ActionLine
            icon="exit-outline"
            label={announcements ? 'Leave community' : 'Exit group'}
            danger
            onPress={() => {
              leaveGroup(chat.id);
              toast(announcements ? 'You left the community' : 'You left the group', '👋🏾');
            }}
          />
        )}
        <Divider />
        <ActionLine icon="flag-outline" label={`Report ${announcements ? 'channel' : 'group'}`} danger onPress={() => setReporting(true)} />
      </Section>
      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        who={`The ${announcements ? 'channel' : 'group'}’s admins`}
        target={{ kind: 'group', targetId: chat.id, excerpt: chatTitle(chat) }}
        onReport={(reason) => {
          if (chatOnServer(chat.id)) sendReport(reportWholeChat(chat.id, reason));
          toast('Report sent — campus safety reviews it within 24 hours', '🛡️');
        }}
      />
      {sheet === 'add' && <AddMembersSheet chat={chat} onClose={() => setSheet(null)} />}
      {sheet === 'rules' && <GroupSettingsSheet chat={chat} onClose={() => setSheet(null)} />}
    </>
  );
}

// ── Pieces ──────────────────────────────────────────────────────────────────

function SharedMedia({ chatId }: { chatId: string }) {
  const t = useTheme();
  const messages = useChats((s) => s.messages[chatId]);
  const photos = (messages ?? []).filter((m) => m.kind === 'image' && m.photo);
  const docs = (messages ?? []).filter((m) => m.kind === 'doc' && m.docId);
  const total = photos.length + docs.length;
  return (
    <Section title="Media, links and docs" right={<Text variant="smallStrong" color="primary">{total} →</Text>}>
      {total === 0 ? (
        <Text variant="small" color="textMuted">
          Photos, voice notes and E-Library files you share here will show up in this section.
        </Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {photos.map((m) => (
            <Photo key={m.id} id={m.photo!} requestWidth={88} requestHeight={88} width={84} height={84} radius={radius.md} fallbackGradient="ember" />
          ))}
          {docs.map((m) => {
            const doc = docById(m.docId!);
            return doc ? (
              <Tap key={m.id} onPress={() => router.push(`/library/${doc.id}`)} style={[styles.docThumb, { backgroundColor: t.surfaceAlt }]}>
                <BookCover doc={doc} width={52} />
              </Tap>
            ) : null;
          })}
        </ScrollView>
      )}
    </Section>
  );
}

function DisappearingRow({ chat }: { chat: Chat }) {
  const updateChat = useChats((s) => s.updateChat);
  const current = chat.disappearing ?? 'off';
  return (
    <ActionLine
      icon="timer-outline"
      label="Disappearing messages"
      detail={DISAPPEARING_LABEL[current]}
      onPress={() => {
        const next = DISAPPEARING[(DISAPPEARING.indexOf(current) + 1) % DISAPPEARING.length];
        updateChat(chat.id, { disappearing: next });
        toast(next === 'off' ? 'Disappearing messages off' : `New messages disappear after ${DISAPPEARING_LABEL[next]}`, '⏱️');
      }}
    />
  );
}

function CommonGroup({ chatId, onPress }: { chatId: string; onPress: () => void }) {
  const chat = useChats((s) => s.chats.find((c) => c.id === chatId));
  const members = useGroupMembers(chatId);
  if (!chat) return null;
  return (
    <Tap scaleTo={0.99} onPress={onPress} style={styles.member}>
      <ChatAvatar chat={chat} size={42} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {chatTitle(chat)}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {members.map((m) => (m.personId === 'me' ? 'You' : firstName(m.personId))).join(', ')}
        </Text>
      </View>
    </Tap>
  );
}

function Section({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.section, { backgroundColor: t.surface, borderColor: t.border }]}>
      {(title || right) && (
        <View style={styles.sectionHead}>
          {title && (
            <Text variant="caption" color="textMuted" style={{ flex: 1 }}>
              {title}
            </Text>
          )}
          {right}
        </View>
      )}
      {children}
    </View>
  );
}

function ActionRow({ actions }: { actions: { icon: IconName; label: string; onPress: () => void }[] }) {
  const t = useTheme();
  return (
    <View style={styles.actions}>
      {actions.map((a) => (
        <Tap key={a.label} scaleTo={0.95} onPress={a.onPress} accessibilityLabel={a.label} style={[styles.actionBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Icon name={a.icon} size={22} color="primary" />
          <Text variant="smallStrong">{a.label}</Text>
        </Tap>
      ))}
    </View>
  );
}

/** `trust` paints the icon CaChi blue, for lines about verification and privacy. */
function InfoLine({ icon, text, trust }: { icon: IconName; text: string; trust?: boolean }) {
  return (
    <View style={styles.line}>
      <Icon name={icon} size={18} color={trust ? 'trust' : 'textMuted'} />
      <Text variant="small" color="textMuted" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}

function ActionLine({ icon, label, detail, danger, accent, onPress }: { icon: IconName; label: string; detail?: string; danger?: boolean; accent?: boolean; onPress: () => void }) {
  return (
    <Tap scaleTo={0.99} onPress={onPress} style={styles.line} accessibilityLabel={label}>
      <Icon name={icon} size={20} color={danger ? 'danger' : accent ? 'primary' : 'text'} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong" color={danger ? 'danger' : accent ? 'primary' : 'text'}>
          {label}
        </Text>
        {detail && (
          <Text variant="small" color="textMuted">
            {detail}
          </Text>
        )}
      </View>
    </Tap>
  );
}

function ToggleRow({ icon, label, detail, value, onChange }: { icon: IconName; label: string; detail?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.line}>
      <Icon name={icon} size={20} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        {detail && (
          <Text variant="small" color="textMuted">
            {detail}
          </Text>
        )}
      </View>
      <Toggle value={value} onValueChange={onChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  barBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  hero: { alignItems: 'center', gap: 6, padding: 20, borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth },
  name: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30, textAlign: 'center', marginTop: 6 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  phone: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md, marginTop: 6, alignSelf: 'stretch' },
  community: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, marginTop: 4 },
  actions: { flexDirection: 'row', gap: 8 },
  actionBtn: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  section: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 12 },
  sectionHead: { flexDirection: 'row', alignItems: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, borderRadius: radius.pill, paddingHorizontal: 12 },
  searchInput: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 14, outlineWidth: 0 },
  docThumb: { width: 84, height: 84, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
