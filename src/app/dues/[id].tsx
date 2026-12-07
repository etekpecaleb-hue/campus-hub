import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PaymentOverlay, PaymentPicker, paymentTitle, type PayStage } from '@/components/pay/payment';
import { savePdf } from '@/components/pdf';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Divider, Header, Screen } from '@/components/ui/layout';
import { Stripes } from '@/components/ui/stripes';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { communityById, people } from '@/data/chat';
import { duesById, duesTotal, type Dues } from '@/data/dues';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { useRemote } from '@/hooks/use-remote';
import { isLive, type Portal } from '@/lib/backend';
import { isUuid } from '@/lib/catalogue';
import { fromServer, zonedDate } from '@/lib/clock';
import { clockTime, compact, naira } from '@/lib/format';
import { isLivePayments, notOnlineYet, PaymentError, payments } from '@/lib/payments';
import { duesReceiptHtml } from '@/lib/receipt';
import { tickets, TicketsError, ticketsMessage } from '@/lib/tickets';
import { useEvents, type DuesReceipt } from '@/store/events';
import type { PaymentMethod } from '@/store/orders';
import { useProfile } from '@/store/profile';
import { useSession } from '@/store/session';
import { fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BAR_COLORS = [palette.ember, '#E8B923', palette.raspberry, '#7C5CFF', '#22B07D'];

export default function DuesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Live dues (a database id): read from the server and paid through Paystack.
  if (isLive && isUuid(id)) return <LiveDues id={id} />;
  const dues = duesById(id);
  if (!dues) {
    return (
      <Screen>
        <Header title="Dues not found" />
        <Text color="textMuted" style={{ padding: 24 }}>
          This dues collection has closed or moved.
        </Text>
      </Screen>
    );
  }
  return <DuesDetail dues={dues} />;
}

/** Live mode: what the server says about these dues, for the same screen as the prototype's. */
type LiveDuesInfo = {
  portal: Portal;
  community: string | null;
  treasurer: string | null;
  /** Network ms of the deadline, when there is one. */
  dueAt: number | null;
  receipt?: DuesReceipt;
  /** Paystack is switched on for this build: otherwise paying says it isn't available yet. */
  payable: boolean;
  reload: () => void;
};

function LiveDues({ id }: { id: string }) {
  const portal = useSession((s) => s.as);
  const summary = useRemote(`dues:${portal}:${id}`, () => tickets.duesSummary(portal, id));
  if (summary.loading) return <Screen />;
  const s = summary.data;
  if (!s) {
    const code = summary.error instanceof TicketsError ? summary.error.code : '';
    return (
      <Screen>
        <Header title={code === 'dues_not_found' ? 'Dues not found' : 'Couldn’t load these dues'} />
        <View style={{ padding: 24, gap: 12 }}>
          <Text color="textMuted">{ticketsMessage(summary.error)}</Text>
          {code !== 'dues_not_found' && <Button title="Try again" icon="refresh" variant="secondary" onPress={summary.reload} />}
        </View>
      </Screen>
    );
  }
  const dues: Dues = {
    id: s.id,
    communityId: s.community_id,
    title: s.title,
    session: s.session,
    prefix: s.receipt_prefix,
    items: s.items.map((i) => ({ label: i.label, amount: Number(i.amount_kobo) / 100 })),
    dueInDays: 0,
    paid: Number(s.paid),
    members: Math.max(1, Number(s.members)),
    treasurerId: '',
    spending: s.spending ?? [],
    lastSession: { session: '', collected: 0 },
  };
  const receipt: DuesReceipt | undefined = s.mine
    ? { receipt: s.mine.receipt_no, total: Number(s.mine.total_kobo) / 100, payment: 'card', paidAt: fromServer(Date.parse(s.mine.paid_at)) }
    : undefined;
  return (
    <DuesDetail
      dues={dues}
      live={{ portal, community: s.community, treasurer: s.treasurer, dueAt: s.due_at ? Date.parse(s.due_at) : null, receipt, payable: isLivePayments, reload: summary.reload }}
    />
  );
}

