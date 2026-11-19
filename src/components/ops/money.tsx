import { StyleSheet, View } from 'react-native';

import { BizPage, Panel } from '@/components/business/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { COMMISSION_RATE } from '@/data/business';
import { failedPayout, runnerDay, vendorDay } from '@/data/ops';
import { BADGES, runnerById, tierOf } from '@/data/runners';
import { vendorById } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { clockTime, naira } from '@/lib/format';
import { runnerPay } from '@/lib/pricing';
import { useOps } from '@/store/ops';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * Today's payouts. Stores get what students paid minus the 6% commission; Campus Runners get their
 * badge's share of each delivery fee plus every tip — paid by Campus Hub, never by the vendor.
 */
export function Payouts() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const payoutsAt = useOps((s) => s.payoutsAt);
  const runPayouts = useOps((s) => s.runPayouts);
  const failedRetried = useOps((s) => s.failedRetried);
  const retryFailed = useOps((s) => s.retryFailed);

  const stores = vendorDay.map((v) => {
    const commission = Math.round(v.gross * COMMISSION_RATE);
    return { ...v, name: vendorById(v.vendorId)?.name ?? v.vendorId, commission, net: v.gross - commission, failed: v.vendorId === failedPayout.vendorId && !failedRetried };
  });
  const riders = runnerDay.map((r) => {
    const profile = runnerById(r.runnerId);
    const tier = profile ? tierOf(profile) : 'new';
    const pay = runnerPay(r.fees, BADGES[tier].share) + r.tips;
    return { ...r, name: profile?.name ?? r.runnerId, tier, pay };
  });
  const storeTotal = stores.filter((s) => !s.failed).reduce((n, s) => n + s.net, 0);
  const riderTotal = riders.reduce((n, r) => n + r.pay, 0);
  const commission = stores.reduce((n, s) => n + s.commission, 0);
  const failed = stores.find((s) => s.failed);

  return (
    <BizPage>
      <Panel>
        <View style={isDesktop ? styles.summaryRow : { gap: 12 }}>
          <Summary label="To stores" value={naira(storeTotal)} detail={`${stores.length - (failed ? 1 : 0)} stores, after the 6% commission`} />
          <Summary label="To Campus Runners" value={naira(riderTotal)} detail={`${riders.length} runners, delivery share and tips`} />
          <Summary label="Commission kept" value={naira(commission)} detail="6% of store sales" />
        </View>
        {payoutsAt ? (
          <View style={[styles.done, { backgroundColor: t.successSoft }]}>
            <Icon name="checkmark-circle" size={18} color="success" />
            <Text variant="bodyStrong" color="success">
              Paid out at {clockTime(payoutsAt)} — everyone gets a text with the amount.
            </Text>
          </View>
        ) : (
          <Button
            title={`Pay everyone now · ${naira(storeTotal + riderTotal)}`}
            icon="send"
            variant="brand"
            onPress={() => {
              runPayouts();
              toast(`${naira(storeTotal + riderTotal)} sent to ${stores.length - (failed ? 1 : 0)} stores and ${riders.length} runners`, '💸');
            }}
          />
        )}
      </Panel>

      {failed && (
        <View style={[styles.failed, { backgroundColor: t.dangerSoft, borderColor: t.danger }]}>
          <Icon name="alert-circle" size={20} color="danger" />
          <View style={{ flex: 1, gap: 4 }}>
            <Text variant="title">
              {failed.name}: {naira(failed.net)} didn’t go through
            </Text>
            <Text color="textMuted">
              {failedPayout.reason}. They need to change their payout account, which asks for their PIN and a BVN check — so money only ever goes to the owner.
            </Text>
            <View style={styles.wrap}>
              <Button title="Text them how to fix it" size="sm" variant="secondary" onPress={() => toast(`${failed.name} has the steps by text`, '📱')} />
              <Button
                title="They fixed it — retry"
                size="sm"
                variant="brand"
                onPress={() => {
                  retryFailed();
                  toast(`${naira(failed.net)} sent to ${failed.name}`, '💸');
                }}
              />
            </View>
          </View>
        </View>
      )}

      <Panel title="Stores">
        <Row head cells={['Store', 'Orders', 'Sales', 'Commission', 'Payout']} />
        {stores.map((s) => (
          <Row key={s.vendorId} cells={[s.name, String(s.orders), naira(s.gross), naira(s.commission), naira(s.net)]} flag={s.failed ? 'Failed' : payoutsAt ? 'Paid' : undefined} />
        ))}
      </Panel>

      <Panel title="Campus Runners">
        <Row head cells={['Runner', 'Trips', 'Fees', 'Share', 'Pay + tips']} />
        {riders.map((r) => (
          <Row key={r.runnerId} cells={[`${BADGES[r.tier].emoji} ${r.name}`, String(r.deliveries), naira(r.fees), `${Math.round(BADGES[r.tier].share * 100)}%`, naira(r.pay)]} flag={payoutsAt ? 'Paid' : undefined} />
        ))}
      </Panel>
    </BizPage>
  );
}

function Summary({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text variant="small" color="textMuted">
        {label}
      </Text>
      <Text variant="h2">{value}</Text>
      <Text variant="small" color="textFaint">
        {detail}
      </Text>
    </View>
  );
}

function Row({ cells, head, flag }: { cells: string[]; head?: boolean; flag?: 'Paid' | 'Failed' }) {
  const t = useTheme();
  return (
    <View style={[styles.row, { borderColor: t.border }]}>
      {cells.map((c, i) => (
        <Text key={i} variant={head ? 'caption' : i === cells.length - 1 ? 'bodyStrong' : 'body'} color={head ? 'textMuted' : 'text'} numberOfLines={1} style={[{ flex: i === 0 ? 2 : 1 }, i > 0 && { textAlign: 'right' }]}>
          {c}
        </Text>
      ))}
      <View style={{ width: 64, alignItems: 'flex-end' }}>{flag && <Badge label={flag} tone={flag === 'Paid' ? 'success' : 'danger'} />}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  summaryRow: { flexDirection: 'row', gap: 18 },
  done: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg },
  failed: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: radius.lg, borderWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
