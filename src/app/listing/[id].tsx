import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ListingCard, ListingMedia, sellerOf } from '@/components/listings/listing-card';
import { shareLink } from '@/components/share-sheet';
import { PaymentOverlay, PaymentPicker, type PayStage } from '@/components/pay/payment';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Glass } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { CircleButton, Divider, Header, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Grid } from '@/components/web/grid';
import type { Listing } from '@/data/listings';
import { useLayout } from '@/hooks/use-layout';
import { compact, naira, timeAgo } from '@/lib/format';
import { notOnlineYet, payments } from '@/lib/payments';
import { buyerFee } from '@/lib/pricing';
import { listingLink } from '@/lib/share';
import { useChats } from '@/store/chats';
import { useListing, useListings } from '@/store/listings';
import type { PaymentMethod } from '@/store/orders';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const SAFETY: { icon: IconName; text: string }[] = [
  { icon: 'shield-checkmark', text: 'Pay through Campus Hub — your money is held, not sent' },
  { icon: 'eye', text: 'Check the item before you give your 4-digit code' },
  { icon: 'people', text: 'Meet somewhere busy on campus, in daylight if you can' },
];

export default function ListingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const listing = useListing(id);
  if (!listing) {
    return (
      <Screen>
        <Header title="Listing not found" />
        <View style={{ padding: 24, gap: 12 }}>
          <Text color="textMuted">It may have been sold or taken down.</Text>
          <Button title="Back to the market" icon="storefront-outline" onPress={() => router.replace({ pathname: '/market', params: { tab: 'students' } })} />
        </View>
      </Screen>
    );
  }
  return <ListingDetail listing={listing} />;
}

