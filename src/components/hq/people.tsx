import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BizPage, Panel } from '@/components/business/ui';
import { BandStat, BandStats, CampusTag, ConfirmSheet, FilterChips, HqBand, Kv, Mono, SearchField, useInScope } from '@/components/hq/ui';
import { Cols, Status, Table } from '@/components/office/ictc/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Octagon } from '@/components/ui/octagon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { ACCESS, KIND_LABEL, type AccessRole, type Account, type AccountKind } from '@/data/hq';
import { useNow } from '@/hooks/use-now';
import { timeAgo } from '@/lib/format';
import { useHq } from '@/store/hq';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Filter = 'all' | 'student' | 'staff' | 'vendor' | 'runner' | 'access' | 'suspended';

const initials = (name: string) =>
  name
    .replace(/^(Dr\.|Prof\.|Pastor)\s+/, '')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

const roleLabel = (r: AccessRole) => ACCESS.find((a) => a.key === r)!.label;

type Pending =
  | { kind: 'suspend' | 'restore'; account: Account }
  | { kind: 'grant' | 'revoke'; account: Account; role: AccessRole };

export function People() {
  const now = useNow(60_000);
  const accounts = useHq((s) => s.accounts);
  const inScope = useInScope();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [managing, setManaging] = useState<string | null>(null);
  const q = query.trim().toLowerCase();

  const scoped = accounts.filter((a) => inScope(a.campus));
  const matches = (a: Account, f: Filter) =>
    f === 'all' ? true : f === 'access' ? a.roles.length > 0 : f === 'suspended' ? a.status === 'suspended' : a.kind === (f as AccountKind);
  const shown = scoped.filter((a) => matches(a, filter) && (!q || a.name.toLowerCase().includes(q) || a.detail.toLowerCase().includes(q) || a.phone.replace(/\s/g, '').includes(q.replace(/\s/g, ''))));
  const count = (f: Filter) => scoped.filter((a) => matches(a, f)).length;

  return (
    <BizPage>
      <HqBand eyebrow="People & access" title="Every account, on every campus" subtitle="Search anyone, see their roles, suspend or restore, and grant console access. Phone numbers stay masked; HQ never needs them in full.">
        <BandStats>
          <BandStat label="Accounts" value={String(scoped.length)} note="in this sample" />
          <BandStat label="Console access" value={String(count('access'))} note="ICTC, SUG, ops, HQ" />
          <BandStat label="HQ admins" value={String(scoped.filter((a) => a.roles.includes('hq')).length)} note="full platform access" />
          <BandStat label="Suspended" value={String(count('suspended'))} note="signed out everywhere" />
        </BandStats>
      </HqBand>

      <Panel>
        <SearchField value={query} onChange={setQuery} placeholder="Name, department, store or the last digits of a phone" label="Find an account" />
        <FilterChips
          value={filter}
          onChange={setFilter}
          options={[
            { key: 'all', label: 'All', count: count('all') },
            { key: 'student', label: 'Students', count: count('student') },
            { key: 'staff', label: 'Staff', count: count('staff') },
            { key: 'vendor', label: 'Vendors', count: count('vendor') },
            { key: 'runner', label: 'Runners', count: count('runner') },
            { key: 'access', label: 'Console access', count: count('access') },
            { key: 'suspended', label: 'Suspended', count: count('suspended') },
          ]}
        />
        <Table
          columns={[
            { label: 'Account', flex: 3 },
            { label: 'Type', width: 90 },
            { label: 'Access', flex: 2 },
            { label: 'Status', width: 100 },
            { label: 'Last seen', width: 90 },
            { label: '', width: 100, align: 'right' },
          ]}
          empty="No account matches that search."
          rows={shown.map((a) => ({
            key: a.id,
            cells: [
              <View key="a" style={styles.who}>
                <Octagon initials={initials(a.name)} size={34} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {a.name}
                  </Text>
                  <Text variant="small" color="textMuted" numberOfLines={1}>
                    {a.detail}
                  </Text>
                  <CampusTag id={a.campus} />
                </View>
              </View>,
              <Text key="k" variant="small">
                {KIND_LABEL[a.kind]}
              </Text>,
              <View key="r" style={styles.wrap}>
                {a.roles.length ? a.roles.map((r) => <Badge key={r} label={roleLabel(r)} tone={r === 'hq' ? 'primary' : 'neutral'} />) : <Text variant="small" color="textFaint">—</Text>}
              </View>,
              <Status key="s" label={a.status === 'active' ? 'Active' : 'Suspended'} tone={a.status === 'active' ? 'success' : 'danger'} />,
              <Text key="l" variant="small" color="textMuted">
                {timeAgo(a.lastSeenAt, now)}
              </Text>,
              <Button key="m" title="Manage" size="sm" variant="secondary" onPress={() => setManaging(a.id)} />,
            ],
          }))}
        />
      </Panel>

      <Cols ratio={[1, 1]}>
        <Panel title="Console access, by portal">
          {ACCESS.map((r, i) => {
            const holders = scoped.filter((a) => a.roles.includes(r.key));
            return (
              <Kv
                key={r.key}
                k={r.label}
                last={i === ACCESS.length - 1}
                v={
                  <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
                    <Text variant="smallStrong">{holders.length}</Text>
                    <Text variant="small" color="textFaint" numberOfLines={1}>
                      {holders.map((h) => h.name).join(', ') || 'Nobody'}
                    </Text>
                  </View>
                }
              />
            );
          })}
        </Panel>
        <Panel title="Rules HQ follows">
          {[
            'Grant the smallest access that does the job; HQ access only to CaChi staff.',
            'Every grant, removal, suspension and restore is in the audit log with a reason.',
            'A suspension signs the person out everywhere and hides their posts, chats and listings. Money owed to them is held, not taken.',
            'The database enforces the same rules: only HQ can change roles (migration 20261205200002).',
          ].map((r) => (
            <View key={r} style={styles.rule}>
              <Icon name="checkmark-circle" size={16} color="primary" />
              <Text variant="small" style={{ flex: 1 }}>
                {r}
              </Text>
            </View>
          ))}
        </Panel>
      </Cols>

      {managing && <AccountSheet id={managing} onClose={() => setManaging(null)} />}
    </BizPage>
  );
}

function AccountSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTheme();
  const now = useNow(60_000);
  const a = useHq((s) => s.accounts.find((x) => x.id === id));
  const chapter = useHq((s) => s.chapters.find((c) => c.id === a?.campus));
  const suspend = useHq((s) => s.suspendAccount);
  const restore = useHq((s) => s.restoreAccount);
  const grant = useHq((s) => s.grantAccess);
  const revoke = useHq((s) => s.revokeAccess);
  const [pending, setPending] = useState<Pending | null>(null);
  if (!a) return null;

  return (
    <Sheet
      title={a.name}
      onClose={onClose}
      footer={
        a.status === 'active' ? (
          <Button title="Suspend this account" icon="ban-outline" variant="secondary" full onPress={() => setPending({ kind: 'suspend', account: a })} />
        ) : (
          <Button title="Restore this account" icon="checkmark-circle-outline" variant="primary" full onPress={() => setPending({ kind: 'restore', account: a })} />
        )
      }>
      <View style={styles.who}>
        <Octagon initials={initials(a.name)} size={46} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="small" color="textMuted">
            {a.detail}
          </Text>
          <View style={styles.wrap}>
            <CampusTag id={a.campus} size="md" />
            <Status label={a.status === 'active' ? 'Active' : 'Suspended'} tone={a.status === 'active' ? 'success' : 'danger'} />
          </View>
        </View>
      </View>
      {a.status === 'suspended' && !!a.suspendReason && (
        <View style={[styles.note, { backgroundColor: t.dangerSoft }]}>
          <Icon name="ban" size={16} color="danger" />
          <Text variant="small" style={{ flex: 1 }}>
            {a.suspendReason}
          </Text>
        </View>
      )}
      <View>
        <Kv k="Campus" v={chapter?.name ?? a.campus} />
        <Kv k="Account type" v={KIND_LABEL[a.kind]} />
        <Kv k="Phone" v={<Mono>{a.phone}</Mono>} />
        <Kv k="Joined" v={timeAgo(a.joinedAt, now)} />
        <Kv k="Last seen" v={timeAgo(a.lastSeenAt, now)} last />
      </View>
      <SheetSection title="Console access">
        {ACCESS.map((r) => {
          const has = a.roles.includes(r.key);
          return (
            <View key={r.key} style={[styles.access, { borderColor: has ? t.primary : t.border, backgroundColor: has ? t.primarySoft : 'transparent' }]}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{r.label}</Text>
                <Text variant="small" color="textMuted">
                  {r.detail}
                </Text>
              </View>
              {has ? (
                <Button title="Remove" size="sm" variant="secondary" onPress={() => setPending({ kind: 'revoke', account: a, role: r.key })} />
              ) : (
                <Button
                  title="Grant"
                  size="sm"
                  variant="primary"
                  disabled={a.status === 'suspended'}
                  onPress={() => {
                    if (r.key === 'hq') setPending({ kind: 'grant', account: a, role: r.key });
                    else {
                      grant(a.id, r.key);
                      toast(`${a.name} can use the ${r.label} now`, '🔑');
                    }
                  }}
                />
              )}
            </View>
          );
        })}
      </SheetSection>

      {pending?.kind === 'suspend' && (
        <ConfirmSheet
          title={`Suspend ${a.name}?`}
          body="They’re signed out everywhere until HQ restores the account."
          consequences={['Their posts, Trends, chats and listings are hidden', 'Open orders finish; money owed to them is held, not taken', 'They’re told why, and can appeal']}
          confirmLabel="Suspend"
          reasonLabel="Reason (they see this)"
          onConfirm={(reason) => {
            suspend(a.id, reason);
            toast(`${a.name} is suspended`, '🚫');
          }}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === 'restore' && (
        <ConfirmSheet
          title={`Restore ${a.name}?`}
          body="They can sign in again, and their posts and listings come back."
          confirmLabel="Restore"
          danger={false}
          onConfirm={(reason) => {
            restore(a.id, reason);
            toast(`${a.name} is restored`, '✅');
          }}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === 'grant' && (
        <ConfirmSheet
          title={`Give ${a.name} HQ access?`}
          body="HQ can change every campus: flags, fees, accounts and payouts. Only CaChi staff should hold it."
          consequences={['They can grant and remove access for anyone, including other HQ admins']}
          confirmLabel="Grant HQ access"
          needReason={false}
          typeToConfirm="HQ"
          onConfirm={() => {
            grant(a.id, 'hq');
            toast(`${a.name} has HQ access`, '🔑');
          }}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === 'revoke' && (
        <ConfirmSheet
          title={`Remove ${roleLabel(pending.role)} access?`}
          body={`${a.name} loses the ${roleLabel(pending.role)} at once and is signed out of it.`}
          confirmLabel="Remove access"
          onConfirm={(reason) => {
            revoke(a.id, pending.role, reason);
            toast(`${roleLabel(pending.role)} access removed`, '🔒');
          }}
          onClose={() => setPending(null)}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  rule: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: radius.md },
  access: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg, borderWidth: 1 },
});
