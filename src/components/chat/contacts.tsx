import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { NewGroupSheet } from '@/components/chat/group-sheets';
import { shareLink } from '@/components/share-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { people, peopleYouMayKnow, phoneContacts } from '@/data/chat';
import { me } from '@/data/user';
import { isLive } from '@/lib/backend/config';
import { isProfileId } from '@/lib/chat/rows';
import { inviteLink } from '@/lib/share';
import { useChats } from '@/store/chats';
import { fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Your phone contacts matched to Campus Hub, people you may know, and invites. */
/** `header` scrolls with the list (phones: the search and section switch, so more fits on screen). */
export function ContactsView({ onMessage, onOpenChat, query, header }: { onMessage: (personId: string) => void; onOpenChat: (chatId: string) => void; query: string; header?: ReactNode }) {
  const t = useTheme();
  const allowed = useChats((s) => s.contactsAllowed);
  const allow = useChats((s) => s.allowContacts);
  const [added, setAdded] = useState<Record<string, boolean>>({});
  const [newGroup, setNewGroup] = useState(false);
  const q = query.trim().toLowerCase();
  const match = (name: string) => !q || name.toLowerCase().includes(q);

  // Starting a group works whether or not you’ve shared your contacts.
  const newGroupRow = (
    <>
      <Tap scaleTo={0.99} onPress={() => setNewGroup(true)} accessibilityRole="button" style={styles.newGroup}>
        <View style={[styles.newGroupIcon, { backgroundColor: t.primary }]}>
          <Icon name="people" size={20} tint="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="title">New group</Text>
          <Text variant="small" color="textMuted">
            Study group, hostel floor, project team
          </Text>
        </View>
        <Icon name="chevron-forward" size={16} color="textMuted" />
      </Tap>
      {newGroup && <NewGroupSheet onClose={() => setNewGroup(false)} onCreated={onOpenChat} />}
    </>
  );

  if (!allowed) {
    return (
      <ScrollView contentContainerStyle={{ padding: 14, paddingTop: header ? 0 : 14, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">
        {header && <View style={{ marginHorizontal: -14 }}>{header}</View>}
        {newGroupRow}
        <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.permission}>
          <View style={[styles.glow, { backgroundColor: palette.ember, width: 240, height: 240, right: -80, top: -110, opacity: 0.5 }]} />
          <Stripes color="rgba(255,255,255,0.045)" />
          <Text style={{ fontSize: 44 }}>📇</Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 28, color: '#fff' }}>Find your people on campus</Text>
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)' }}>
            Allow contacts to see which friends already use Campus Hub. Numbers are checked privately on your phone — we never show your contacts to anyone else.
          </Text>
          <Button title="Allow contacts" variant="accent" icon="people" onPress={allow} />
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>
            You can turn this off anytime in Settings.
          </Text>
        </LinearGradient>
      </ScrollView>
    );
  }

  // Live: the people you already share chats and groups with (matching phone numbers isn't built yet,
  // so the sample contacts, suggestions and invites stay in mock mode).
  const onHub: { id: string; name: string; personId?: string }[] = isLive
    ? Object.values(people)
        .filter((p) => isProfileId(p.id) && match(p.name))
        .map((p) => ({ id: p.id, name: p.name, personId: p.id }))
    : phoneContacts.filter((c) => c.personId && match(c.name));
  const invite = isLive ? [] : phoneContacts.filter((c) => !c.personId && match(c.name));
  const suggestions = isLive ? [] : peopleYouMayKnow.filter((s) => match(people[s.personId].name));

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 140, gap: 6 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {header && <View style={{ marginHorizontal: -12 }}>{header}</View>}
      {newGroupRow}
      <Section title={`On Campus Hub · ${onHub.length}`} />
      {onHub.map((c, i) => {
        const p = people[c.personId!];
        return (
          <Animated.View key={c.id} entering={FadeInDown.delay(i * 40).duration(220)}>
            <Tap scaleTo={0.99} onPress={() => onMessage(p.id)} style={styles.row}>
              <Avatar photo={p.avatar} initials={p.initials} size={46} gradient="flame" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {c.name}
                </Text>
                <Text variant="small" color="textMuted" numberOfLines={1}>
                  {p.meta}
                </Text>
              </View>
              <Tap onPress={() => onMessage(p.id)} style={[styles.iconBtn, { backgroundColor: t.primarySoft }]} accessibilityLabel={`Message ${c.name}`}>
                <Icon name="chatbubble-ellipses" size={18} color="primary" />
              </Tap>
            </Tap>
          </Animated.View>
        );
      })}

      {suggestions.length > 0 && <Section title="People you may know" />}
      {suggestions.map((s) => {
        const p = people[s.personId];
        const on = added[s.personId];
        return (
          <View key={s.personId} style={styles.row}>
            <Avatar photo={p.avatar} initials={p.initials} size={46} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {p.name}
              </Text>
              <Text variant="small" color="textMuted" numberOfLines={1}>
                {s.reason}
              </Text>
            </View>
            <Button
              title={on ? 'Added' : 'Add'}
              size="sm"
              variant={on ? 'secondary' : 'inverse'}
              icon={on ? 'checkmark' : 'person-add'}
              onPress={() => {
                setAdded({ ...added, [s.personId]: !on });
                if (!on) toast(`${p.name.split(' ')[0]} added to your contacts`, '✨');
              }}
            />
          </View>
        );
      })}

      {invite.length > 0 && <Section title="Invite to Campus Hub" />}
      {invite.map((c) => (
        <View key={c.id} style={styles.row}>
          <View style={[styles.initials, { backgroundColor: t.surfaceAlt }]}>
            <Text variant="title" color="textMuted">
              {c.name.replace(/[^A-Za-z ]/g, '').trim()[0]}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {c.name}
            </Text>
            <Text variant="small" color="textMuted">
              {c.phone}
            </Text>
          </View>
          <Button
            title="Invite"
            size="sm"
            variant="secondary"
            icon="share-outline"
            // The share sheet lets you pick SMS or WhatsApp; numbers stay on your phone.
            onPress={() =>
              shareLink({
                title: 'Join me on Campus Hub',
                text: `Hey ${c.name.replace(/[^\p{L} ]/gu, '').trim().split(' ')[0]}! I’m on Campus Hub — RSU’s app for food, deliveries, chats and past questions. Join me:`,
                url: inviteLink(me.id),
              })
            }
          />
        </View>
      ))}
    </ScrollView>
  );
}

function Section({ title }: { title: string }) {
  return (
    <Text variant="caption" color="textFaint" style={{ marginTop: 12, marginBottom: 2, marginLeft: 6 }}>
      {title}
    </Text>
  );
}

const styles = StyleSheet.create({
  newGroup: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 10 },
  newGroupIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  permission: { borderRadius: radius.xxl, padding: 22, gap: 12, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 8, borderRadius: radius.lg },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  initials: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
});