function ListingDetail({ listing: l }: { listing: Listing }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const saved = useListings((s) => !!s.saved[l.id]);
  const reservation = useListings((s) => s.reserved[l.id]);
  const all = useListings((s) => s.items);
  const toggleSaved = useListings((s) => s.toggleSaved);
  const reserve = useListings((s) => s.reserve);
  const markSold = useListings((s) => s.markSold);
  const openDm = useChats((s) => s.openDm);
  const send = useChats((s) => s.send);

  const [photo, setPhoto] = useState(0);
  const [buying, setBuying] = useState(false);
  const [payment, setPayment] = useState<PaymentMethod>('transfer');
  const [stage, setStage] = useState<PayStage>('idle');

  const seller = sellerOf(l.sellerId);
  const mine = l.sellerId === 'me';
  const q = buyerFee(l.price);
  const more = all.filter((x) => x.id !== l.id && !x.sold && x.category === l.category).slice(0, 4);
  const others = more.length ? more : all.filter((x) => x.id !== l.id && !x.sold).slice(0, 4);

  const message = (text: string) => {
    const chatId = openDm(l.sellerId);
    send(chatId, { kind: 'text', text });
    router.push(`/chat/${chatId}`);
  };

  const pay = async () => {
    setStage('processing');
    const result = await payments.pay({ amount: q.total, method: payment, simulateMs: 1600, target: notOnlineYet('for market listings') });
    if (!result.ok) {
      setStage('idle');
      toast(result.message, '⚠️');
      return;
    }
    reserve(l.id, q.total, payment);
    setStage('success');
    setTimeout(() => {
      setStage('idle');
      setBuying(false);
    }, 1300);
  };

  const gallery = (
    <View style={{ gap: 8 }}>
      <View style={[styles.media, !isDesktop && { borderRadius: 0 }]}>
        {l.photos.length ? (
          <Photo id={l.photos[photo]} requestWidth={isDesktop ? 1000 : 760} requestHeight={isDesktop ? 840 : 720} width="100%" height={isDesktop ? 420 : 360} fallbackEmoji={l.emoji} fallbackGradient={l.gradient} />
        ) : (
          <ListingMedia listing={l} height={isDesktop ? 420 : 360} />
        )}
        {!isDesktop && (
          <View style={[styles.mediaTop, { paddingTop: insets.top + 8 }]}>
            <CircleButton icon="chevron-back" label="Back" variant="glass" onPress={() => (router.canGoBack() ? router.back() : router.replace({ pathname: '/market', params: { tab: 'students' } }))} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <CircleButton icon="share-outline" label="Share" variant="glass" onPress={() => shareListing(l)} />
              <CircleButton icon={saved ? 'heart' : 'heart-outline'} label="Save" variant="glass" onPress={() => toggleSaved(l.id)} />
            </View>
          </View>
        )}
        {l.sold && (
          <View style={styles.sold}>
            <Text style={{ fontFamily: fonts.display, fontSize: 34, letterSpacing: 3, color: '#fff' }}>SOLD</Text>
          </View>
        )}
      </View>
      {l.photos.length > 1 && (
        <View style={[styles.thumbs, !isDesktop && { paddingHorizontal: 16 }]}>
          {l.photos.map((p, i) => (
            <Tap key={p} onPress={() => setPhoto(i)} style={[styles.thumb, { borderColor: i === photo ? t.primary : 'transparent' }]}>
              <Photo id={p} requestWidth={120} requestHeight={120} width={56} height={56} radius={10} />
            </Tap>
          ))}
        </View>
      )}
    </View>
  );

  const summary = (
    <View style={{ gap: 10 }}>
      <View style={styles.inline}>
        <Badge label={l.condition} tone="primary" />
        <Badge label={l.category} tone="neutral" />
        {l.negotiable && <Badge label="Open to offers" tone="success" icon="chatbubbles" />}
      </View>
      <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 34 : 28, lineHeight: isDesktop ? 38 : 32, color: t.text }}>{l.title}</Text>
      <Text style={{ fontFamily: fonts.display, fontSize: 30, color: t.primary }}>{naira(l.price)}</Text>
      <Text variant="small" color="textMuted">
        Listed {listedAgo(l.postedAt)} · {compact(l.views)} views · {l.saves + (saved ? 1 : 0)} saves
      </Text>
    </View>
  );

  const sellerCard = seller && (
    <Card style={{ gap: 12 }}>
      <View style={styles.inline}>
        <Avatar initials={seller.initials} photo={seller.avatar} size={48} />
        <View style={{ flex: 1 }}>
          <View style={styles.inline}>
            <Text variant="bodyStrong">{mine ? 'You' : seller.name}</Text>
            <Icon name="shield-checkmark" size={15} color="trust" />
          </View>
          <Text variant="small" color="textMuted">
            {seller.meta}
          </Text>
        </View>
      </View>
      {!mine && (
        <View style={styles.stats}>
          <Stat icon="star" value="4.9" label="12 sales" />
          <Stat icon="flash" value="~10 min" label="Replies" />
          <Stat icon="school" value="Verified" label="Student" />
        </View>
      )}
    </Card>
  );

  const details = (
    <View style={{ gap: 14 }}>
      {l.description ? (
        <View style={{ gap: 6 }}>
          <Text variant="h3">About this item</Text>
          <Text color="textMuted">{l.description}</Text>
        </View>
      ) : null}
      <Card padded={false}>
        <View style={styles.fact}>
          <Icon name="location" size={18} color="primary" />
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">Meet at {l.meetup}</Text>
            <Text variant="small" color="textMuted">
              Agree a time in chat
            </Text>
          </View>
        </View>
        <Divider style={{ marginLeft: 44 }} />
        {SAFETY.map((s) => (
          <View key={s.text} style={styles.fact}>
            <Icon name={s.icon} size={18} color="trust" />
            <Text variant="small" style={{ flex: 1 }}>
              {s.text}
            </Text>
          </View>
        ))}
      </Card>
    </View>
  );

  const actions = mine ? (
    <View style={{ gap: 10 }}>
      <Button
        title={l.sold ? 'Marked as sold' : 'Mark as sold'}
        icon="checkmark-done"
        variant="inverse"
        size="lg"
        full
        disabled={l.sold}
        onPress={() => {
          markSold(l.id);
          toast('Marked as sold — it’s off the market', '🎉');
        }}
      />
      <Button title="Share listing" icon="share-social-outline" variant="secondary" full onPress={() => shareListing(l)} />
    </View>
  ) : reservation ? (
    <Animated.View entering={FadeInDown.duration(220)} style={[styles.reserved, { backgroundColor: t.inverse }]}>
      <Text variant="caption" style={{ color: t.onInverse, opacity: 0.7 }}>
        Reserved for you · {naira(reservation.total)} held
      </Text>
      <Text style={{ fontFamily: fonts.display, fontSize: 44, letterSpacing: 10, color: t.onInverse }}>{reservation.code}</Text>
      <Text variant="small" style={{ color: t.onInverse, opacity: 0.8, textAlign: 'center' }}>
        Give {seller?.name.split(' ')[0] ?? 'the seller'} this code only after you’ve checked the item. That releases the money.
      </Text>
      <Button title={`Message ${seller?.name.split(' ')[0] ?? 'seller'}`} icon="chatbubble-ellipses" variant="accent" full onPress={() => message(`Hi! I’ve paid for “${l.title}” on Campus Hub. When can we meet at ${l.meetup}?`)} />
    </Animated.View>
  ) : l.sold ? (
    <Text color="textMuted">This item has been sold.</Text>
  ) : (
    <View style={{ gap: 10 }}>
      <Button title={`Buy safely · ${naira(q.total)}`} icon="shield-checkmark" variant="brand" size="lg" full onPress={() => setBuying(true)} />
      <Button
        title={l.negotiable ? 'Make an offer in chat' : 'Ask if it’s available'}
        icon="chatbubble-ellipses-outline"
        variant="secondary"
        full
        onPress={() => message(l.negotiable ? `Hi! I’m interested in “${l.title}”. Would you take an offer?` : `Hi! Is “${l.title}” still available?`)}
      />
    </View>
  );

  const checkout = buying && (
    <Animated.View entering={FadeIn.duration(150)} style={[styles.scrim, { backgroundColor: t.overlay }, isDesktop && { justifyContent: 'center', alignItems: 'center' }]}>
      <Tap style={StyleSheet.absoluteFill} onPress={() => setBuying(false)} scaleTo={1} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 4 }, isDesktop && styles.sheetDesk]}>
        <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
        <View style={styles.between}>
          <Text variant="h2">Buy safely</Text>
          <CircleButton icon="close" label="Close" onPress={() => setBuying(false)} />
        </View>
        <View style={[styles.inline, { gap: 12 }]}>
          <ListingMedia listing={l} height={56} width={56} radius={12} />
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {l.title}
            </Text>
            <Text variant="small" color="textMuted">
              from {seller?.name ?? 'a student'} · meet at {l.meetup}
            </Text>
          </View>
        </View>
        <Card style={{ gap: 8 }}>
          <View style={styles.between}>
            <Text color="textMuted">Item</Text>
            <Text variant="bodyStrong">{naira(l.price)}</Text>
          </View>
          <View style={styles.between}>
            <Text color="textMuted">Service fee</Text>
            <Text variant="bodyStrong">{naira(q.fee)}</Text>
          </View>
          <Divider />
          <View style={styles.between}>
            <Text variant="h3">Total</Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 22, color: t.text }}>{naira(q.total)}</Text>
          </View>
        </Card>
        <PaymentPicker value={payment} onChange={setPayment} />
        <Text variant="small" color="textMuted">
          We hold the money and give you a 4-digit code. The seller only gets paid when you hand it over at the meet-up. If it doesn’t happen within 3 days, you’re refunded automatically.
        </Text>
        <Button title={`Pay ${naira(q.total)}`} icon="lock-closed" variant="brand" size="lg" full onPress={pay} />
      </View>
      <PaymentOverlay stage={stage} amount={q.total} method={payment} done="Held safely — here’s your handover code 🔐" />
    </Animated.View>
  );

  const moreSection = others.length > 0 && (
    <View style={{ gap: 12 }}>
      <Text variant="h3">More from the student market</Text>
      <Grid minItemWidth={isDesktop ? 200 : 150} maxColumns={4} gap={12}>
        {others.map((x) => (
          <ListingCard key={x.id} listing={x} mediaHeight={isDesktop ? 150 : 120} />
        ))}
      </Grid>
    </View>
  );

  if (isDesktop) {
    return (
      <View style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 32, paddingTop: 24, paddingBottom: 56 }}>
          <View style={styles.desk}>
            <View style={styles.deskTop}>
              <Tap onPress={() => (router.canGoBack() ? router.back() : router.replace({ pathname: '/market', params: { tab: 'students' } }))} style={styles.inline}>
                <Icon name="arrow-back" size={16} color="textMuted" />
                <Text variant="smallStrong" color="textMuted">
                  Back
                </Text>
              </Tap>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button title="Share" icon="share-outline" size="sm" variant="secondary" onPress={() => shareListing(l)} />
                <Button title={saved ? 'Saved' : 'Save'} icon={saved ? 'heart' : 'heart-outline'} size="sm" variant="secondary" onPress={() => toggleSaved(l.id)} />
              </View>
            </View>
            <View style={styles.deskCols}>
              <View style={{ flex: 1, gap: 20 }}>
                {gallery}
                {details}
              </View>
              <View style={{ width: 380, gap: 18 }}>
                {summary}
                {actions}
                {sellerCard}
              </View>
            </View>
            {moreSection}
          </View>
        </ScrollView>
        {checkout}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
        {gallery}
        <View style={{ padding: 16, gap: 18 }}>
          {summary}
          {actions}
          {sellerCard}
          {details}
          {moreSection}
        </View>
      </ScrollView>
      {checkout}
    </View>
  );
}

