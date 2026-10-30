import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { HandoverSheet, VendorOrderCard } from '@/components/business/order-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Segmented } from '@/components/ui/segmented';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { naira } from '@/lib/format';
import { useBusiness, type VendorOrder, type VendorOrderStatus } from '@/store/business';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Column = { key: VendorOrderStatus; title: string; hint: string };

const COLUMNS: Column[] = [
  { key: 'new', title: 'New', hint: 'Accept within 3 min' },
  { key: 'preparing', title: 'Preparing', hint: 'Mark ready when packed' },
  { key: 'ready', title: 'Ready', hint: 'Pickup: check the student’s code · Delivery: seal the bag for the runner' },
  { key: 'completed', title: 'Done today', hint: 'Paid into your balance' },
];

export default function BusinessOrders() {
  const t = useTheme();
  const { isDesktop, bottomSpace } = useLayout();
  const orders = useBusiness((s) => s.orders);
  const simulate = useBusiness((s) => s.simulateOrder);
  const [tab, setTab] = useState<VendorOrderStatus>('new');
  const [handover, setHandover] = useState<VendorOrder | null>(null);

  // Deliveries on their way stay in Ready (marked "with runner") until the student confirms.
  const by = (status: VendorOrderStatus) => orders.filter((o) => o.status === status || (status === 'ready' && o.status === 'with_runner'));
  const doneTotal = by('completed').reduce((n, o) => n + o.total, 0);

  const addTestOrder = () => {
    const o = simulate();
    toast(o ? `New order ${o.id} · ${naira(o.total)}` : 'Your store is closed — open it to receive orders', o ? '🔔' : '🌙');
  };

  const empty = (col: Column) => (
    <View style={[styles.empty, { borderColor: t.border }]}>
      <Text style={{ fontSize: 28 }}>{col.key === 'new' ? '😌' : col.key === 'completed' ? '🧾' : '🍳'}</Text>
      <Text variant="small" color="textMuted" center>
        {col.key === 'new' ? 'No new orders — they’ll pop in here with a sound.' : 'Nothing here right now.'}
      </Text>
    </View>
  );

  if (isDesktop) {
    return (
      <View style={{ flex: 1 }}>
        <View style={[styles.toolbar, { borderColor: t.border }]}>
          <Badge label={`${by('new').length} new`} tone="accent" icon="notifications" />
          <Badge label={`${by('preparing').length} preparing`} tone="warning" />
          <Badge label={`${by('ready').length} ready`} tone="primary" />
          <Text variant="small" color="textMuted">
            · {naira(doneTotal)} completed today
          </Text>
          <View style={{ flex: 1 }} />
          <Button title="Simulate an order" icon="flask-outline" size="sm" variant="secondary" onPress={addTestOrder} />
        </View>
        <ScrollView horizontal contentContainerStyle={styles.board} showsHorizontalScrollIndicator={false}>
          {COLUMNS.map((col) => {
            const list = by(col.key);
            return (
              <View key={col.key} style={[styles.column, { backgroundColor: t.surfaceSunken }]}>
                <View style={styles.colHead}>
                  <Text variant="h3">{col.title}</Text>
                  <View style={[styles.count, { backgroundColor: col.key === 'new' && list.length ? t.accent : t.surfaceAlt }]}>
                    <Text variant="smallStrong" style={{ color: col.key === 'new' && list.length ? t.onAccent : t.text }}>
                      {list.length}
                    </Text>
                  </View>
                </View>
                <Text variant="small" color="textFaint" style={{ marginTop: -6 }}>
                  {col.hint}
                </Text>
                <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
                  {list.length ? list.map((o) => <VendorOrderCard key={o.id} order={o} onHandover={setHandover} />) : empty(col)}
                </ScrollView>
              </View>
            );
          })}
        </ScrollView>
        {handover && <HandoverSheet order={handover} onClose={() => setHandover(null)} />}
      </View>
    );
  }

  const list = by(tab);
  const col = COLUMNS.find((c) => c.key === tab)!;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: 14, gap: 10 }}>
        <Segmented<VendorOrderStatus>
          value={tab}
          onChange={setTab}
          options={COLUMNS.map((c) => ({ key: c.key, label: `${c.key === 'completed' ? 'Done' : c.title} ${by(c.key).length}` }))}
        />
        <View style={styles.mobileHint}>
          <Icon name="information-circle-outline" size={14} color="textFaint" />
          <Text variant="small" color="textFaint" style={{ flex: 1 }}>
            {col.hint}
          </Text>
          <Button title="Simulate" icon="flask-outline" size="sm" variant="ghost" onPress={addTestOrder} />
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 14, gap: 12, paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
        {list.length ? list.map((o) => <VendorOrderCard key={o.id} order={o} onHandover={setHandover} />) : empty(col)}
      </ScrollView>
      {handover && <HandoverSheet order={handover} onClose={() => setHandover(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 28, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  board: { padding: 20, gap: 16, flexGrow: 1 },
  column: { width: 340, borderRadius: radius.xxl, padding: 14, gap: 12 },
  colHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { minWidth: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  empty: { alignItems: 'center', gap: 8, padding: 24, borderRadius: radius.xl, borderWidth: 1, borderStyle: 'dashed' },
  mobileHint: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
