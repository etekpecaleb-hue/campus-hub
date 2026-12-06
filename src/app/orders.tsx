import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { Grid } from '@/components/web/grid';
import { Page, PageHeader } from '@/components/web/page';
import { useVendor } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { clockTime, naira } from '@/lib/format';
import { isActive, STATUS_COPY, useOrders, type Order } from '@/store/orders';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function OrdersScreen() {
  const { isDesktop } = useLayout();
  const orders = useOrders((s) => s.orders);
  const cards = orders.map((o, i) => (
    <Animated.View key={o.id} entering={FadeInDown.delay(i * 60).duration(220)}>
      <OrderCard order={o} />
    </Animated.View>
  ));

  if (isDesktop) {
    const live = orders.filter(isActive).length;
    return (
      <Page>
        <PageHeader
          eyebrow="Orders"
          title="My orders"
          subtitle={live ? `${live} order${live > 1 ? 's' : ''} on the way right now.` : 'Track, rate and reorder from here.'}
        />
        <Grid minItemWidth={420} maxColumns={2} gap={16}>
          {cards}
        </Grid>
      </Page>
    );
  }

  return (
    <Screen>
      <Header title="My orders" subtitle={`${orders.length} order${orders.length === 1 ? '' : 's'}`} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>{cards}</ScrollView>
    </Screen>
  );
}

function OrderCard({ order: o }: { order: Order }) {
  const t = useTheme();
  const vendor = useVendor(o.vendorId);
  const live = isActive(o);
  if (!vendor) return null;
  return (
    <Tap
      hoverLift
      scaleTo={0.98}
      onPress={() => router.push(`/order/${o.id}`)}
      style={[styles.card, { backgroundColor: t.surface, borderColor: live ? t.primary : t.border }]}>
      <Photo id={vendor.cover} requestWidth={64} requestHeight={64} width={60} height={60} radius={16} fallbackEmoji={vendor.emoji} fallbackGradient={vendor.gradient} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text variant="title" numberOfLines={1}>
          {vendor.name}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {o.lines.map((l) => `${l.qty}× ${l.name}`).join(', ')}
        </Text>
        <View style={styles.row}>
          <Badge
            label={
              live
                ? STATUS_COPY[o.status].title
                : o.status === 'refunded'
                  ? o.issue === 'declined'
                    ? 'Refunded · the store declined'
                    : 'Refunded · seal broken'
                  : o.fulfillment === 'delivery'
                    ? 'Delivered'
                    : 'Collected'
            }
            tone={live ? 'primary' : o.status === 'refunded' ? 'warning' : 'success'}
          />
          <Text variant="small" color="textFaint">
            {o.id} · {clockTime(o.createdAt)}
          </Text>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text variant="price">{naira(o.quote.total)}</Text>
        <Icon name="chevron-forward" size={16} color="textFaint" />
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.xl,
    borderWidth: 1,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
});
