import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { HoursEditor } from '@/components/business/hours-editor';
import { BizPage, Panel } from '@/components/business/ui';
import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Divider } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stepper } from '@/components/ui/stepper';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { BUSINESS_VENDOR_ID } from '@/data/business';
import { categories, CONDITION_LABEL, isSoldOut, shelfById, vendorById, type CategoryId, type Condition, type MenuItem, type MenuSection } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { useStoreMenu } from '@/hooks/use-store-menu';
import { naira } from '@/lib/format';
import { fromPicker, media, uploadError, uploadLabel, useUpload } from '@/lib/media';
import { useBusiness } from '@/store/business';
import { useSession } from '@/store/session';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const EMOJIS = ['🍛', '🍗', '🥘', '🍲', '🌶️', '🍌', '🧃', '🥤', '🍪', '📦'];
const CONDITIONS: Condition[] = ['new', 'uk-used', 'used'];
const shelfLabel = (id: string) => {
  const { dept, shelf } = shelfById(id);
  return `${dept.label} › ${shelf.label}`;
};

/**
 * Products & shelves: the vendor's storefront as students see it. Each section sits on a shared
 * market shelf (that's how it shows up in the Market); counted items show stock, cooked food a sold-out switch.
 */
export default function BusinessMenu() {
  const { isDesktop } = useLayout();
  const vendor = vendorById(BUSINESS_VENDOR_ID)!;
  const menu = useStoreMenu(vendor);
  const [adding, setAdding] = useState<'product' | 'shelf' | null>(null);

  const all = menu.flatMap((s) => s.items);
  const out = all.filter(isSoldOut).length;
  const shelfCount = new Set(menu.map((s) => s.shelf)).size;

  const list = (
    <View style={{ flex: 1.6, gap: 16 }}>
      {!isDesktop && <HoursEditor collapsible />}
      <View style={styles.statRow}>
        <Badge label={`${all.length - out} on sale`} tone="success" icon="checkmark-circle" />
        <Badge label={`${out} sold out`} tone={out ? 'danger' : 'neutral'} icon="close-circle" />
        <Badge label={`${shelfCount} market shelves`} tone="neutral" icon="file-tray-stacked-outline" />
        <View style={{ flex: 1 }} />
        <Button title="Add shelf" icon="file-tray-outline" size="sm" variant="secondary" onPress={() => setAdding(adding === 'shelf' ? null : 'shelf')} />
        <Button title="Add product" icon="add" size="sm" variant="brand" onPress={() => setAdding(adding === 'product' ? null : 'product')} />
      </View>
      {adding === 'product' && <AddProductForm sections={menu} onDone={() => setAdding(null)} />}
      {adding === 'shelf' && <AddShelfForm onDone={() => setAdding(null)} />}
      {menu.map((section) => (
        <SectionPanel key={section.title} section={section} />
      ))}
    </View>
  );

  const side = (
    <View style={{ flex: 1, gap: 16, minWidth: 280 }}>
      {isDesktop && <HoursEditor />}
      <Panel title="How students find you">
        <Text variant="small" color="textMuted">
          Every section sits on a market shelf — “Food › Rice dishes”, “Phones › Chargers & cables”. Students browsing that shelf in the Market see your
          items next to other stores’, and tapping one opens your store. Pick the shelf that fits best.
        </Text>
      </Panel>
      <Panel title="Fulfilment">
        <ServiceToggle label="Pickup at the stall" detail="Students skip the queue with a code" initial />
        <ServiceToggle label="Delivery by Campus Runners" detail="₦500 per order, paid by the student" initial />
        <ServiceToggle label="Accept pre-orders" detail="Timed to students’ timetables" initial />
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

/** Department chips, then that department's shelves. */
function ShelfPicker({ value, onPick }: { value?: string; onPick: (shelf: string) => void }) {
  const [dept, setDept] = useState<CategoryId>(value ? shelfById(value).dept.id : 'food');
  const current = categories.find((c) => c.id === dept)!;
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.wrap}>
        {categories.map((c) => (
          <Chip key={c.id} label={c.label} emoji={c.emoji} selected={dept === c.id} onPress={() => setDept(c.id)} />
        ))}
      </View>
      <View style={styles.wrap}>
        {current.shelves.map((s) => (
          <Chip key={s.id} label={s.label} icon="file-tray-outline" selected={value === s.id} onPress={() => onPick(s.id)} />
        ))}
      </View>
    </View>
  );
}