/** "12m ago", "just now", "yesterday", "on Mon" */
const shareListing = (l: Listing) => shareLink({ title: l.title, text: `${l.title} · ${naira(l.price)} on Campus Hub`, url: listingLink(l.id) });

function listedAgo(ts: number) {
  const ago = timeAgo(ts);
  if (/^\d+[mh]$/.test(ago)) return `${ago} ago`;
  if (ago === 'just now') return ago;
  if (ago === 'Yesterday') return 'yesterday';
  return `on ${ago}`;
}

function Stat({ icon, value, label }: { icon: IconName; value: string; label: string }) {
  const t = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: t.surfaceAlt }]}>
      <View style={styles.inline}>
        <Icon name={icon} size={13} color="primary" />
        <Text variant="smallStrong">{value}</Text>
      </View>
      <Text variant="small" color="textMuted" style={{ fontSize: 11 }}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  media: { borderRadius: radius.xxl, overflow: 'hidden' },
  mediaTop: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  sold: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(13,12,29,0.55)', alignItems: 'center', justifyContent: 'center' },
  thumbs: { flexDirection: 'row', gap: 8 },
  thumb: { borderWidth: 2, borderRadius: 12, padding: 1 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, padding: 10, borderRadius: radius.md, gap: 2 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  reserved: { borderRadius: radius.xxl, padding: 20, gap: 10, alignItems: 'center' },
  scrim: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', zIndex: 40 },
  sheet: { borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: 20, gap: 14, overflow: 'hidden' },
  sheetDesk: { width: 480, borderRadius: radius.xxl },
  desk: { width: '100%', maxWidth: 1120, alignSelf: 'center', gap: 28 },
  deskTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  deskCols: { flexDirection: 'row', gap: 28, alignItems: 'flex-start' },
});
