import { useState } from 'react';
import { StyleSheet, Switch, TextInput, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { BizPage, Panel } from '@/components/business/ui';
import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Divider } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { BUSINESS_VENDOR_ID } from '@/data/business';
import { vendorById, type MenuItem } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { naira } from '@/lib/format';
import { useBusiness } from '@/store/business';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const EMOJIS = ['🍛', '🍗', '🥘', '🍲', '🌶️', '🍌', '🧃', '🥤'];

export default function BusinessMenu() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const vendor = vendorById(BUSINESS_VENDOR_ID)!;
  const soldOut = useBusiness((s) => s.soldOut);
  const extraItems = useBusiness((s) => s.extraItems);
  const [adding, setAdding] = useState(false);

  const sections = [...vendor.menu, ...(extraItems.length ? [{ title: 'New this week', items: extraItems }] : [])];
  const all = sections.flatMap((s) => s.items);
  const out = all.filter((i) => soldOut[i.id] ?? i.soldOut).length;

  const list = (
    <View style={{ flex: 1.6, gap: 16 }}>
      <View style={styles.statRow}>
        <Badge label={`${all.length - out} in stock`} tone="success" icon="checkmark-circle" />
        <Badge label={`${out} sold out`} tone={out ? 'danger' : 'neutral'} icon="close-circle" />
        <View style={{ flex: 1 }} />
        <Button title={adding ? 'Close' : 'Add item'} icon={adding ? 'close' : 'add'} size="sm" variant={adding ? 'secondary' : 'brand'} onPress={() => setAdding(!adding)} />
      </View>
      {adding && <AddItemForm onDone={() => setAdding(false)} />}
      {sections.map((section) => (
        <Panel key={section.title} title={section.title} action={<Text variant="small" color="textMuted">{section.items.length} items</Text>}>
          {section.items.map((item, i) => (
            <View key={item.id}>
              {i > 0 && <Divider style={{ marginBottom: 12 }} />}
              <ItemRow item={item} />
            </View>
          ))}
        </Panel>
      ))}
    </View>
  );

  const side = (
    <View style={{ flex: 1, gap: 16, minWidth: 280 }}>
      <Panel title="Opening hours">
        {[
          ['Mon – Fri', '8:00 AM – 9:00 PM'],
          ['Saturday', '10:00 AM – 9:00 PM'],
          ['Sunday', '1:00 PM – 8:00 PM'],
        ].map(([d, h]) => (
          <View key={d} style={styles.between}>
            <Text variant="bodyStrong">{d}</Text>
            <Text color="textMuted">{h}</Text>
          </View>
        ))}
        <Button title="Edit hours" size="sm" variant="secondary" onPress={() => toast('Hours editor — closed days still accept pre-orders', '🕘')} />
      </Panel>
      <Panel title="Fulfilment">
        <Toggle label="Pickup at the stall" detail="Students skip the queue with a code" initial />
        <Toggle label="Delivery by Campus Runners" detail="₦500 per order, paid by the student" initial />
        <Toggle label="Accept pre-orders" detail="Timed to students’ timetables" initial />
      </Panel>
      <Panel title="Photo tips 📸">
        <Text variant="small" color="textMuted">
          Items with real photos get 2.3× more orders. Shoot in daylight, top-down, one plate per photo — we compress them so students use less data.
        </Text>
      </Panel>
    </View>
  );

  return (
    <BizPage>
      {isDesktop ? (
        <View style={{ flexDirection: 'row', gap: 24, alignItems: 'flex-start' }}>
          {list}
          {side}
        </View>
      ) : (
        <>
          {list}
          {side}
        </>
      )}
    </BizPage>
  );
}

