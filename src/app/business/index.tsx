import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { BarChart, BizPage, KpiGrid, KpiTile, Panel, ShareBars } from '@/components/business/ui';
import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { Grid } from '@/components/web/grid';
import { adResults, bank, COMMISSION_RATE, customerMix, hourly, owner, reviews, topItems, weekSales } from '@/data/business';
import { useLayout } from '@/hooks/use-layout';
import { useMyStoreHours } from '@/hooks/use-live-vendor';
import { dayLabel, todayKey, WEEK } from '@/lib/hours';
import { compact, greeting, naira } from '@/lib/format';
import { useBusiness } from '@/store/business';
import { fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function BusinessOverview() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const orders = useBusiness((s) => s.orders);
  const hours = useMyStoreHours();
  const todayDay = todayKey();
  const counts = {
    new: orders.filter((o) => o.status === 'new').length,
    preparing: orders.filter((o) => o.status === 'preparing').length,
    ready: orders.filter((o) => o.status === 'ready').length,
  };
  const today = weekSales[weekSales.length - 1];
  const avgSales = weekSales.reduce((n, d) => n + d.sales, 0) / weekSales.length;
  const avgOrders = Math.round(weekSales.reduce((n, d) => n + d.orders, 0) / weekSales.length);
  const liveSales = orders.filter((o) => o.status !== 'declined').reduce((n, o) => n + o.total, 0);
  const salesToday = Math.max(today.sales, liveSales);
  const ordersToday = Math.max(today.orders, orders.filter((o) => o.status !== 'declined').length);
  const peak = hourly.reduce((best, h, i) => (h.orders > hourly[best].orders ? i : best), 0);
  const lunchShare = Math.round((hourly.slice(4, 7).reduce((n, h) => n + h.orders, 0) / hourly.reduce((n, h) => n + h.orders, 0)) * 100);

  return (
    <BizPage>
      <View style={[styles.head, !isDesktop && { flexDirection: 'column', alignItems: 'flex-start' }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" color="textMuted">
            {WEEK.find((w) => w.key === todayDay)?.long} · {hours[todayDay].open ? `Open ${dayLabel(hours[todayDay])}` : 'Closed today'} · Food Court, Stall 4
          </Text>
          <Text variant="display">
            {greeting()}, {owner.firstName} 👋🏾
          </Text>
          <Text color="textMuted">Here’s how your kitchen is doing today.</Text>
        </View>
        <Button
          title={counts.new ? `${counts.new} new order${counts.new > 1 ? 's' : ''} waiting` : 'Open live orders'}
          variant="brand"
          icon="receipt"
          iconRight="arrow-forward"
          onPress={() => router.navigate('/business/orders')}
        />
      </View>

      <KpiGrid minItemWidth={200}>
        <KpiTile label="Sales today" value={naira(salesToday)} delta={`${Math.round(((salesToday - avgSales) / avgSales) * 100)}% vs your daily average`} icon="cash-outline" />
        <KpiTile label="Orders today" value={`${ordersToday}`} delta={`${ordersToday - avgOrders >= 0 ? '+' : ''}${ordersToday - avgOrders} vs your daily average`} icon="receipt-outline" />
        <KpiTile label="Avg. prep time" value="14 min" delta="2 min faster this week" icon="timer-outline" />
        <KpiTile label="Rating" value="4.8 ★" delta="1.2k reviews · top 3 on campus" icon="star-outline" />
      </KpiGrid>

      <Grid minItemWidth={380} maxColumns={2} gap={16}>
        <Animated.View entering={FadeInDown.duration(220)}>
          <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.live}>
            <View style={[styles.glow, { backgroundColor: palette.ember, width: 260, height: 260, right: -80, top: -120, opacity: 0.45 }]} />
            <Stripes color="rgba(255,255,255,0.045)" />
            <View style={styles.inline}>
              <Badge label="Live orders" tone="accent" icon="radio" />
              <View style={{ flex: 1 }} />
              <Tap onPress={() => router.navigate('/business/orders')}>
                <Text variant="smallStrong" style={{ color: '#fff' }}>
                  Open queue →
                </Text>
              </Tap>
            </View>
            <View style={styles.liveRow}>
              {([
                ['New', counts.new, '#F2C230'],
                ['Preparing', counts.preparing, '#E8B923'],
                ['Ready', counts.ready, '#FF8A5B'],
              ] as const).map(([label, n, color]) => (
                <Tap key={label} scaleTo={0.97} onPress={() => router.navigate('/business/orders')} style={styles.liveStat}>
                  <Text style={{ fontFamily: fonts.display, fontSize: 44, lineHeight: 48, color }}>{n}</Text>
                  <Text variant="smallStrong" style={{ color: 'rgba(255,255,255,0.85)' }}>
                    {label}
                  </Text>
                </Tap>
              ))}
            </View>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)' }}>
              Accept within 3 minutes to keep your “fast vendor” badge. Pre-orders show the time the student needs it.
            </Text>
          </LinearGradient>
        </Animated.View>

        <Panel title="Sales this week" action={<Badge label={`${naira(weekSales.reduce((n, d) => n + d.sales, 0))} total`} tone="primary" />}>
          <BarChart data={weekSales.map((d) => ({ label: d.day, value: d.sales }))} format={(n) => `₦${compact(n)}`} />
        </Panel>

        <Panel title="When students order" action={<Badge label={`Peak ${hourly[peak].hour}`} tone="primary" icon="flame" />}>
          <BarChart data={hourly.map((h) => ({ label: h.hour, value: h.orders }))} highlight={peak} height={150} />
          <View style={[styles.tip, { backgroundColor: t.primarySoft }]}>
            <Icon name="bulb" size={16} color="primary" />
            <Text variant="small" style={{ flex: 1 }}>
              {lunchShare}% of today’s orders came between 12 and 3pm. Turn on <Text variant="smallStrong">pre-orders</Text> so students order before class ends and your rush spreads out.
            </Text>
          </View>
        </Panel>

        <Panel title="Top items" action={<Button title="Edit menu" size="sm" variant="secondary" onPress={() => router.navigate('/business/menu')} />}>
          {topItems.map((item, i) => (
            <View key={item.itemId} style={styles.inline}>
              <Text style={{ fontFamily: fonts.display, fontSize: 20, width: 22, color: i === 0 ? t.primary : t.textFaint }}>{i + 1}</Text>
              <ArtTile emoji={item.emoji} gradient={i === 0 ? 'ember' : 'flame'} size={40} radius={12} />
              <View style={{ flex: 1 }}>
                <Text variant="smallStrong" numberOfLines={1}>
                  {item.name}
                </Text>
                <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                  {item.sold} sold this week
                </Text>
              </View>
              <Text variant="smallStrong">{naira(item.revenue)}</Text>
            </View>
          ))}
        </Panel>

        <Panel title="Your ad this month" action={<Button title="Ads" size="sm" variant="secondary" onPress={() => router.navigate('/business/ads')} />}>
          <View style={styles.inline}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 30, color: t.text }}>{adResults.orders} orders</Text>
              <Text variant="small" color="textMuted">
                from your Boost ad · {naira(adResults.sales)} in sales
              </Text>
            </View>
            <View style={[styles.roi, { backgroundColor: t.successSoft }]}>
              <Text style={{ fontFamily: fonts.display, fontSize: 22, color: t.success }}>{Math.round(adResults.sales / adResults.spent)}×</Text>
              <Text variant="caption" color="success" style={{ fontSize: 9 }}>
                return
              </Text>
            </View>
          </View>
          <Text variant="small" color="textMuted">
            {compact(adResults.views)} views · {adResults.taps} taps · most orders from {adResults.topHostel} at {adResults.bestSlot}
          </Text>
        </Panel>

        <Panel title="Next payout">
          <Text style={{ fontFamily: fonts.display, fontSize: 30, color: t.text }}>{naira(Math.round(today.sales * (1 - COMMISSION_RATE)))}</Text>
          <Text variant="small" color="textMuted">
            Tomorrow, 9:00 AM → {bank.name} {bank.account}. Only orders the student confirmed (pickup code or seal scan) are paid out.
          </Text>
          <Button title="See payouts" size="sm" variant="secondary" iconRight="arrow-forward" onPress={() => router.navigate('/business/payouts')} />
        </Panel>

        <Panel title="Who orders from you">
          <ShareBars data={customerMix} />
        </Panel>

        <Panel title="Latest reviews" action={<Badge label="4.8 ★" tone="warning" />}>
          {reviews.map((r) => (
            <View key={r.name} style={{ gap: 2 }}>
              <View style={styles.inline}>
                <Text variant="smallStrong">{r.name}</Text>
                <Text variant="small" style={{ color: t.warning }}>
                  {'★'.repeat(r.stars)}
                </Text>
                <View style={{ flex: 1 }} />
                <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
                  {r.when}
                </Text>
              </View>
              <Text variant="small" color="textMuted">
                {r.text}
              </Text>
            </View>
          ))}
        </Panel>
      </Grid>
    </BizPage>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: 16 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  live: { borderRadius: radius.xxl, padding: 22, gap: 16, overflow: 'hidden', minHeight: 250 },
  glow: { position: 'absolute', borderRadius: 999 },
  liveRow: { flexDirection: 'row', gap: 10 },
  liveStat: { flex: 1, padding: 12, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.06)' },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: radius.md },
  roi: { alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.lg },
});
