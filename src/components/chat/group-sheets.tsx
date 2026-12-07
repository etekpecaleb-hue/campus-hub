import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Toggle } from '@/components/ui/toggle';
import { firstName, people, peopleYouMayKnow, phoneContacts, type CommunityKind } from '@/data/chat';
import { isLive } from '@/lib/backend/config';
import { isProfileId } from '@/lib/chat/rows';
import { useChats, useGroupMembers, useGroupSettings, type Chat, type GroupSettings } from '@/store/chats';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const EMOJIS = ['👥', '📚', '💻', '⚽', '🎉', '🍛', '🎮', '🎵', '🙏🏾', '💼', '🏠', '🚀'];

/** Students you could add: people you chat with, contacts on Campus Hub and suggestions — not official accounts. */
function useAddable(exclude: string[]) {
  const chats = useChats((s) => s.chats);
  const ids = new Set<string>();
  for (const c of chats) if (c.kind === 'dm' && c.personId) ids.add(c.personId);
  if (isLive) {
    // Live: real accounts only — the people you chat with and the people in your groups (staff too).
    for (const id of Object.keys(people)) ids.add(id);
    return [...ids].filter((id) => isProfileId(id) && people[id] && !exclude.includes(id));
  }
  for (const c of phoneContacts) if (c.personId) ids.add(c.personId);
  for (const s of peopleYouMayKnow) ids.add(s.personId);
  return [...ids].filter((id) => people[id] && !people[id].badge && id !== 'me' && !exclude.includes(id));
}

function PeopleList({ ids, picked, onToggle }: { ids: string[]; picked: string[]; onToggle: (id: string) => void }) {
  const t = useTheme();
  if (!ids.length) {
    return (
      <Text variant="small" color="textMuted">
        Everyone you chat with is already here.
      </Text>
    );
  }
  return (
    <View style={{ gap: 4 }}>
      {ids.map((id) => {
        const p = people[id];
        const on = picked.includes(id);
        return (
          <Tap key={id} scaleTo={0.99} onPress={() => onToggle(id)} accessibilityRole="checkbox" aria-checked={on} accessibilityLabel={p.name} style={styles.person}>
            <Avatar photo={p.avatar} initials={p.initials} size={40} gradient="flame" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {p.name}
              </Text>
              <Text variant="small" color="textMuted" numberOfLines={1}>
                {p.meta}
              </Text>
            </View>
            <View style={[styles.check, { borderColor: on ? t.primary : t.border, backgroundColor: on ? t.primary : 'transparent' }]}>
              {on && <Icon name="checkmark" size={14} tint="#fff" />}
            </View>
          </Tap>
        );
      })}
    </View>
  );
}

const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** New group: pick people, then name it. You're its admin. */
export function NewGroupSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (chatId: string) => void }) {
  const createGroup = useChats((s) => s.createGroup);
  const addable = useAddable([]);
  const [step, setStep] = useState<'people' | 'name'>('people');
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState(EMOJIS[0]);

  const create = () => {
    const id = createGroup(name.trim(), emoji, picked);
    toast(`“${name.trim()}” is ready`, emoji);
    onClose();
    onCreated(id);
  };

  return (
    <Sheet
      title={step === 'people' ? 'New group' : 'Name your group'}
      onClose={onClose}
      footer={
        step === 'people' ? (
          <Button title={picked.length ? `Next · ${picked.length} picked` : 'Pick people to add'} icon="arrow-forward" variant="brand" full disabled={!picked.length} onPress={() => setStep('name')} />
        ) : (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Back" variant="secondary" onPress={() => setStep('people')} style={{ flex: 1 }} />
            <Button title="Create group" icon="checkmark" variant="brand" disabled={!name.trim()} onPress={create} style={{ flex: 2 }} />
          </View>
        )
      }>
      {step === 'people' ? (
        <PeopleList ids={addable} picked={picked} onToggle={(id) => setPicked((list) => toggleIn(list, id))} />
      ) : (
        <>
          <Field label="Group name" value={name} onChangeText={setName} placeholder="e.g. CSC 305 study group" maxLength={40} />
          <SheetSection title="Icon">
            <View style={styles.chips}>
              {EMOJIS.map((e) => (
                <Chip key={e} label={e} selected={emoji === e} onPress={() => setEmoji(e)} />
              ))}
            </View>
          </SheetSection>
          <Text variant="small" color="textMuted">
            With {picked.map(firstName).join(', ')}. You’ll be the admin — you can change who sends messages and who adds people.
          </Text>
        </>
      )}
    </Sheet>
  );
}

