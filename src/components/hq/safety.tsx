import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BizPage, Panel } from '@/components/business/ui';
import { BandStat, BandStats, CampusTag, ConfirmSheet, FilterChips, HqBand, useInScope } from '@/components/hq/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { MOD_KIND, TAKEDOWN_REASONS, type ModItem, type ModKind } from '@/data/hq';
import { useNow } from '@/hooks/use-now';
import { timeAgo } from '@/lib/format';
import { useHq } from '@/store/hq';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Tab = 'all' | ModKind | 'appeals' | 'resolved';

const SEVERE = /Scam|malpractice|Harassment|Nudity|Private/;
const ACT_LABEL: Record<ModKind, string> = { post: 'Take down', trend: 'Take down', comment: 'Remove comment', chat: 'Remove messages', listing: 'Remove listing' };

export function Safety() {
  const items = useHq((s) => s.moderation);
  const inScope = useInScope();
  const [tab, setTab] = useState<Tab>('all');
  const [acting, setActing] = useState<ModItem | null>(null);
  const [appeal, setAppeal] = useState<{ item: ModItem; restore: boolean } | null>(null);
  const keepUp = useHq((s) => s.keepUp);
  const decideAppeal = useHq((s) => s.decideAppeal);

  const scoped = items.filter((m) => inScope(m.campus));
  const open = scoped.filter((m) => m.status === 'open');
  const appeals = scoped.filter((m) => m.appeal?.status === 'open');
  const queue = (tab === 'all' ? open : tab === 'appeals' ? appeals : tab === 'resolved' ? scoped.filter((m) => m.status !== 'open' && m.appeal?.status !== 'open') : open.filter((m) => m.kind === tab)).sort(
    (a, b) => Number(SEVERE.test(b.reason)) - Number(SEVERE.test(a.reason)) || b.reports - a.reports || b.at - a.at,
  );
  const kinds = Object.keys(MOD_KIND) as ModKind[];

  return (
    <BizPage>
      <HqBand eyebrow="Content & safety" title="Moderation, every campus" subtitle="Reports are anonymous: nobody is told who reported them. Scams, exam malpractice and harassment come first. Authors are told why, and can appeal.">
        <BandStats>
          <BandStat label="Open reports" value={String(open.length)} />
          <BandStat label="Serious" value={String(open.filter((m) => SEVERE.test(m.reason)).length)} note="scams, malpractice, harassment" />
          <BandStat label="Appeals waiting" value={String(appeals.length)} />
          <BandStat label="Resolved" value={String(scoped.filter((m) => m.status !== 'open').length)} note="in this sample" />
        </BandStats>
      </HqBand>

      <FilterChips
        value={tab}
        onChange={setTab}
        options={[
          { key: 'all', label: 'All open', count: open.length },
          ...kinds.map((k) => ({ key: k as Tab, label: MOD_KIND[k].label, count: open.filter((m) => m.kind === k).length, icon: MOD_KIND[k].icon })),
          { key: 'appeals', label: 'Appeals', count: appeals.length, icon: 'hand-left-outline' },
          { key: 'resolved', label: 'Resolved', icon: 'checkmark-done-outline' },
        ]}
      />

      {queue.length ? (
        <View style={{ gap: 12 }}>
          {queue.map((m) => (
            <Case
              key={m.id}
              item={m}
              onAct={() => setActing(m)}
              onKeep={() => {
                keepUp(m.id);
                toast('Kept up — reporters are told it doesn’t break the rules', '👍🏾');
              }}
              onAppeal={(restore) => setAppeal({ item: m, restore })}
            />
          ))}
        </View>
      ) : (
        <Panel>
          <View style={styles.inline}>
            <Icon name="checkmark-circle" size={20} color="success" />
            <Text color="textMuted">Nothing waiting here. Nice.</Text>
          </View>
        </Panel>
      )}

      {acting && <TakedownSheet item={acting} onClose={() => setActing(null)} />}
      {appeal && (
        <ConfirmSheet
          title={appeal.restore ? 'Restore it?' : 'Uphold the takedown?'}
          body={appeal.restore ? 'It goes back up for everyone and the author is told the appeal succeeded.' : 'It stays down. The author is told the decision is final.'}
          confirmLabel={appeal.restore ? 'Restore' : 'Uphold'}
          danger={!appeal.restore}
          reasonLabel="Note to the author"
          onConfirm={(note) => {
            decideAppeal(appeal.item.id, appeal.restore, note);
            toast(appeal.restore ? 'Restored on appeal' : 'Takedown upheld', appeal.restore ? '↩️' : '🛡️');
          }}
          onClose={() => setAppeal(null)}
        />
      )}
    </BizPage>
  );
}

