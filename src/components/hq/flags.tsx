import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { BizPage, Panel } from '@/components/business/ui';
import { AuditList } from '@/components/hq/overview';
import { CampusTag, ConfirmSheet, fmt, HqBand, Meter } from '@/components/hq/ui';
import { Cols, Table } from '@/components/office/ictc/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Toggle } from '@/components/ui/toggle';
import { FEATURE_GROUPS, FEATURES, featureByKey, type Feature, type FeatureKey } from '@/data/features';
import { emptyMetrics, metrics, STATUS_LABEL } from '@/data/hq';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { useOnChange } from '@/hooks/use-on-change';
import { timeAgo } from '@/lib/format';
import { useHq } from '@/store/hq';
import { usePlatform } from '@/store/platform';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Target = { campus: string; key: FeatureKey };
const ROLLOUTS = [5, 10, 25, 50, 100];

export function FeatureFlags() {
  const { isDesktop } = useLayout();
  const now = useNow(60_000);
  const chapters = useHq((s) => s.chapters);
  const scope = useHq((s) => s.scope);
  const audit = useHq((s) => s.audit);
  const setFlag = useHq((s) => s.setFlag);
  const [editing, setEditing] = useState<Target | null>(null);
  const [turningOff, setTurningOff] = useState<Target | null>(null);
  const shown = chapters.filter((c) => scope === 'all' || c.id === scope);
  // Phones show one campus at a time; it follows the console's campus when one is picked.
  const [phoneCampus, setPhoneCampus] = useState(scope === 'all' ? chapters[0]?.id : scope);
  useOnChange(scope, (next) => {
    if (next !== 'all') setPhoneCampus(next);
  });

  /** Switching off on a running campus asks first; everything else applies at once. */
  const toggle = (campus: string, key: FeatureKey, on: boolean) => {
    const c = chapters.find((x) => x.id === campus);
    if (!on && (c?.status === 'live' || c?.status === 'pilot')) {
      setTurningOff({ campus, key });
      return;
    }
    setFlag(campus, key, { enabled: on });
    toast(`${featureByKey(key).label} ${on ? 'on' : 'off'} at ${c?.short ?? campus}`, on ? '🟢' : '⚪');
  };

  const columns = [{ label: 'Feature', flex: 3 }, ...shown.map((c) => ({ label: `${c.short} · ${STATUS_LABEL[c.status]}`, width: shown.length > 1 ? 150 : 320 }))];

  return (
    <BizPage>
      <HqBand
        eyebrow="Feature flags"
        title="Any feature, on any campus"
        subtitle="Switch a feature off and its tabs, links and pages disappear for that campus. Roll out to a share of accounts first; each account always lands in the same bucket."
        right={<Button title="Open the student app" icon="phone-portrait-outline" variant="secondary" onPress={() => router.push('/')} />}
      />

      {isDesktop ? (
        FEATURE_GROUPS.map((g) => (
          <Panel key={g} title={g}>
            <Table
              columns={columns}
              rows={FEATURES.filter((f) => f.group === g).map((f) => ({
                key: f.key,
                cells: [<FeatureName key="n" feature={f} />, ...shown.map((c) => <FlagCell key={c.id} campus={c.id} feature={f} wide={shown.length === 1} onToggle={toggle} onEdit={() => setEditing({ campus: c.id, key: f.key })} />)],
              }))}
            />
          </Panel>
        ))
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {chapters.map((c) => (
              <Chip key={c.id} label={`${c.short} · ${STATUS_LABEL[c.status]}`} selected={phoneCampus === c.id} onPress={() => setPhoneCampus(c.id)} />
            ))}
          </ScrollView>
          {phoneCampus &&
            FEATURE_GROUPS.map((g) => (
              <Panel key={g} title={g}>
                {FEATURES.filter((f) => f.group === g).map((f) => (
                  <PhoneFlagRow key={f.key} campus={phoneCampus} feature={f} onToggle={toggle} onEdit={() => setEditing({ campus: phoneCampus, key: f.key })} />
                ))}
              </Panel>
            ))}
        </>
      )}

      <Cols ratio={[3, 2]}>
        <Panel title="Recent flag changes">
          <AuditList now={now} limit={8} items={audit.filter((a) => a.section === 'flags')} />
        </Panel>
        <Panel title="How flags reach the app">
          {[
            ['useFeature(key)', 'Screens ask the hook; it checks the campus’s flag and the account’s rollout bucket.'],
            ['This prototype', 'Flags are saved in this browser and shared between its tabs, so the student app follows at once.'],
            ['When the backend is live', 'The `feature_flags` table: only HQ writes it, each campus reads its own.'],
          ].map(([k, v]) => (
            <View key={k} style={{ gap: 2 }}>
              <Text variant="smallStrong">{k}</Text>
              <Text variant="small" color="textMuted">
                {v}
              </Text>
            </View>
          ))}
        </Panel>
      </Cols>

      {editing && <FlagSheet target={editing} onClose={() => setEditing(null)} />}
      {turningOff && (
        <ConfirmSheet
          title={`Switch off ${featureByKey(turningOff.key).label} at ${chapters.find((c) => c.id === turningOff.campus)?.short}?`}
          body={`${featureByKey(turningOff.key).whenOff}. You can switch it back on at any time.`}
          consequences={[`About ${fmt((metrics[turningOff.campus] ?? emptyMetrics).students)} students on this campus`]}
          confirmLabel="Switch off"
          reasonLabel="Reason (saved as the flag’s note)"
          reasonPlaceholder="e.g. Pausing while we fix a bug in uploads"
          onConfirm={(reason) => {
            setFlag(turningOff.campus, turningOff.key, { enabled: false, note: reason });
            toast(`${featureByKey(turningOff.key).label} is off at ${chapters.find((c) => c.id === turningOff.campus)?.short}`, '⚪');
          }}
          onClose={() => setTurningOff(null)}
        />
      )}
    </BizPage>
  );
}