function DuesDetail({ dues, live }: { dues: Dues; live?: LiveDuesInfo }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const sampleReceipt = useEvents((s) => s.dues[dues.id]);
  const receipt = live ? live.receipt : sampleReceipt;
  const payer = useProfile((s) => `${s.firstName} ${s.lastName}`);
  const payDues = useEvents((s) => s.payDues);
  const [payment, setPayment] = useState<PaymentMethod>('transfer');
  const [stage, setStage] = useState<PayStage>('idle');
  const nowMs = useNow(60_000);
  const now = zonedDate(nowMs);

  const community = live ? { name: live.community ?? 'Your association' } : communityById(dues.communityId);
  const treasurer = live ? (live.treasurer ? { name: live.treasurer, initials: live.treasurer.slice(0, 1).toUpperCase(), avatar: undefined } : undefined) : people[dues.treasurerId];
  const total = duesTotal(dues);
  const deadline = live?.dueAt != null ? zonedDate(live.dueAt) : new Date(now);
  if (live?.dueAt == null) deadline.setDate(deadline.getDate() + dues.dueInDays);
  const daysLeft = live?.dueAt != null ? Math.max(0, Math.ceil((live.dueAt - nowMs) / 86_400_000)) : dues.dueInDays;
  // The server's count already includes this member once they've paid.
  const paidCount = dues.paid + (receipt && !live ? 1 : 0);
  const method = (r: DuesReceipt) => (live ? 'Paystack' : paymentTitle(r.payment));
  const pct = Math.round((paidCount / dues.members) * 100);

  const pay = async () => {
    setStage('processing');
    const target = live
      ? async () => {
          // The server opens (or reuses) this member's charge for the dues total; Paystack prices it from there.
          const id = await tickets.duesCheckout(live.portal, dues.id).catch((e: unknown) => Promise.reject(new PaymentError('dues', ticketsMessage(e))));
          return { purpose: 'dues' as const, id };
        }
      : notOnlineYet('dues');
    const result = await payments.pay({ amount: total, method: payment, simulateMs: 1600, target });
    if (!result.ok) {
      setStage('idle');
      toast(result.message, '⚠️');
      return;
    }
    if (live) live.reload();
    else payDues(dues.id, dues.prefix, total, payment);
    setStage('success');
    setTimeout(() => setStage('idle'), 1300);
  };

  const hero = (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 260, height: 260, right: -90, top: -120, opacity: 0.4 }]} />
      <Stripes color="rgba(255,255,255,0.045)" />
      <View style={styles.between}>
        <Badge label={`${dues.session} session`} tone="accent" />
        {receipt && (
          // The entering animation owns `transform`, so the tilt lives on an inner view.
          <Animated.View entering={FadeIn.duration(220)}>
            <View style={styles.stamp}>
              <Icon name="checkmark-circle" size={16} tint={palette.volt} />
              <Text style={{ fontFamily: fonts.extrabold, fontSize: 12, letterSpacing: 1, color: palette.volt }}>PAID</Text>
            </View>
          </Animated.View>
        )}
      </View>
      <View style={{ gap: 2 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: 'rgba(255,255,255,0.7)' }}>
          {community?.name} · {dues.title}
        </Text>
        <Text style={{ fontFamily: fonts.display, fontSize: 52, lineHeight: 56, color: '#fff' }}>{naira(total)}</Text>
      </View>
      <View style={styles.inline}>
        <Icon name={receipt ? 'receipt-outline' : 'time-outline'} size={15} tint="rgba(255,255,255,0.8)" />
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: 'rgba(255,255,255,0.85)' }}>
          {receipt
            ? `Receipt ${receipt.receipt} · ${clockTime(receipt.paidAt)}`
            : live && live.dueAt == null
              ? 'No deadline set'
              : `Due ${DAYS[deadline.getDay()]} ${deadline.getDate()} ${MONTHS[deadline.getMonth()]} · ${daysLeft} days left`}
        </Text>
      </View>
    </LinearGradient>
  );

  const breakdown = (
    <Card style={{ gap: 10 }}>
      <Text variant="h3">What it covers</Text>
      {dues.items.map((i) => (
        <View key={i.label} style={styles.between}>
          <Text color="textMuted">{i.label}</Text>
          <Text variant="bodyStrong">{naira(i.amount)}</Text>
        </View>
      ))}
      <Divider />
      <View style={styles.between}>
        <Text variant="bodyStrong">Total</Text>
        <Text variant="price">{naira(total)}</Text>
      </View>
      <Text variant="small" color="textFaint">
        No extra fees on dues — Campus Hub charges the association, not you.
      </Text>
    </Card>
  );

  const progress = (
    <Card style={{ gap: 10 }}>
      <View style={styles.between}>
        <Text variant="h3">Who’s paid</Text>
        <Text variant="smallStrong" color="primary">
          {pct}%
        </Text>
      </View>
      <View style={[styles.bar, { backgroundColor: t.surfaceAlt }]}>
        <LinearGradient colors={['#E8B923', '#067C35']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.barFill, { width: `${pct}%` }]} />
      </View>
      <Text variant="small" color="textMuted">
        {paidCount.toLocaleString()} of {dues.members.toLocaleString()} members{receipt ? ', including you' : ''}. Names are never shown — only the count.
      </Text>
    </Card>
  );

  const spending = (
    <Card style={{ gap: 12 }}>
      <View style={{ gap: 2 }}>
        <Text variant="h3">Where last session’s dues went</Text>
        <Text variant="small" color="textMuted">
          {dues.lastSession.collected ? `${naira(dues.lastSession.collected)} collected in ${dues.lastSession.session} · published by the executives` : 'Published by the executives'}
        </Text>
      </View>
      <View style={styles.stack}>
        {dues.spending.map((s, i) => (
          <View key={s.label} style={{ width: `${s.pct}%`, backgroundColor: BAR_COLORS[i % BAR_COLORS.length] }} />
        ))}
      </View>
      <View style={{ gap: 8 }}>
        {dues.spending.map((s, i) => (
          <View key={s.label} style={styles.between}>
            <View style={styles.inline}>
              <View style={[styles.swatch, { backgroundColor: BAR_COLORS[i % BAR_COLORS.length] }]} />
              <Text variant="small">{s.label}</Text>
            </View>
            <Text variant="smallStrong">
              {s.pct}%{dues.lastSession.collected ? ` · ₦${compact((dues.lastSession.collected * s.pct) / 100)}` : ''}
            </Text>
          </View>
        ))}
      </View>
    </Card>
  );

  const trust = (
    <Card style={{ gap: 12 }}>
      {treasurer && (
        <View style={styles.inline}>
          <Avatar initials={treasurer.initials} photo={treasurer.avatar} size={40} />
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">{treasurer.name}</Text>
            <Text variant="small" color="textMuted">
              Financial secretary · verified by the department
            </Text>
          </View>
          <Badge label="Verified" tone="trust" icon="shield-checkmark" />
        </View>
      )}
      <Text variant="small" color="textMuted">
        Payments go straight into the association’s registered account. You get an instant receipt — no cash to class reps, no hand-written slips to lose.
      </Text>
    </Card>
  );

  const payPanel = receipt ? (
    <Animated.View entering={FadeInDown.duration(220)} style={{ gap: 12 }}>
      <Card style={{ gap: 10, borderColor: t.success, borderWidth: 1.5 }}>
        <View style={styles.inline}>
          <View style={[styles.okIcon, { backgroundColor: t.success }]}>
            <Icon name="checkmark" size={18} tint="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">You’re all paid up</Text>
            <Text variant="small" color="textMuted">
              {naira(receipt.total)} via {method(receipt)} · {clockTime(receipt.paidAt)}
            </Text>
          </View>
        </View>
        <Text variant="small" color="textMuted">
          Receipt no. <Text variant="smallStrong">{receipt.receipt}</Text>. It’s also in your email, and the executives see your payment instantly — no need to show anyone a slip.
        </Text>
      </Card>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          title="Save receipt"
          icon="download-outline"
          variant="secondary"
          size="sm"
          onPress={() => savePdf(duesReceiptHtml({ dues, community: community?.name ?? 'Campus Hub', receipt, payer, method: method(receipt) }), 'Save receipt')}
        />
        <Button title="Back to community" icon="people-outline" variant="ghost" size="sm" onPress={() => router.push(`/community/${dues.communityId}`)} />
      </View>
    </Animated.View>
  ) : (
    <View style={{ gap: 12 }}>
      <Text variant="h3">Pay with</Text>
      <PaymentPicker value={payment} onChange={setPayment} />
    </View>
  );

  const payButton =
    !receipt &&
    (live && !live.payable ? (
      <Button title="Online payment isn’t switched on yet" icon="lock-closed" variant="brand" size="lg" full disabled />
    ) : (
      <Button title={`Pay ${naira(total)}`} icon="lock-closed" variant="brand" size="lg" full onPress={pay} />
    ));
  const overlay = <PaymentOverlay stage={stage} amount={total} method={payment} done={`${community?.name ?? 'Your association'} has your dues 🎓`} />;

  if (isDesktop) {
    return (
      <View style={{ flex: 1, backgroundColor: t.background }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 32, paddingTop: 28, paddingBottom: 56 }}>
          <View style={styles.desk}>
            <View style={{ flex: 1, gap: 18 }}>
              {hero}
              {progress}
              {spending}
            </View>
            <View style={{ width: 400, gap: 18 }}>
              {breakdown}
              {trust}
              {payPanel}
              {payButton}
            </View>
          </View>
        </ScrollView>
        {overlay}
      </View>
    );
  }

  return (
    <Screen>
      <Header title={`${community?.name ?? 'Association'} dues`} subtitle={`${dues.session} session`} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: receipt ? 40 : 120 }}>
        {hero}
        {breakdown}
        {progress}
        {spending}
        {trust}
        {payPanel}
      </ScrollView>
      {payButton && <View style={[styles.payBar, { backgroundColor: t.background, borderTopColor: t.border, paddingBottom: Math.max(insets.bottom, 12) }]}>{payButton}</View>}
      {overlay}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.xxl, padding: 20, gap: 14, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stamp: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 28, borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.volt, transform: [{ rotate: '-6deg' }] },
  bar: { height: 10, borderRadius: 5, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 5 },
  stack: { flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', gap: 2 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  okIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  payBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  desk: { flexDirection: 'row', gap: 24, alignItems: 'flex-start', width: '100%', maxWidth: 1100, alignSelf: 'center' },
});
