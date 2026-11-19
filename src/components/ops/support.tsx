import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { messageSummary } from '@/components/chat/chat-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import type { SupportThread } from '@/data/ops';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { timeAgo } from '@/lib/format';
import { useChats, type Message } from '@/store/chats';
import { useOps } from '@/store/ops';
import { useProfile } from '@/store/profile';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const QUICK = ['Checking with the vendor now 🙏🏾', 'Your runner is about 2 minutes away.', 'Your refund is on its way — 1 to 3 working days to your bank.', 'Can you send a photo of the seal?'];

const EMPTY: Message[] = [];

/**
 * Support, signed as the Campus Hub team. This browser's student support chat is real: a reply here
 * lands in their chat. Other students' threads are seeded.
 */
export function Support() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const now = useNow(30_000);
  const threads = useOps((s) => s.threads);
  const replyTo = useOps((s) => s.replyTo);
  const solve = useOps((s) => s.solve);
  const studentChat = useChats((s) => s.messages['dm-support'] ?? EMPTY);
  const postAs = useChats((s) => s.postAs);
  const firstName = useProfile((s) => s.firstName);
  const lastName = useProfile((s) => s.lastName);
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  // This browser's student, as a thread (their chat with support, from the chats store).
  const talk = studentChat.filter((m) => m.from === 'me' || m.from === 'support');
  const studentThread: SupportThread | undefined = talk.length
    ? {
        id: 'dm-support',
        student: `${firstName} ${lastName.slice(0, 1)}.`,
        topic: 'Support chat from the app',
        at: talk[talk.length - 1].at,
        messages: talk.map((m) => ({ from: m.from === 'me' ? 'student' : 'agent', text: messageSummary(m), at: m.at })),
        status: 'open',
      }
    : undefined;
  const all = [...(studentThread ? [studentThread] : []), ...threads];
  const active = all.find((th) => th.id === openId) ?? (isDesktop ? all[0] : undefined);

  const send = (text: string) => {
    const value = text.trim();
    if (!value || !active) return;
    if (active.id === 'dm-support') postAs('dm-support', 'support', value);
    else replyTo(active.id, value);
    setDraft('');
  };

  const list = (
    <ScrollView style={isDesktop ? [styles.list, { borderColor: t.border }] : undefined} contentContainerStyle={{ padding: isDesktop ? 12 : 16, gap: 8 }}>
      {all.map((th) => {
        const last = th.messages[th.messages.length - 1];
        const waiting = th.status === 'open' && last?.from === 'student';
        const on = active?.id === th.id;
        return (
          <Tap key={th.id} scaleTo={0.99} onPress={() => setOpenId(th.id)} accessibilityRole="button" style={[styles.thread, { backgroundColor: on ? t.primarySoft : t.surface, borderColor: on ? t.primary : t.border }]}>
            <View style={styles.inline}>
              <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                {th.student}
              </Text>
              <Text variant="small" color="textFaint">
                {timeAgo(th.at, now)}
              </Text>
            </View>
            <Text variant="small" color="textMuted" numberOfLines={1}>
              {th.topic}
            </Text>
            <View style={styles.inline}>
              <Text variant="small" numberOfLines={1} style={{ flex: 1 }} color={waiting ? 'text' : 'textMuted'}>
                {last?.from === 'agent' ? 'You: ' : ''}
                {last?.text}
              </Text>
              {waiting && <Badge label="Waiting" tone="warning" />}
              {th.status === 'solved' && <Badge label="Solved" tone="success" />}
              {th.id === 'dm-support' && <Badge label="Live" tone="primary" />}
            </View>
          </Tap>
        );
      })}
    </ScrollView>
  );

  const chat = active ? (
    <View style={styles.fill}>
      <View style={[styles.chatHead, { borderColor: t.border }]}>
        {!isDesktop && (
          <Tap onPress={() => setOpenId(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to the inbox">
            <Icon name="chevron-back" size={22} />
          </Tap>
        )}
        <View style={{ flex: 1 }}>
          <Text variant="title">{active.student}</Text>
          <Text variant="small" color="textMuted">
            {active.topic}
          </Text>
        </View>
        {active.status === 'open' && active.id !== 'dm-support' && (
          <Button
            title="Mark solved"
            icon="checkmark"
            size="sm"
            variant="secondary"
            onPress={() => {
              solve(active.id);
              toast('Marked solved', '✅');
            }}
          />
        )}
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={{ padding: 16, gap: 8 }}>
        {active.messages.map((m, i) => (
          <View key={i} style={[styles.bubble, m.from === 'agent' ? [styles.agent, { backgroundColor: t.primary }] : [styles.student, { backgroundColor: t.surfaceAlt }]]}>
            <Text style={{ color: m.from === 'agent' ? '#fff' : t.text, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 }}>{m.text}</Text>
            <Text style={{ color: m.from === 'agent' ? 'rgba(255,255,255,0.75)' : t.textFaint, fontSize: 11, alignSelf: 'flex-end' }}>{timeAgo(m.at, now)}</Text>
          </View>
        ))}
      </ScrollView>
      <View style={[styles.composer, { borderColor: t.border }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {QUICK.map((q) => (
            <Chip key={q} label={q} onPress={() => send(q)} />
          ))}
        </ScrollView>
        <View style={styles.inline}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => send(draft)}
            placeholder={`Reply to ${active.student.split(' ')[0]} as Campus Hub support…`}
            placeholderTextColor={t.textFaint}
            style={[styles.input, { backgroundColor: t.surfaceAlt, color: t.text }]}
          />
          <Button title="Send" icon="send" size="sm" variant="brand" disabled={!draft.trim()} onPress={() => send(draft)} />
        </View>
      </View>
    </View>
  ) : null;

  if (isDesktop) {
    return (
      <View style={styles.row}>
        {list}
        {chat}
      </View>
    );
  }
  return active ? chat : list;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flex: 1, flexDirection: 'row' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { width: 320, flexGrow: 0, borderRightWidth: StyleSheet.hairlineWidth },
  thread: { gap: 3, padding: 12, borderRadius: radius.lg, borderWidth: 1 },
  chatHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  bubble: { maxWidth: '78%', padding: 10, borderRadius: 16, gap: 2 },
  agent: { alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  student: { alignSelf: 'flex-start', borderBottomLeftRadius: 6 },
  composer: { padding: 12, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minWidth: 0, height: 42, borderRadius: radius.pill, paddingHorizontal: 16, fontFamily: fonts.medium, fontSize: 14, outlineWidth: 0 },
});
