import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ListingCard } from '@/components/listings/listing-card';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Segmented } from '@/components/ui/segmented';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Toggle } from '@/components/ui/toggle';
import { Page, PageHeader } from '@/components/web/page';
import { CONDITIONS, LISTING_CATEGORIES, MEETUP_SPOTS, type Condition, type Listing, type ListingCategory } from '@/data/listings';
import { photos } from '@/data/photos';
import { useLayout } from '@/hooks/use-layout';
import { naira } from '@/lib/format';
import { fromPicker, media, uploadError, useUpload, type LocalFile } from '@/lib/media';
import { useFeed } from '@/store/feed';
import { useListings } from '@/store/listings';
import { useSettings } from '@/store/settings';
import { radius, type GradientName } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const MAX_PHOTOS = 4;
/** Prototype camera roll (mock mode). Live, the phone's picker opens and photos are compressed before upload. */
const ROLL = [photos.books, photos.headphones, photos.charger, photos.braids, photos.studying, photos.grocery];
const CATEGORY_ART: Record<ListingCategory, { emoji: string; gradient: GradientName }> = {
  Gadgets: { emoji: '🎧', gradient: 'night' },
  Books: { emoji: '📚', gradient: 'dusk' },
  Hostel: { emoji: '🛏️', gradient: 'gold' },
  Fashion: { emoji: '👟', gradient: 'blush' },
  Services: { emoji: '💇🏾‍♀️', gradient: 'raspberry' },
  Other: { emoji: '📦', gradient: 'peach' },
};

