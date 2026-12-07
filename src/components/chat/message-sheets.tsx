import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CampusMapView } from '@/components/map/campus-map-view';
import { messageSummary } from '@/components/chat/chat-list';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { confirmNote, dropSpots, placeById, places, type Place, type PlaceKind } from '@/data/campus';
import { people, personName } from '@/data/chat';
import { useNow } from '@/hooks/use-now';
import { chatReceipts, type MessageReceipt } from '@/lib/chat';
import { toTrusted } from '@/lib/clock';
import { clockTime } from '@/lib/format';
import { chatOnServer, useGroupMembers, type Chat, type Message, type Poll, type SharedLocation } from '@/store/chats';
import { usePrivacy } from '@/store/privacy';
import { useProfile } from '@/store/profile';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const hash = (s: string) => {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
};

function PersonRow({ personId, detail }: { personId: string; detail: string }) {
  const person = people[personId];
  const me = useProfile((s) => s.photo);
  return (
    <View style={styles.person}>
      <Avatar photo={personId === 'me' ? me : person?.avatar} initials={person?.initials ?? '?'} size={36} gradient="flame" />
      <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
        {personName(personId)}
      </Text>
      <Text variant="small" color="textMuted">
        {detail}
      </Text>
    </View>
  );
}

/**
 * Message info, like WhatsApp: when your message was delivered and read. In groups, who has read it
 * and who only has it delivered. Read receipts follow your privacy setting in direct messages.
 */
export function MessageInfoSheet({ chat, message, onClose }: { chat: Chat; message: Message; onClose: () => void }) {
  const t = useTheme();
  const now = useNow(15_000);
  const members = useGroupMembers(chat.id);
  const readReceipts = usePrivacy((s) => s.readReceipts);
  const age = now - toTrusted(message.at);
  // Seeded messages were read a little while after sending; fresh ones are read straight away.
  const readAt = message.at + (age > 10 * 60_000 ? (2 + (hash(message.id) % 300)) * 1000 : 2000);
  const waiting = message.status === 'pending' ? 'Waiting for network — it sends by itself when you’re back online.' : message.status === 'sent' ? 'Sent · not delivered yet' : null;

  // Live: who really received and read it (the server's receipts). Mock: the prototype's sample times.
  const live = chatOnServer(chat.id);
  const [receipts, setReceipts] = useState<MessageReceipt[] | null>(null);
  useEffect(() => {
    if (!live || message.status === 'pending') return;
    let open = true;
    chatReceipts(chat.id, message.id)
      .then((list) => open && setReceipts(list))
      .catch(() => undefined);
    return () => {
      open = false;
    };
  }, [live, chat.id, message.id, message.status]);
  const dm = live ? receipts?.[0] : undefined;
  const readTime = live ? dm?.readAt : readAt;
  const deliveredTime = live ? (dm?.deliveredAt ?? dm?.readAt) : message.at + 1000;

  const others = members.filter((m) => m.personId !== 'me');
  const rows = live
    ? (receipts ?? []).flatMap((r) => {
        const at = r.readAt ?? r.deliveredAt;
        return at ? [{ personId: r.personId, at, read: !!r.readAt }] : [];
      })
    : others
        .map((m) => {
          const at = message.at + (1 + (hash(message.id + m.personId) % 25)) * 60_000;
          return { personId: m.personId, at, read: toTrusted(at) <= now };
        })
        .sort((a, b) => a.at - b.at);
  const readBy = rows.filter((r) => r.read);
  const deliveredTo = rows.filter((r) => !r.read);

  return (
    <Sheet title="Message info" onClose={onClose}>
      <View style={[styles.preview, { backgroundColor: t.primary }]}>
        <Text style={{ color: '#fff' }} numberOfLines={4}>
          {messageSummary(message)}
        </Text>
        <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)', alignSelf: 'flex-end' }}>
          Sent {clockTime(message.at)}
        </Text>
      </View>
      {waiting ? (
        <View style={styles.line}>
          <Icon name="time-outline" size={18} color="textMuted" />
          <Text color="textMuted" style={{ flex: 1 }}>
            {waiting}
          </Text>
        </View>
      ) : chat.kind === 'dm' ? (
        <View style={{ gap: 12 }}>
          <View style={styles.line}>
            <Icon name="checkmark-done" size={18} tint={message.status === 'read' && readReceipts ? t.primary : t.textFaint} />
            <Text variant="bodyStrong" style={{ flex: 1 }}>
              Read
            </Text>
            <Text color="textMuted">{message.status === 'read' && readReceipts && readTime ? clockTime(readTime) : '—'}</Text>
          </View>
          <View style={styles.line}>
            <Icon name="checkmark-done" size={18} color="textFaint" />
            <Text variant="bodyStrong" style={{ flex: 1 }}>
              Delivered
            </Text>
            <Text color="textMuted">{deliveredTime ? clockTime(deliveredTime) : '—'}</Text>
          </View>
          {!readReceipts && (
            <Text variant="small" color="textMuted">
              Your read receipts are off, so you don’t see when people read your messages either. Turn them on in Profile → Privacy.
            </Text>
          )}
        </View>
      ) : (
        <View style={{ gap: 16 }}>
          <SheetSection title={`Read by ${readBy.length}`}>
            {readBy.length ? readBy.map((r) => <PersonRow key={r.personId} personId={r.personId} detail={clockTime(r.at)} />) : <Text color="textMuted">Nobody yet</Text>}
          </SheetSection>
          <SheetSection title={`Delivered to ${deliveredTo.length}`}>
            {deliveredTo.length ? deliveredTo.map((r) => <PersonRow key={r.personId} personId={r.personId} detail="Delivered" />) : <Text color="textMuted">Everyone has read it</Text>}
          </SheetSection>
          {(chat.members ?? 0) > others.length + 1 && (
            <Text variant="small" color="textMuted">
              Showing people you know · {chat.members?.toLocaleString()} members in total.
            </Text>
          )}
        </View>
      )}
    </Sheet>
  );
}