function FeatureName({ feature: f }: { feature: Feature }) {
  const t = useTheme();
  return (
    <View style={styles.name}>
      <View style={[styles.icon, { backgroundColor: t.primarySoft }]}>
        <Icon name={f.icon} size={16} color="primary" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{f.label}</Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {f.detail}
        </Text>
      </View>
    </View>
  );
}

function FlagCell({ campus, feature, wide, onToggle, onEdit }: { campus: string; feature: Feature; wide: boolean; onToggle: (c: string, k: FeatureKey, on: boolean) => void; onEdit: () => void }) {
  const now = useNow(60_000);
  const flag = usePlatform((s) => s.flags[campus]?.[feature.key]);
  const on = !!flag?.enabled;
  const partial = on && (flag?.rollout ?? 100) < 100;
  return (
    <View style={[styles.cell, wide && { alignSelf: 'stretch' }]}>
      <View style={styles.inline}>
        <Toggle value={on} onValueChange={(v) => onToggle(campus, feature.key, v)} />
        <Tap onPress={onEdit} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Edit ${feature.label} at ${campus}`}>
          <Icon name="options-outline" size={18} color="textMuted" />
        </Tap>
        {!!flag?.note && <Icon name="document-text-outline" size={14} color="textFaint" />}
      </View>
      <Text variant="small" color={!on ? 'textFaint' : partial ? 'warning' : 'success'} style={{ fontSize: 12 }}>
        {!on ? 'Off' : partial ? `${flag?.rollout}% rollout` : 'On for everyone'}
      </Text>
      {wide && (
        <View style={{ gap: 4 }}>
          {on && <Meter value={(flag?.rollout ?? 100) / 100} tone={partial ? 'warning' : 'success'} />}
          {!!flag?.note && (
            <Text variant="small" color="textMuted" numberOfLines={2}>
              {flag.note}
            </Text>
          )}
          {flag && (
            <Text variant="small" color="textFaint" style={{ fontSize: 11 }}>
              {flag.by} · {timeAgo(flag.at, now)}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

function PhoneFlagRow({ campus, feature: f, onToggle, onEdit }: { campus: string; feature: Feature; onToggle: (c: string, k: FeatureKey, on: boolean) => void; onEdit: () => void }) {
  const t = useTheme();
  const flag = usePlatform((s) => s.flags[campus]?.[f.key]);
  const on = !!flag?.enabled;
  const partial = on && (flag?.rollout ?? 100) < 100;
  return (
    <View style={[styles.phoneRow, { borderColor: t.border }]}>
      <Tap onPress={onEdit} style={{ flex: 1, gap: 2 }} accessibilityRole="button" accessibilityLabel={`Edit ${f.label}`}>
        <View style={styles.inline}>
          <Icon name={f.icon} size={16} color={on ? 'primary' : 'textFaint'} />
          <Text variant="bodyStrong">{f.label}</Text>
          {partial && <Badge label={`${flag?.rollout}%`} tone="warning" />}
        </View>
        <Text variant="small" color="textMuted" numberOfLines={2}>
          {flag?.note || f.detail}
        </Text>
      </Tap>
      <Toggle value={on} onValueChange={(v) => onToggle(campus, f.key, v)} />
    </View>
  );
}

function FlagSheet({ target, onClose }: { target: Target; onClose: () => void }) {
  const t = useTheme();
  const chapter = useHq((s) => s.chapters.find((c) => c.id === target.campus));
  const flag = usePlatform((s) => s.flags[target.campus]?.[target.key]);
  const setFlag = useHq((s) => s.setFlag);
  const f = featureByKey(target.key);
  const [enabled, setEnabled] = useState(flag?.enabled ?? false);
  const [rollout, setRollout] = useState(String(flag?.rollout ?? 100));
  const [note, setNote] = useState(flag?.note ?? '');
  const pctNum = Number(rollout);
  const valid = Number.isInteger(pctNum) && pctNum >= 0 && pctNum <= 100;
  const students = (metrics[target.campus] ?? emptyMetrics).students;
  const changed = enabled !== flag?.enabled || pctNum !== flag?.rollout || note.trim() !== (flag?.note ?? '');

  const save = () => {
    if (!valid || !changed) return;
    setFlag(target.campus, target.key, { enabled, rollout: pctNum, note: note.trim() });
    toast(`${f.label} saved for ${chapter?.short}`, '✅');
    onClose();
  };

  return (
    <Sheet title={`${f.label} · ${chapter?.short ?? target.campus}`} onClose={onClose} footer={<Button title="Save" variant="primary" full disabled={!valid || !changed} onPress={save} />}>
      <View style={styles.inline}>
        <CampusTag id={target.campus} size="md" />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          {f.detail}
        </Text>
      </View>
      <View style={[styles.switchRow, { backgroundColor: t.surfaceAlt }]}>
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">{enabled ? 'On' : 'Off'}</Text>
          <Text variant="small" color="textMuted">
            {enabled ? 'Shown to the accounts in the rollout' : f.whenOff}
          </Text>
        </View>
        <Toggle value={enabled} onValueChange={setEnabled} />
      </View>
      <SheetSection title="Rollout">
        <View style={styles.inline}>
          {ROLLOUTS.map((r) => (
            <Chip key={r} label={`${r}%`} selected={pctNum === r} onPress={() => setRollout(String(r))} />
          ))}
        </View>
        <Field label="Share of accounts (0–100)" value={rollout} onChangeText={(v) => setRollout(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" maxLength={3} error={valid ? undefined : 'A whole number from 0 to 100'} />
        {valid && (
          <View style={{ gap: 6 }}>
            <Meter value={pctNum / 100} tone={pctNum < 100 ? 'warning' : 'success'} />
            <Text variant="small" color="textMuted">
              {enabled ? `About ${fmt(Math.round((students * pctNum) / 100))} of ${fmt(students)} students` : 'Nobody while it’s off'}
            </Text>
          </View>
        )}
      </SheetSection>
      <Field label="Note (why, for the rest of HQ)" value={note} onChangeText={setNote} placeholder="e.g. Half of hostels first while the runner pool grows" maxLength={160} />
      <View style={[styles.switchRow, { backgroundColor: t.trustSoft }]}>
        <Icon name="shield-checkmark-outline" size={16} color="trust" />
        <Text variant="small" style={{ flex: 1 }}>
          Every change is written to the audit log with your name.
        </Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  name: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  cell: { gap: 4 },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg },
});