export default function SellScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const add = useListings((s) => s.add);
  // The preview card shows "just now"; captured once so rendering stays pure.
  const [openedAt] = useState(Date.now);
  const addPost = useFeed((s) => s.addPost);

  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ListingCategory>('Gadgets');
  const [condition, setCondition] = useState<Condition>('Good');
  const [price, setPrice] = useState('');
  const [negotiable, setNegotiable] = useState(true);
  const [description, setDescription] = useState('');
  const [meetup, setMeetup] = useState(MEETUP_SPOTS[0]);
  const [share, setShare] = useState(true);
  // Live: photos picked on this device, uploaded when you list the item.
  const [files, setFiles] = useState<Record<string, LocalFile>>({});
  const saver = useSettings((s) => s.dataSaver);
  const { upload } = useUpload();
  const [sending, setSending] = useState<{ photo: number; of: number } | null>(null);

  const amount = Number(price || 0);
  const ready = title.trim().length >= 4 && amount > 0;

  const draft: Listing = {
    id: 'preview',
    sellerId: 'me',
    title: title.trim() || 'Your item title',
    price: amount,
    negotiable,
    condition,
    category,
    photos: picked,
    ...CATEGORY_ART[category],
    description,
    meetup,
    postedAt: openedAt,
    views: 0,
    saves: 0,
  };

  const togglePhoto = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_PHOTOS ? p : [...p, id]));

  /** Live: photos from the phone's gallery, up to the free slots. */
  const pickPhotos = async () => {
    const room = MAX_PHOTOS - picked.length;
    if (room <= 0) return;
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: room, quality: 1 });
    if (res.canceled) return;
    const added = res.assets.slice(0, room).map(fromPicker);
    setFiles((f) => ({ ...f, ...Object.fromEntries(added.map((a) => [a.uri, a])) }));
    setPicked((p) => [...p, ...added.map((a) => a.uri).filter((uri) => !p.includes(uri))].slice(0, MAX_PHOTOS));
  };

  /** Live: sends the picked photos to the campus's private listing photos, in order; returns their refs. */
  const uploadPhotos = async () => {
    const refs: string[] = [];
    try {
      for (const [i, uri] of picked.entries()) {
        setSending({ photo: i + 1, of: picked.length });
        refs.push(files[uri] ? (await upload('listing', files[uri], { saver })).ref : uri);
      }
    } finally {
      setSending(null);
    }
    return refs;
  };

  const submit = async () => {
    if (!ready || sending) return;
    let photos = picked;
    if (media.live && picked.length) {
      try {
        photos = await uploadPhotos();
      } catch (e) {
        toast(uploadError(e), '⚠️');
        return;
      }
    }
    const id = add({
      sellerId: 'me',
      title: title.trim(),
      price: amount,
      negotiable,
      condition,
      category,
      photos,
      ...CATEGORY_ART[category],
      description: description.trim(),
      meetup,
    });
    if (share) {
      addPost({
        text: `${title.trim()} — ${naira(amount)}${negotiable ? ' (open to offers)' : ''}. ${description.trim() || `Meet at ${meetup}.`}`,
        media: photos.length ? { kind: photos.length > 1 ? 'gallery' : 'photo', photos } : undefined,
        listing: { id, title: title.trim(), price: amount, condition },
      });
    }
    toast(share ? 'Listed — it’s on the market and your feed' : 'Listed on the student market', '🏷️');
    router.replace(`/listing/${id}`);
  };

  const form = (
    <View style={{ gap: 20 }}>
      <Section title="Photos" hint={`Up to ${MAX_PHOTOS} · listings with photos sell about 3× faster`}>
        <View style={styles.slots}>
          {Array.from({ length: MAX_PHOTOS }, (_, i) => {
            const id = picked[i];
            return id ? (
              <Tap key={id} onPress={() => togglePhoto(id)} style={styles.slot} accessibilityLabel="Remove photo">
                <Photo id={id} requestWidth={180} requestHeight={180} width="100%" height="100%" radius={14} />
                <View style={[styles.remove, { backgroundColor: t.inverse }]}>
                  <Icon name="close" size={12} tint={t.onInverse} />
                </View>
                {i === 0 && (
                  <View style={[styles.cover, { backgroundColor: t.inverse }]}>
                    <Text variant="caption" style={{ color: t.onInverse, fontSize: 9 }}>
                      Cover
                    </Text>
                  </View>
                )}
              </Tap>
            ) : (
              <View key={`empty-${i}`} style={[styles.slot, styles.empty, { borderColor: t.border, backgroundColor: t.surface }]}>
                <Icon name={i === picked.length ? 'camera' : 'image-outline'} size={20} color={i === picked.length ? 'primary' : 'textFaint'} />
              </View>
            );
          })}
        </View>
        {media.live ? (
          <View style={{ flexDirection: 'row' }}>
            <Button
              title={picked.length ? 'Add more photos' : 'Add photos'}
              icon="image-outline"
              variant="secondary"
              size="sm"
              disabled={picked.length >= MAX_PHOTOS || !!sending}
              onPress={pickPhotos}
            />
          </View>
        ) : (
          <>
            <Text variant="small" color="textFaint">
              Prototype camera roll — tap to add:
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {ROLL.map((id) => {
                const on = picked.includes(id);
                return (
                  <Tap
                    key={id}
                    onPress={() => togglePhoto(id)}
                    accessibilityLabel={on ? 'Remove this photo' : 'Add this photo'}
                    style={[styles.roll, { borderColor: on ? t.primary : 'transparent' }]}>
                    <Photo id={id} requestWidth={120} requestHeight={120} width={56} height={56} radius={10} />
                    {on && (
                      <Animated.View entering={FadeIn} style={[styles.rollCheck, { backgroundColor: t.primary }]}>
                        <Icon name="checkmark" size={12} tint="#fff" />
                      </Animated.View>
                    )}
                  </Tap>
                );
              })}
            </ScrollView>
          </>
        )}
      </Section>

      <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Casio fx-991ES calculator" maxLength={70} hint={`${title.length}/70 · say what it is, brand and size`} />

      <Section title="Category">
        <View style={styles.wrap}>
          {LISTING_CATEGORIES.map((c) => (
            <Chip key={c.key} label={c.key} emoji={c.emoji} selected={category === c.key} onPress={() => setCategory(c.key)} />
          ))}
        </View>
      </Section>

      <Section title="Condition">
        <Segmented<Condition> value={condition} onChange={setCondition} options={CONDITIONS.map((c) => ({ key: c, label: c }))} />
      </Section>

      <View style={{ gap: 10 }}>
        <Field
          label="Price"
          value={price}
          onChangeText={(v) => setPrice(v.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7))}
          placeholder="0"
          keyboardType="number-pad"
          prefix={<Text variant="bodyStrong">₦</Text>}
          hint={amount > 0 ? `Buyers see ${naira(amount)}. You get the full amount — buyers pay the small service fee.` : 'Free to list. No commission taken from you.'}
        />
        <View style={styles.between}>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">Open to offers</Text>
            <Text variant="small" color="textMuted">
              Shows “negotiable” so buyers can make an offer in chat
            </Text>
          </View>
          <Toggle value={negotiable} onValueChange={setNegotiable} />
        </View>
      </View>

      <Field label="Description" value={description} onChangeText={setDescription} placeholder="Age, any faults, what’s included, when you’re free to meet" multiline maxLength={400} />

      <Section title="Meet-up spot" hint="Busy, public spots on campus — never someone’s room">
        <View style={styles.wrap}>
          {MEETUP_SPOTS.map((m) => (
            <Chip key={m} label={m} icon="location-outline" selected={meetup === m} onPress={() => setMeetup(m)} />
          ))}
        </View>
      </Section>

      <View style={styles.between}>
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">Also post it to the campus feed</Text>
          <Text variant="small" color="textMuted">
            Your followers and course-mates see it first
          </Text>
        </View>
        <Toggle value={share} onValueChange={setShare} />
      </View>

      <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
        <Icon name="shield-checkmark" size={18} color="trust" />
        <Text variant="small" style={{ flex: 1 }}>
          Buyers pay through Campus Hub. The money is released to you when they give you their 4-digit code at the meet-up — don’t hand anything over without it.
        </Text>
      </View>
    </View>
  );

  const button = (
    <Button
      title={sending ? `Uploading photo ${sending.photo} of ${sending.of}…` : ready ? `List it for ${naira(amount)}` : 'Add a title and price'}
      variant="brand"
      size="lg"
      full
      icon="pricetag"
      disabled={!ready || !!sending}
      onPress={submit}
    />
  );

  if (isDesktop) {
    return (
      <Page>
        <PageHeader eyebrow="Student market" title="Sell something" subtitle="Free to list. Only verified students can buy, and payment is held until you meet." />
        <View style={styles.desk}>
          <View style={{ flex: 1, maxWidth: 640 }}>{form}</View>
          <View style={{ width: 300, gap: 14 }}>
            <Text variant="caption" color="textFaint">
              Preview
            </Text>
            <ListingCard listing={draft} mediaHeight={200} />
            {button}
          </View>
        </View>
      </Page>
    );
  }

  return (
    <Screen>
      <Header title="Sell something" subtitle="Free to list · verified students only" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        {form}
      </ScrollView>
      <View style={[styles.bar, { backgroundColor: t.background, borderTopColor: t.border, paddingBottom: Math.max(insets.bottom, 12) }]}>{button}</View>
    </Screen>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <View>
        <Text variant="smallStrong">{title}</Text>
        {hint && (
          <Text variant="small" color="textMuted">
            {hint}
          </Text>
        )}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  slots: { flexDirection: 'row', gap: 8 },
  slot: { flex: 1, aspectRatio: 1, borderRadius: 14 },
  empty: { borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  remove: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  cover: { position: 'absolute', left: 6, bottom: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.sm },
  roll: { borderWidth: 2, borderRadius: 12, padding: 1 },
  rollCheck: { position: 'absolute', right: 2, top: 2, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  desk: { flexDirection: 'row', gap: 32, alignItems: 'flex-start' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