function Case({ item: m, onAct, onKeep, onAppeal }: { item: ModItem; onAct: () => void; onKeep: () => void; onAppeal: (restore: boolean) => void }) {
  const t = useTheme();
  const now = useNow(60_000);
  const severe = SEVERE.test(m.reason);
  const appealOpen = m.appeal?.status === 'open';
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: m.status === 'open' && severe ? t.danger : t.border }]}>
      <View style={styles.inline}>
        <Badge label={MOD_KIND[m.kind].label.replace(/s$/, '').replace('Chat report', 'Chat')} tone="neutral" icon={MOD_KIND[m.kind].icon} />
        <Badge label={m.reason} tone={severe ? 'danger' : 'warning'} />
        <CampusTag id={m.campus} />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          {m.reports} report{m.reports === 1 ? '' : 's'} · {timeAgo(m.at, now)}
        </Text>
        {m.status !== 'open' && !appealOpen && <Badge label={m.status === 'removed' ? `Taken down · ${m.outcome}` : 'Kept up'} tone={m.status === 'removed' ? 'success' : 'neutral'} />}
        {m.appeal && m.appeal.status !== 'open' && <Badge label={m.appeal.status === 'restored' ? 'Restored on appeal' : 'Appeal upheld'} tone="primary" />}
      </View>
      <Text variant="bodyStrong">{m.author}</Text>
      <View style={[styles.quote, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
        <Text color="textMuted">“{m.excerpt}”</Text>
      </View>
      {appealOpen && m.appeal && (
        <View style={[styles.appeal, { backgroundColor: t.primarySoft }]}>
          <View style={styles.inline}>
            <Icon name="hand-left" size={16} color="primary" />
            <Text variant="smallStrong" color="primary">
              Appeal · taken down for {m.outcome?.toLowerCase()} · {timeAgo(m.appeal.at, now)}
            </Text>
          </View>
          <Text variant="small">{m.appeal.text}</Text>
        </View>
      )}
      <View style={styles.inline}>
        {m.status === 'open' && (
          <>
            <Button title={ACT_LABEL[m.kind]} icon="trash-outline" size="sm" variant="primary" onPress={onAct} />
            <Button title="Keep it up" size="sm" variant="secondary" onPress={onKeep} />
          </>
        )}
        {appealOpen && (
          <>
            <Button title="Restore" icon="arrow-undo-outline" size="sm" variant="primary" onPress={() => onAppeal(true)} />
            <Button title="Uphold" size="sm" variant="secondary" onPress={() => onAppeal(false)} />
          </>
        )}
      </View>
    </View>
  );
}

function TakedownSheet({ item, onClose }: { item: ModItem; onClose: () => void }) {
  const t = useTheme();
  const takeDown = useHq((s) => s.takeDown);
  const [reason, setReason] = useState(TAKEDOWN_REASONS.includes(item.reason) ? item.reason : '');
  const [note, setNote] = useState('');
  return (
    <Sheet
      title={ACT_LABEL[item.kind]}
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          <Button title="Cancel" variant="secondary" onPress={onClose} />
          <Button
            title={ACT_LABEL[item.kind]}
            icon="trash-outline"
            variant="primary"
            disabled={!reason}
            onPress={() => {
              takeDown(item.id, note.trim() ? `${reason} — ${note.trim()}` : reason);
              toast('Taken down for everyone — the author is told why', '🧹');
              onClose();
            }}
          />
        </View>
      }>
      <View style={[styles.quote, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
        <Text variant="smallStrong">{item.author}</Text>
        <Text color="textMuted">“{item.excerpt}”</Text>
      </View>
      <SheetSection title="Rule it breaks (the author sees this)">
        <View style={styles.inline}>
          {TAKEDOWN_REASONS.map((r) => (
            <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />
          ))}
        </View>
      </SheetSection>
      <Field label="Note for the audit log (optional)" value={note} onChangeText={setNote} placeholder="e.g. Same seller as last week’s phone scam" maxLength={200} />
      <View style={styles.inline}>
        <Icon name="document-text-outline" size={14} color="textFaint" />
        <Text variant="small" color="textFaint" style={{ flex: 1 }}>
          Removed for every campus at once. The author can appeal; the reporters stay anonymous.
        </Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  card: { gap: 10, padding: 16, borderRadius: radius.xl, borderWidth: 1 },
  quote: { padding: 12, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, gap: 4 },
  appeal: { gap: 6, padding: 12, borderRadius: radius.md },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
});
