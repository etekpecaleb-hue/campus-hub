import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BizPage } from '@/components/business/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { CHECKS, type ApplicationKind, type Report } from '@/data/ops';
import { useNow } from '@/hooks/use-now';
import { timeAgo } from '@/lib/format';
import { useFeed } from '@/store/feed';
import { useOps } from '@/store/ops';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const KINDS: { key: ApplicationKind | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'vendor', label: 'Vendors' },
  { key: 'runner', label: 'Runners' },
  { key: 'staff', label: 'Staff' },
  { key: 'student', label: 'Student IDs' },
];

const KIND_LABEL: Record<ApplicationKind, string> = { vendor: 'Vendor', runner: 'Runner', staff: 'Staff', student: 'Student ID' };

/** What goes live after approval, said plainly to whoever approves. */
const AFTER: Record<ApplicationKind, string> = {
  vendor: 'goes live once their payout account is added',
  runner: 'can go online and take jobs (New badge: no food or drinks yet)',
  staff: 'can log in to the staff portal',
  student: 'is a verified student now',
};

/**
 * Everyone waiting to join: vendors, runners, staff, and students without a school email (ID card
 * and selfie). Each has checks; approval needs them all ticked.
 */
export function Verification() {
  const t = useTheme();
  const now = useNow(60_000);
  const applications = useOps((s) => s.applications);
  const toggleCheck = useOps((s) => s.toggleCheck);
  const decide = useOps((s) => s.decide);
  const [kind, setKind] = useState<ApplicationKind | 'all'>('all');
  const shown = applications.filter((a) => kind === 'all' || a.kind === kind).sort((a, b) => Number(a.status !== 'new') - Number(b.status !== 'new') || b.at - a.at);

  return (
    <BizPage>
      <View style={styles.wrap}>
        {KINDS.map((k) => {
          const waiting = applications.filter((a) => a.status === 'new' && (k.key === 'all' || a.kind === k.key)).length;
          return <Chip key={k.key} label={waiting ? `${k.label} ${waiting}` : k.label} selected={kind === k.key} onPress={() => setKind(k.key)} />;
        })}
      </View>
      {shown.map((a) => {
        const checks = CHECKS[a.kind];
        const ready = checks.every((c) => a.done.includes(c));
        const decided = a.status !== 'new';
        return (
          <View key={a.id} style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, opacity: decided ? 0.7 : 1 }]}>
            <View style={styles.inline}>
              <Badge label={KIND_LABEL[a.kind]} tone={a.kind === 'vendor' ? 'primary' : a.kind === 'runner' ? 'violet' : a.kind === 'staff' ? 'accent' : 'neutral'} />
              <Text variant="small" color="textMuted" style={{ flex: 1 }}>
                Applied {timeAgo(a.at, now)}
              </Text>
              {decided && <Badge label={a.status === 'approved' ? 'Approved' : 'Turned down'} tone={a.status === 'approved' ? 'success' : 'danger'} />}
            </View>
            <Text variant="title">{a.name}</Text>
            <Text color="textMuted">{a.detail}</Text>
            <View style={{ gap: 6 }}>
              {checks.map((c) => {
                const on = a.done.includes(c);
                return (
                  <Tap key={c} disabled={decided} onPress={() => toggleCheck(a.id, c)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={styles.check}>
                    <Icon name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? 'success' : 'textFaint'} />
                    <Text style={{ flex: 1 }} color={on ? 'text' : 'textMuted'}>
                      {c}
                    </Text>
                  </Tap>
                );
              })}
            </View>
            {!decided && (
              <View style={styles.wrap}>
                <Button
                  title="Approve"
                  icon="checkmark"
                  size="sm"
                  variant="brand"
                  disabled={!ready}
                  onPress={() => {
                    decide(a.id, 'approved');
                    toast(`${a.name} ${AFTER[a.kind]}`, '✅');
                  }}
                />
                <Button
                  title="Turn down"
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    decide(a.id, 'rejected');
                    toast(`${a.name} is told why, and can apply again`, '📨');
                  }}
                />
                {!ready && (
                  <Text variant="small" color="textFaint" style={{ alignSelf: 'center' }}>
                    Tick every check to approve.
                  </Text>
                )}
              </View>
            )}
          </View>
        );
      })}
    </BizPage>
  );
}

const REPORT_KIND: Record<Report['kind'], string> = { post: 'Post', clip: 'Clip', comment: 'Comment', message: 'Message', account: 'Account', group: 'Group' };

/** What students reported, most-reported first: take it down, suspend the account, or dismiss. */
export function Reports() {
  const t = useTheme();
  const now = useNow(60_000);
  const reports = useOps((s) => s.reports);
  const resolve = useOps((s) => s.resolveReport);
  const hide = useFeed((s) => s.hide);
  const sorted = [...reports].sort((a, b) => Number(a.status !== 'open') - Number(b.status !== 'open') || b.count - a.count);

  return (
    <BizPage>
      <Text color="textMuted">Reports are anonymous — nobody is told who reported them. Scams and exam malpractice come first.</Text>
      {sorted.map((r) => {
        const open = r.status === 'open';
        const person = r.kind === 'account' || r.kind === 'message';
        return (
          <View key={r.id} style={[styles.card, { backgroundColor: t.surface, borderColor: open && r.count >= 5 ? t.danger : t.border, opacity: open ? 1 : 0.7 }]}>
            <View style={styles.inline}>
              <Badge label={REPORT_KIND[r.kind]} tone="neutral" />
              <Badge label={r.reason} tone={/Scam|malpractice|Violence/.test(r.reason) ? 'danger' : 'warning'} />
              <Text variant="small" color="textMuted" style={{ flex: 1 }}>
                {r.count} report{r.count === 1 ? '' : 's'} · {timeAgo(r.at, now)}
              </Text>
              {!open && <Badge label={r.status === 'removed' ? 'Taken down' : r.status === 'suspended' ? 'Suspended' : 'Dismissed'} tone={r.status === 'dismissed' ? 'neutral' : 'success'} />}
            </View>
            <Text variant="bodyStrong">{r.who}</Text>
            <Text color="textMuted">{r.excerpt}</Text>
            {open && (
              <View style={styles.wrap}>
                {!person && (
                  <Button
                    title="Take it down"
                    icon="trash-outline"
                    size="sm"
                    variant="brand"
                    onPress={() => {
                      resolve(r.id, 'removed');
                      if (r.targetId && (r.kind === 'post' || r.kind === 'clip')) hide(r.targetId, 'reported');
                      toast('Taken down for everyone — the author is told why', '🧹');
                    }}
                  />
                )}
                {r.targetId && (r.kind === 'account' || r.kind === 'message') && (
                  <Button
                    title="Suspend the account"
                    icon="ban-outline"
                    size="sm"
                    variant="brand"
                    onPress={() => {
                      resolve(r.id, 'suspended');
                      toast(`${r.who} is suspended — their chats and requests disappear`, '🚫');
                    }}
                  />
                )}
                <Button
                  title="Dismiss"
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    resolve(r.id, 'dismissed');
                    toast('Dismissed — it stays up', '👍🏾');
                  }}
                />
              </View>
            )}
          </View>
        );
      })}
    </BizPage>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { gap: 8, padding: 14, borderRadius: radius.lg, borderWidth: 1 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 },
});