/** Add people to a group you're in (if its rules let you). */
export function AddMembersSheet({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const addMembers = useChats((s) => s.addMembers);
  const members = useGroupMembers(chat.id);
  const addable = useAddable(members.map((m) => m.personId));
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <Sheet
      title={`Add to ${chat.title}`}
      onClose={onClose}
      footer={
        <Button
          title={picked.length ? `Add ${picked.length}` : 'Pick people to add'}
          icon="person-add"
          variant="brand"
          full
          disabled={!picked.length}
          onPress={() => {
            addMembers(chat.id, picked);
            toast(`Added ${picked.map(firstName).join(', ')}`, '➕');
            onClose();
          }}
        />
      }>
      <PeopleList ids={addable} picked={picked} onToggle={(id) => setPicked((list) => toggleIn(list, id))} />
    </Sheet>
  );
}

const RULES: { key: Exclude<keyof GroupSettings, 'approveJoins'>; label: string }[] = [
  { key: 'send', label: 'Send messages' },
  { key: 'editInfo', label: 'Edit group info' },
  { key: 'addMembers', label: 'Add people' },
];

/** Who can do what. Admins change it; everyone else sees it. */
export function GroupSettingsSheet({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const t = useTheme();
  const settings = useGroupSettings(chat.id);
  const members = useGroupMembers(chat.id);
  const update = useChats((s) => s.updateGroupSettings);
  const admins = members.filter((m) => m.admin);
  const amAdmin = admins.some((m) => m.personId === 'me');
  const askAdmin = () => toast(`Only admins can change this — ask ${admins.map((m) => firstName(m.personId)).join(' or ') || 'an admin'}`, '🛡️');

  return (
    <Sheet title="Group permissions" onClose={onClose}>
      {!amAdmin && (
        <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
          <Icon name="shield-checkmark-outline" size={16} color="textMuted" />
          <Text variant="small" color="textMuted" style={{ flex: 1 }}>
            Only admins can change these. Admins: {admins.map((m) => (m.personId === 'me' ? 'You' : firstName(m.personId))).join(', ') || 'none yet'}.
          </Text>
        </View>
      )}
      {RULES.map((r) => (
        <SheetSection key={r.key} title={r.label}>
          <View style={styles.chips}>
            {(['all', 'admins'] as const).map((who) => (
              <Chip
                key={who}
                label={who === 'all' ? 'All members' : 'Only admins'}
                selected={settings[r.key] === who}
                onPress={() => (amAdmin ? update(chat.id, { [r.key]: who }) : askAdmin())}
              />
            ))}
          </View>
        </SheetSection>
      ))}
      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">Approve new members</Text>
          <Text variant="small" color="textMuted">
            People who join with the invite link wait for an admin
          </Text>
        </View>
        <Toggle value={settings.approveJoins} onValueChange={(v) => (amAdmin ? update(chat.id, { approveJoins: v }) : askAdmin())} />
      </View>
    </Sheet>
  );
}

const KINDS: { kind: CommunityKind; label: string; detail: string }[] = [
  { kind: 'Interest', label: 'Interest', detail: 'A club, a hobby, a fan base' },
  { kind: 'Organization', label: 'Organization', detail: 'An association, a fellowship, a business' },
];

/** Start a community: you run it, with an Announcements channel and a general group to begin. */
export function NewCommunitySheet({ onClose, onCreated }: { onClose: () => void; onCreated: (communityId: string) => void }) {
  const createCommunity = useChats((s) => s.createCommunity);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [emoji, setEmoji] = useState('🚀');
  const [kind, setKind] = useState<CommunityKind>('Interest');

  const create = () => {
    const id = createCommunity({ name: name.trim(), description: description.trim() || `Welcome to ${name.trim()}!`, emoji, kind });
    toast(`${name.trim()} is live — invite people from its page`, emoji);
    onClose();
    onCreated(id);
  };

  return (
    <Sheet title="New community" onClose={onClose} footer={<Button title="Create community" icon="people" variant="brand" full disabled={!name.trim()} onPress={create} />}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. RSU Photography Club" maxLength={40} />
      <Field label="What it’s about" value={description} onChangeText={setDescription} placeholder="Who should join, and what happens here" multiline maxLength={200} />
      <SheetSection title="Icon">
        <View style={styles.chips}>
          {EMOJIS.map((e) => (
            <Chip key={e} label={e} selected={emoji === e} onPress={() => setEmoji(e)} />
          ))}
        </View>
      </SheetSection>
      <SheetSection title="Kind">
        {KINDS.map((k) => (
          <Tap key={k.kind} scaleTo={0.99} onPress={() => setKind(k.kind)} accessibilityRole="radio" aria-checked={kind === k.kind} style={styles.person}>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{k.label}</Text>
              <Text variant="small" color="textMuted">
                {k.detail}
              </Text>
            </View>
            <Icon name={kind === k.kind ? 'radio-button-on' : 'radio-button-off'} size={22} color={kind === k.kind ? 'primary' : 'textMuted'} />
          </Tap>
        ))}
        <Text variant="small" color="textFaint">
          Official communities — faculties, halls, departments — come from the school and join you automatically.
        </Text>
      </SheetSection>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, borderRadius: radius.md },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