function SectionPanel({ section }: { section: MenuSection }) {
  const t = useTheme();
  const moveSection = useBusiness((s) => s.moveSection);
  const [moving, setMoving] = useState(false);

  return (
    <Panel
      title={section.title}
      action={
        <Tap onPress={() => setMoving(!moving)} style={[styles.shelfPill, { backgroundColor: t.surfaceAlt }]} accessibilityLabel={`Change the market shelf for ${section.title}`}>
          <Text variant="small" color="textMuted" numberOfLines={1} style={{ fontSize: 12 }}>
            {shelfLabel(section.shelf)}
          </Text>
          <Text variant="smallStrong" color="primary" style={{ fontSize: 12 }}>
            {moving ? 'Done' : 'Move'}
          </Text>
        </Tap>
      }>
      {moving && (
        <Animated.View entering={FadeInDown.duration(220)} style={{ gap: 8, marginBottom: 6 }}>
          <Text variant="small" color="textMuted">
            Which market shelf should “{section.title}” sit on?
          </Text>
          <ShelfPicker
            value={section.shelf}
            onPick={(shelf) => {
              moveSection(section.title, shelf);
              setMoving(false);
              toast(`${section.title} now shows under ${shelfLabel(shelf)} in the Market`, '🗂️');
            }}
          />
          <Divider />
        </Animated.View>
      )}
      {section.items.length === 0 ? (
        <Text variant="small" color="textMuted">
          No products on this shelf yet — use “Add product”.
        </Text>
      ) : (
        section.items.map((item, i) => (
          <View key={item.id}>
            {i > 0 && <Divider style={{ marginBottom: 12 }} />}
            <ItemRow item={item} />
          </View>
        ))
      )}
    </Panel>
  );
}

/**
 * Live: a photo from the phone, compressed and uploaded to the store's product photos (as the
 * signed-in store account). Returns its media ref, or undefined if cancelled or refused.
 */
function useProductPhoto() {
  const storeId = useSession((s) => s.accounts.vendor?.vendorIds[0]);
  const { upload, progress } = useUpload();
  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const asset = res.canceled ? undefined : res.assets[0];
    if (!asset) return undefined;
    try {
      const up = await upload('product', fromPicker(asset), { storeId });
      toast(up.bytes ? `Photo added — compressed to ${Math.max(1, Math.round(up.bytes / 1024))} KB` : 'Photo added', '📸');
      return up.ref;
    } catch (e) {
      toast(uploadError(e), '⚠️');
      return undefined;
    }
  };
  return { pick, progress };
}

