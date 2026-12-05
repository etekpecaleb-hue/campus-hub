import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { BizPage, Panel } from '@/components/business/ui';
import { PayoutAccountSheet } from '@/components/pay/payout-account-sheet';
import { Avatar } from '@/components/ui/avatar';
import { InviteStaffSheet } from '@/components/business/vendor-sheets';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Divider } from '@/components/ui/layout';
import { Stripes } from '@/components/ui/stripes';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Grid } from '@/components/web/grid';
import { adResults, bank, COMMISSION_RATE, payouts, staff, weekSales } from '@/data/business';
import { useBusinessVendorId } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { dbVendorId } from '@/lib/catalogue';
import { naira } from '@/lib/format';
import { isLivePayments, messageOf, PaymentError } from '@/lib/payments';
import { withdraw, type SavedAccount } from '@/lib/payments/payouts';
import { useBusiness } from '@/store/business';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function BusinessPayouts() {
  const [inviting, setInviting] = useState(false);
  const invites = useBusiness((s) => s.staffInvites);
  const t = useTheme();
  const { isDesktop } = useLayout();
  const orders = useBusiness((s) => s.orders);
  const adPlan = useBusiness((s) => s.adPlan);
  // Live payments: the account saved through Paystack this session, and the bank sheet.
  const [account, setAccount] = useState<SavedAccount | null>(null);
  const [changing, setChanging] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  // The signed-in store's database id (live), or the sample store's.
  const storeId = useBusinessVendorId();
  const party = { partyType: 'vendor' as const, partyId: (storeId && dbVendorId(storeId)) || '' };

  const withdrawNow = async () => {
    if (!isLivePayments) {
      toast('Instant withdrawal requested — usually lands in minutes', '⚡');
      return;
    }
    setWithdrawing(true);
    try {
      const res = await withdraw(party);
      toast(
        res.status === 'requested'
          ? `${naira(res.amountKobo / 100)} goes out once your new account’s 24-hour wait ends`
          : `${naira(res.amountKobo / 100)} is on its way to your bank — usually minutes`,
        '⚡',
      );
    } catch (e) {
      if (e instanceof PaymentError && e.code === 'add_a_verified_payout_account_first') setChanging(true);
      toast(messageOf(e), '⚠️');
    } finally {
      setWithdrawing(false);
    }
  };

  const completed = orders.filter((o) => o.status === 'completed').reduce((n, o) => n + o.total, 0);
  const held = orders.filter((o) => o.status === 'preparing' || o.status === 'ready' || o.status === 'with_runner' || o.status === 'new').reduce((n, o) => n + o.total, 0);
  const available = Math.round(completed * (1 - COMMISSION_RATE));

  const gross = weekSales.reduce((n, d) => n + d.sales, 0);
  const commission = Math.round(gross * COMMISSION_RATE);
  const adFees = adPlan ? Math.round(adResults.spent / 4) : 0;
  const net = gross - commission - adFees;

  return (
    <BizPage>
      <Grid minItemWidth={300} maxColumns={3} gap={16}>
        <Animated.View entering={FadeInDown.duration(220)}>
          <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.balance}>
            <View style={[styles.glow, { backgroundColor: palette.ember, width: 240, height: 240, right: -90, top: -110, opacity: 0.45 }]} />
            <Stripes color="rgba(255,255,255,0.045)" />
            <Badge label="Available today" tone="accent" icon="wallet" />
            <Text style={{ fontFamily: fonts.display, fontSize: 38, lineHeight: 42, color: '#fff' }}>{naira(available)}</Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)' }}>
              Paid out tomorrow at 9:00 AM to {account ? `${account.bankName} •••• ${account.last4}` : `${bank.name} ${bank.account}`}.
            </Text>
            <Button title="Withdraw now" variant="accent" size="sm" icon="flash" loading={withdrawing} onPress={withdrawNow} />
          </LinearGradient>
        </Animated.View>
        <Panel title="Held until handover">
          <Text style={{ fontFamily: fonts.display, fontSize: 30, color: t.text }}>{naira(Math.round(held * (1 - COMMISSION_RATE)))}</Text>
          <Text variant="small" color="textMuted">
            Money for orders in progress. It moves to “available” the moment you confirm the student’s pickup code — that protects both of you.
          </Text>
        </Panel>
        <Panel title="Payout account">
          <View style={styles.inline}>
            <View style={[styles.bankIcon, { backgroundColor: t.primarySoft }]}>
              <Icon name="business" size={20} color="primary" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{account ? `${account.bankName} •••• ${account.last4}` : `${bank.name} ${bank.account}`}</Text>
              <Text variant="small" color="textMuted">
                {account ? account.accountName : bank.holder}
              </Text>
            </View>
          </View>
          <Button
            title="Change account"
            size="sm"
            variant="secondary"
            onPress={() => (isLivePayments ? setChanging(true) : toast('Changing payout accounts needs your PIN and a BVN check', '🔐'))}
          />
          {changing && <PayoutAccountSheet party={party} onClose={() => setChanging(false)} onSaved={setAccount} />}
        </Panel>
      </Grid>

      <Grid minItemWidth={380} maxColumns={2} gap={16}>
        <Panel title="This week, line by line" action={<Badge label="Transparent fees" tone="success" icon="eye" />}>
          <Line label="Sales from students" value={naira(gross)} />
          <Line label={`Campus Hub commission (${Math.round(COMMISSION_RATE * 100)}%)`} value={`− ${naira(commission)}`} muted />
          <Line label={adPlan ? 'Boost ad plan (this week)' : 'Ad plan'} value={adPlan ? `− ${naira(adFees)}` : '₦0'} muted />
          <Divider />
          <View style={styles.between}>
            <Text variant="h3">You receive</Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 26, color: t.text }}>{naira(net)}</Text>
          </View>
          <View style={[styles.bar, { backgroundColor: t.surfaceAlt }]}>
            <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${(net / gross) * 100}%` }]} />
          </View>
          <Text variant="small" color="textMuted">
            Students pay the service and delivery fees separately — they never come out of your sales.
          </Text>
        </Panel>

        <Panel title="Payout history">
          {payouts.map((p, i) => {
            const fee = Math.round(p.gross * COMMISSION_RATE);
            return (
              <View key={p.id}>
                {i > 0 && <Divider style={{ marginBottom: 10 }} />}
                <View style={styles.inline}>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{p.date}</Text>
                    <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                      {p.orders} orders · {naira(fee)} commission{p.adFees ? ` · ${naira(p.adFees)} ads` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text variant="price">{naira(p.gross - fee - p.adFees)}</Text>
                    <Badge label={p.status} tone="success" icon="checkmark" />
                  </View>
                </View>
              </View>
            );
          })}
        </Panel>
      </Grid>

      <Panel title="Your team" action={<Button title="Add staff" size="sm" variant="secondary" icon="person-add-outline" onPress={() => setInviting(true)} />}>
        <View style={[styles.inline, { flexWrap: 'wrap', gap: 16 }]}>
          {staff.map((s) => (
            <View key={s.name} style={[styles.inline, { minWidth: isDesktop ? 240 : '100%' }]}>
              <Avatar initials={s.initials} size={40} gradient="flame" />
              <View>
                <Text variant="bodyStrong">{s.name}</Text>
                <Text variant="small" color="textMuted">
                  {s.role}
                </Text>
              </View>
            </View>
          ))}
          {invites.map((s) => (
            <View key={s.id} style={[styles.inline, { minWidth: isDesktop ? 240 : '100%' }]}>
              <Avatar initials={s.name.slice(0, 2).toUpperCase()} size={40} gradient="dusk" />
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{s.name}</Text>
                <Text variant="small" color="textMuted">
                  {s.role} · {s.phone}
                </Text>
              </View>
              <Badge label="Invite sent" tone="warning" />
            </View>
          ))}
        </View>
        {inviting && <InviteStaffSheet onClose={() => setInviting(false)} />}
      </Panel>
    </BizPage>
  );
}

function Line({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <View style={styles.between}>
      <Text color={muted ? 'textMuted' : 'text'}>{label}</Text>
      <Text variant="bodyStrong" color={muted ? 'textMuted' : 'text'}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  balance: { borderRadius: radius.xxl, padding: 22, gap: 12, overflow: 'hidden', minHeight: 220 },
  glow: { position: 'absolute', borderRadius: 999 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  bankIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 10, borderRadius: 5, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
});