function ItemRow({ item }: { item: MenuItem }) {
  const t = useTheme();
  const soldOut = useBusiness((s) => s.soldOut[item.id] ?? !!item.soldOut);
  const price = useBusiness((s) => s.prices[item.id] ?? item.price);
  const toggleSoldOut = useBusiness((s) => s.toggleSoldOut);
  const setPrice = useBusiness((s) => s.setPrice);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(`${price}`);

  return (
    <Animated.View layout={LinearTransition} style={[styles.item, { opacity: soldOut ? 0.55 : 1 }]}>
      <ArtTile emoji={item.emoji} gradient="ember" size={48} radius={14} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={styles.inline}>
          <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {item.name}
          </Text>
          {item.popular && <Badge label="Popular" tone="primary" icon="flame" />}
        </View>
        {editing ? (
          <View style={styles.inline}>
            <Text variant="bodyStrong">₦</Text>
            <TextInput
              value={draft}
              onChangeText={(v) => setDraft(v.replace(/\D/g, ''))}
              keyboardType="number-pad"
              autoFocus
              onSubmitEditing={() => {
                setPrice(item.id, Number(draft) || price);
                setEditing(false);
                toast(`${item.name} is now ${naira(Number(draft) || price)}`, '🏷️');
              }}
              style={[styles.priceInput, { color: t.text, borderColor: t.primary }]}
            />
            <Tap
              onPress={() => {
                setPrice(item.id, Number(draft) || price);
                setEditing(false);
              }}>
              <Text variant="smallStrong" color="primary">
                Save
              </Text>
            </Tap>
          </View>
        ) : (
          <Tap onPress={() => setEditing(true)} style={styles.inline} accessibilityLabel={`Edit price of ${item.name}`}>
            <Text variant="price">{naira(price)}</Text>
            <Text variant="small" color="textFaint">
              · edit
            </Text>
          </Tap>
        )}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Switch
          value={!soldOut}
          onValueChange={() => {
            toggleSoldOut(item.id);
            toast(soldOut ? `${item.name} is back in stock` : `${item.name} marked sold out for today`, soldOut ? '✅' : '⛔');
          }}
          trackColor={{ true: t.success, false: t.surfaceAlt }}
          thumbColor="#fff"
        />
        <Text variant="small" color={soldOut ? 'danger' : 'success'} style={{ fontSize: 11 }}>
          {soldOut ? 'Sold out' : 'In stock'}
        </Text>
      </View>
    </Animated.View>
  );
}

function Toggle({ label, detail, initial }: { label: string; detail: string; initial?: boolean }) {
  const t = useTheme();
  const [on, setOn] = useState(!!initial);
  return (
    <View style={styles.between}>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        <Text variant="small" color="textMuted">
          {detail}
        </Text>
      </View>
      <Switch value={on} onValueChange={setOn} trackColor={{ true: t.primary, false: t.surfaceAlt }} thumbColor="#fff" />
    </View>
  );
}

function AddItemForm({ onDone }: { onDone: () => void }) {
  const t = useTheme();
  const addItem = useBusiness((s) => s.addItem);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [emoji, setEmoji] = useState(EMOJIS[0]);
  const valid = name.trim().length > 2 && Number(price) > 0;

  return (
    <Animated.View entering={FadeInDown.springify().damping(18)}>
      <Panel title="New menu item">
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Item name, e.g. Spaghetti Jollof"
          placeholderTextColor={t.textFaint}
          style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceAlt }]}
        />
        <TextInput
          value={price}
          onChangeText={(v) => setPrice(v.replace(/\D/g, ''))}
          placeholder="Price in ₦"
          keyboardType="number-pad"
          placeholderTextColor={t.textFaint}
          style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceAlt }]}
        />
        <View style={[styles.inline, { flexWrap: 'wrap' }]}>
          {EMOJIS.map((e) => (
            <Chip key={e} label={e} selected={emoji === e} onPress={() => setEmoji(e)} />
          ))}
        </View>
        <Text variant="small" color="textMuted">
          Add a real photo later from your phone — it’s compressed before upload.
        </Text>
        <Button
          title="Add to menu"
          icon="add-circle"
          variant="brand"
          disabled={!valid}
          onPress={() => {
            addItem({ id: `new-${Date.now()}`, name: name.trim(), price: Number(price), emoji });
            toast(`${name.trim()} is live on your storefront`, '🎉');
            onDone();
          }}
        />
      </Panel>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  priceInput: { width: 90, height: 34, borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: 8, fontFamily: fonts.bold, fontSize: 15, outlineWidth: 0 },
  input: { height: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, paddingHorizontal: 14, fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
});