const MAX_OPTIONS = 8;

/** Ask the chat something: a question, 2–8 answers, one or several picks. */
export function PollComposer({ onClose, onSend }: { onClose: () => void; onSend: (poll: Poll) => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const unique = new Set(filled.map((o) => o.toLowerCase())).size === filled.length;
  const ready = !!question.trim() && filled.length >= 2 && unique;
  return (
    <Sheet
      title="New poll"
      onClose={onClose}
      footer={
        <Button
          title="Send poll"
          icon="send"
          variant="brand"
          full
          disabled={!ready}
          onPress={() => onSend({ question: question.trim(), multi, options: filled.map((text, i) => ({ id: `o${i + 1}`, text, votes: [] })) })}
        />
      }>
      <Field label="Question" value={question} onChangeText={setQuestion} placeholder="Ask something…" maxLength={140} autoFocus />
      {options.map((o, i) => (
        <Field
          key={i}
          label={`Option ${i + 1}`}
          value={o}
          onChangeText={(v) => setOptions((list) => list.map((x, j) => (j === i ? v : x)))}
          placeholder={i < 2 ? 'Required' : 'Optional'}
          maxLength={60}
          suffix={
            options.length > 2 ? (
              <Tap onPress={() => setOptions((list) => list.filter((_, j) => j !== i))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove option ${i + 1}`}>
                <Icon name="close-circle" size={20} color="textFaint" />
              </Tap>
            ) : undefined
          }
        />
      ))}
      {!unique && (
        <Text variant="small" color="danger">
          Two options say the same thing.
        </Text>
      )}
      {options.length < MAX_OPTIONS && <Button title="Add an option" icon="add" variant="secondary" size="sm" onPress={() => setOptions((list) => [...list, ''])} />}
      <View style={styles.line}>
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">Allow more than one answer</Text>
          <Text variant="small" color="textMuted">
            People can tick several options.
          </Text>
        </View>
        <Toggle value={multi} onValueChange={setMulti} />
      </View>
    </Sheet>
  );
}

/** Who picked what. */
export function PollVotesSheet({ poll, onClose }: { poll: Poll; onClose: () => void }) {
  return (
    <Sheet title="Poll votes" onClose={onClose}>
      <Text variant="title">{poll.question}</Text>
      {poll.options.map((o) => (
        <SheetSection key={o.id} title={`${o.text} · ${o.votes.length}`}>
          {o.votes.length ? o.votes.map((v) => <PersonRow key={v} personId={v} detail={v === 'me' ? 'Your vote' : ''} />) : <Text color="textMuted">No votes</Text>}
        </SheetSection>
      ))}
    </Sheet>
  );
}

const LIVE_FOR = [
  { label: '15 minutes', minutes: 15 },
  { label: '1 hour', minutes: 60 },
  { label: '8 hours', minutes: 480 },
];

/** The campus places, grouped the way people look for them. */
const PLACE_GROUPS: { title: string; kinds: PlaceKind[] }[] = [
  { title: 'Hostels', kinds: ['hostel'] },
  { title: 'Faculties and teaching', kinds: ['academic'] },
  { title: 'Food, sport and services', kinds: ['food', 'sports', 'health', 'bank', 'worship', 'office'] },
  { title: 'Landmarks and gates', kinds: ['landmark', 'gate'] },
];

/**
 * Share where you are: your live location for a while (as the nearest campus building — never your
 * exact spot), or any place on the campus map, like a meeting point.
 */
export function LocationPicker({ onClose, onSend }: { onClose: () => void; onSend: (location: SharedLocation) => void }) {
  const t = useTheme();
  const hostel = useProfile((s) => s.hostelPlaceId);
  const [picked, setPicked] = useState<Place>();
  const pickedNote = picked && confirmNote(picked);
  return (
    <Sheet title="Share a location" onClose={onClose}>
      <SheetSection title="Pick a place on the map">
        <View style={styles.map}>
          <CampusMapView to={picked} you={placeById(hostel).door} onPlacePress={setPicked} aspectRatio={1.35} label="Campus map — tap a place to share it" />
        </View>
        {picked ? (
          <View style={styles.pickedRow}>
            <Text style={{ fontSize: 22 }}>{picked.emoji}</Text>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{picked.name}</Text>
              {pickedNote && (
                <Text variant="small" color="textFaint">
                  {pickedNote}
                </Text>
              )}
            </View>
            <Button title="Send" icon="send" size="sm" onPress={() => onSend({ placeId: picked.id, name: picked.name })} />
          </View>
        ) : (
          <Text variant="small" color="textMuted">
            Tap a place on the map to share it — or choose from the lists below.
          </Text>
        )}
      </SheetSection>
      <SheetSection title="Live location">
        <Text variant="small" color="textMuted">
          The chat sees the campus building you’re nearest, never your exact spot, until the time runs out or you stop. You’re near {placeById(hostel).name}.
        </Text>
        <View style={styles.chips}>
          {LIVE_FOR.map((o) => (
            <Tap
              key={o.minutes}
              onPress={() => onSend({ placeId: hostel, name: 'Live location', liveUntil: Date.now() + o.minutes * 60_000 })}
              accessibilityRole="button"
              style={[styles.chip, { backgroundColor: t.primarySoft }]}>
              <Icon name="radio-outline" size={14} color="primary" />
              <Text variant="smallStrong" color="primary">
                {o.label}
              </Text>
            </Tap>
          ))}
        </View>
      </SheetSection>
      <SheetSection title="Meeting points">
        {dropSpots.map((d) => (
          <Tap key={d.id} scaleTo={0.99} onPress={() => onSend({ placeId: d.placeId, name: d.label, detail: d.detail })} accessibilityRole="button" style={styles.place}>
            <Text style={{ fontSize: 22 }}>{placeById(d.placeId).emoji}</Text>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{d.label}</Text>
              <Text variant="small" color="textMuted">
                {d.detail}
              </Text>
            </View>
            <Icon name="send" size={16} color="primary" />
          </Tap>
        ))}
      </SheetSection>
      {PLACE_GROUPS.map((g) => (
        <SheetSection key={g.title} title={g.title}>
          {places
            .filter((p) => g.kinds.includes(p.kind))
            .map((p) => {
              const note = confirmNote(p);
              return (
                <Tap key={p.id} scaleTo={0.99} onPress={() => onSend({ placeId: p.id, name: p.name })} accessibilityRole="button" accessibilityLabel={`Send ${p.name}`} style={styles.place}>
                  <Text style={{ fontSize: 22 }}>{p.emoji}</Text>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{p.name}</Text>
                    {note && (
                      <Text variant="small" color="textFaint">
                        {note}
                      </Text>
                    )}
                  </View>
                  <Icon name="send" size={16} color="primary" />
                </Tap>
              );
            })}
        </SheetSection>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  preview: { padding: 12, borderRadius: 16, borderBottomRightRadius: 6, gap: 4, alignSelf: 'flex-end', maxWidth: '85%' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill },
  place: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  map: { borderRadius: radius.lg, overflow: 'hidden' },
  pickedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