function ItemRow({ item }: { item: MenuItem }) {
  const t = useTheme();
  const vendor = vendorById(BUSINESS_VENDOR_ID)!;
  const toggleSoldOut = useBusiness((s) => s.toggleSoldOut);
  const setPrice = useBusiness((s) => s.setPrice);
  const setOldPrice = useBusiness((s) => s.setOldPrice);
  const setStock = useBusiness((s) => s.setStock);
  const setPhoto = useBusiness((s) => s.setPhoto);
  const productPhoto = useProductPhoto();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(`${item.price}`);
  const [wasDraft, setWasDraft] = useState(item.oldPrice ? `${item.oldPrice}` : '');
  const soldOut = isSoldOut(item);
  const photo = item.photos?.[0];
  const counted = item.stock !== undefined;

  const save = () => {
    const price = Number(draft) || item.price;
    const was = Number(wasDraft);
    setPrice(item.id, price);
    setOldPrice(item.id, was > price ? was : null);
    setEditing(false);
    toast(was > price ? `${item.name}: ${naira(price)}, was ${naira(was)}` : `${item.name} is now ${naira(price)}`, '🏷️');
  };

  return (
    <Animated.View layout={LinearTransition} style={[styles.item, { opacity: soldOut ? 0.55 : 1 }]}>
      {photo ? (
        <Photo id={photo} requestWidth={96} requestHeight={96} width={48} height={48} radius={14} fallbackEmoji={item.emoji} fallbackGradient={vendor.gradient} />
      ) : (
        <ArtTile emoji={item.emoji} gradient="ember" size={48} radius={14} />
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={styles.inline}>
          <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {item.name}
          </Text>
          {item.popular && <Badge label="Popular" tone="primary" icon="flame" />}
          {item.condition && item.condition !== 'new' && <Badge label={CONDITION_LABEL[item.condition]} tone="warning" />}
        </View>
        {editing ? (
          <View style={[styles.inline, { flexWrap: 'wrap' }]}>
            <Text variant="small" color="textMuted">
              Price ₦
            </Text>
            <TextInput
              value={draft}
              onChangeText={(v) => setDraft(v.replace(/\D/g, ''))}
              keyboardType="number-pad"
              autoFocus
              onSubmitEditing={save}
              style={[styles.priceInput, { color: t.text, borderColor: t.primary }]}
            />
            <Text variant="small" color="textMuted">
              Was ₦
            </Text>
            <TextInput
              value={wasDraft}
              onChangeText={(v) => setWasDraft(v.replace(/\D/g, ''))}
              keyboardType="number-pad"
              placeholder="—"
              placeholderTextColor={t.textFaint}
              onSubmitEditing={save}
              style={[styles.priceInput, { color: t.text, borderColor: t.border }]}
            />
            <Tap onPress={save}>
              <Text variant="smallStrong" color="primary">
                Save
              </Text>
            </Tap>
          </View>
        ) : (
          <Tap onPress={() => setEditing(true)} style={styles.inline} accessibilityLabel={`Edit price of ${item.name}`}>
            <Text variant="price">{naira(item.price)}</Text>
            {item.oldPrice ? (
              <Text variant="small" color="textFaint" style={{ textDecorationLine: 'line-through' }}>
                {naira(item.oldPrice)}
              </Text>
            ) : null}
            <Text variant="small" color="textFaint">
              · edit price or add a discount
            </Text>
          </Tap>
        )}
        {!photo && (
          <Tap
            onPress={async () => {
              if (!media.live) {
                setPhoto(item.id, vendor.cover);
                toast('Photo added — compressed to 84 KB before upload', '📸');
                return;
              }
              if (productPhoto.progress !== null) return;
              const ref = await productPhoto.pick();
              if (ref) setPhoto(item.id, ref);
            }}
            style={styles.inline}>
            <Text variant="smallStrong" color="primary" style={{ fontSize: 12 }}>
              {uploadLabel(productPhoto.progress, '+ Add photo')}
            </Text>
          </Tap>
        )}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        {counted ? (
          <>
            <Stepper size="sm" value={item.stock!} min={0} onIncrement={() => setStock(item.id, item.stock! + 1)} onDecrement={() => setStock(item.id, item.stock! - 1)} />
            <Text variant="small" color={soldOut ? 'danger' : 'success'} style={{ fontSize: 11 }}>
              {soldOut ? 'Sold out' : 'in stock'}
            </Text>
          </>
        ) : (
          <>
            <Toggle
              value={!soldOut}
              onValueChange={() => {
                toggleSoldOut(item.id);
                toast(soldOut ? `${item.name} is back on sale` : `${item.name} marked sold out for today`, soldOut ? '✅' : '⛔');
              }}
              onColor={t.success}
            />
            <Text variant="small" color={soldOut ? 'danger' : 'success'} style={{ fontSize: 11 }}>
              {soldOut ? 'Sold out' : 'On sale'}
            </Text>
          </>
        )}
      </View>
    </Animated.View>
  );
}

function ServiceToggle({ label, detail, initial }: { label: string; detail: string; initial?: boolean }) {
  const [on, setOn] = useState(!!initial);
  return (
    <View style={styles.between}>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        <Text variant="small" color="textMuted">
          {detail}
        </Text>
      </View>
      <Toggle value={on} onValueChange={setOn} />
    </View>
  );
}

function Input({ value, onChange, placeholder, numeric }: { value: string; onChange: (v: string) => void; placeholder: string; numeric?: boolean }) {
  const t = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={(v) => onChange(numeric ? v.replace(/\D/g, '') : v)}
      placeholder={placeholder}
      keyboardType={numeric ? 'number-pad' : 'default'}
      placeholderTextColor={t.textFaint}
      style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceAlt }]}
    />
  );
}

function AddShelfForm({ onDone }: { onDone: () => void }) {
  const addSection = useBusiness((s) => s.addSection);
  const [name, setName] = useState('');
  const [shelf, setShelf] = useState<string>();
  const valid = name.trim().length > 2 && !!shelf;
  return (
    <Animated.View entering={FadeInDown.duration(220)}>
      <Panel title="New shelf">
        <Input value={name} onChange={setName} placeholder="Shelf name in your store, e.g. Packaged snacks" />
        <Text variant="small" color="textMuted">
          Where should it show in the Market?
        </Text>
        <ShelfPicker value={shelf} onPick={setShelf} />
        <Button
          title={shelf ? `Add under ${shelfLabel(shelf)}` : 'Pick a market shelf'}
          icon="file-tray-outline"
          variant="brand"
          disabled={!valid}
          onPress={() => {
            addSection(name.trim(), shelf!);
            toast(`${name.trim()} added — now add products to it`, '🗂️');
            onDone();
          }}
        />
      </Panel>
    </Animated.View>
  );
}

function AddProductForm({ sections, onDone }: { sections: MenuSection[]; onDone: () => void }) {
  const t = useTheme();
  const vendor = vendorById(BUSINESS_VENDOR_ID)!;
  const addItem = useBusiness((s) => s.addItem);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [was, setWas] = useState('');
  const [section, setSection] = useState(sections[0]?.title ?? '');
  const [emoji, setEmoji] = useState(EMOJIS[0]);
  const [photo, setPhoto] = useState<string>();
  const productPhoto = useProductPhoto();
  const [count, setCount] = useState(false);
  const [stock, setStock] = useState('');
  const [condition, setCondition] = useState<Condition>('new');
  const [brand, setBrand] = useState('');
  const shelf = sections.find((s) => s.title === section)?.shelf;
  const goods = !!shelf && shelfById(shelf).dept.kind === 'shelf';
  const valid = name.trim().length > 2 && Number(price) > 0 && !!section && (!(goods || count) || stock !== '');

  return (
    <Animated.View entering={FadeInDown.duration(220)}>
      <Panel title="New product">
        <Input value={name} onChange={setName} placeholder="Name, e.g. Spaghetti Jollof or Tecno Spark 20" />
        <View style={styles.inline}>
          <View style={{ flex: 1 }}>
            <Input value={price} onChange={setPrice} placeholder="Price in ₦" numeric />
          </View>
          <View style={{ flex: 1 }}>
            <Input value={was} onChange={setWas} placeholder="Was ₦ (optional discount)" numeric />
          </View>
        </View>
        <Text variant="small" color="textMuted">
          Which shelf in your store?
        </Text>
        <View style={styles.wrap}>
          {sections.map((s) => (
            <Chip key={s.title} label={s.title} selected={section === s.title} onPress={() => setSection(s.title)} />
          ))}
        </View>
        {shelf && (
          <Text variant="small" color="textFaint">
            Students will find it under {shelfLabel(shelf)}.
          </Text>
        )}
        {goods ? (
          <>
            <View style={styles.wrap}>
              {CONDITIONS.map((c) => (
                <Chip key={c} label={CONDITION_LABEL[c]} selected={condition === c} onPress={() => setCondition(c)} />
              ))}
            </View>
            <View style={styles.inline}>
              <View style={{ flex: 1 }}>
                <Input value={brand} onChange={setBrand} placeholder="Brand (optional)" />
              </View>
              <View style={{ flex: 1 }}>
                <Input value={stock} onChange={setStock} placeholder="How many in stock?" numeric />
              </View>
            </View>
          </>
        ) : (
          <View style={styles.between}>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">Count stock</Text>
              <Text variant="small" color="textMuted">
                For packaged items like drinks — it sells out by itself at 0.
              </Text>
            </View>
            <Toggle value={count} onValueChange={setCount} />
          </View>
        )}
        {!goods && count && <Input value={stock} onChange={setStock} placeholder="How many in stock?" numeric />}
        <View style={[styles.inline, { gap: 12 }]}>
          {photo ? (
            <Photo id={photo} requestWidth={112} requestHeight={112} width={56} height={56} radius={14} fallbackEmoji={emoji} fallbackGradient={vendor.gradient} />
          ) : (
            <ArtTile emoji={emoji} gradient={vendor.gradient} size={56} radius={14} />
          )}
          <View style={{ flex: 1, gap: 6 }}>
            <Button
              title={photo ? 'Photo added' : uploadLabel(productPhoto.progress, 'Add a photo')}
              icon={photo ? 'checkmark-circle' : 'camera'}
              size="sm"
              variant="secondary"
              disabled={productPhoto.progress !== null}
              onPress={async () => {
                if (!media.live) {
                  setPhoto(vendor.cover);
                  toast('Photo added — compressed to 84 KB before upload', '📸');
                  return;
                }
                const ref = await productPhoto.pick();
                if (ref) setPhoto(ref);
              }}
            />
            {!photo && (
              <View style={styles.wrap}>
                {EMOJIS.map((e) => (
                  <Tap key={e} onPress={() => setEmoji(e)} style={[styles.emoji, { borderColor: emoji === e ? t.primary : 'transparent' }]}>
                    <Text style={{ fontSize: 18 }}>{e}</Text>
                  </Tap>
                ))}
              </View>
            )}
          </View>
        </View>
        <Button
          title="Put it on sale"
          icon="add-circle"
          variant="brand"
          disabled={!valid}
          onPress={() => {
            const p = Number(price);
            const w = Number(was);
            addItem(
              {
                id: `new-${Date.now()}`,
                name: name.trim(),
                price: p,
                oldPrice: w > p ? w : undefined,
                emoji,
                photos: photo ? [photo] : undefined,
                condition: goods ? condition : undefined,
                brand: goods && brand.trim() ? brand.trim() : undefined,
                stock: goods || count ? Number(stock) : undefined,
              },
              section,
            );
            toast(`${name.trim()} is live in your store and the Market`, '🎉');
            onDone();
          }}
        />
      </Panel>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  shelfPill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, maxWidth: 260 },
  emoji: { width: 34, height: 34, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  priceInput: { width: 84, height: 34, borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: 8, fontFamily: fonts.bold, fontSize: 15, outlineWidth: 0 },
  input: { height: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, paddingHorizontal: 14, fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
});
