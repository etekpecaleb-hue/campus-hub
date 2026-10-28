import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { people } from '@/data/chat';
import type { Listing } from '@/data/listings';
import { photos } from '@/data/photos';
import { me } from '@/data/user';
import { naira, timeAgo } from '@/lib/format';
import { useListings } from '@/store/listings';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** The seller as a person: someone from `people`, or the signed-in student. */
export function sellerOf(id: string) {
  if (id === 'me') return { id: 'me', name: `${me.firstName} ${me.lastName}`, initials: me.initials, avatar: photos.tobi as string | undefined, meta: `${me.department} · ${me.level}` };
  return people[id];
}

/** First photo, or the emoji artwork when the seller didn't add one. */
export function ListingMedia({ listing, height, width, radius: r = 0 }: { listing: Listing; height: number; width?: number | '100%'; radius?: number }) {
  const photo = listing.photos[0];
  if (photo) {
    return <Photo id={photo} requestWidth={typeof width === 'number' ? width * 2 : 600} requestHeight={height * 2} width={width ?? '100%'} height={height} radius={r} fallbackEmoji={listing.emoji} fallbackGradient={listing.gradient} />;
  }
  return <ArtTile emoji={listing.emoji} gradient={listing.gradient} size={height} width={width ?? '100%'} radius={r} emojiScale={0.38} />;
}

export function ListingCard({ listing: l, mediaHeight = 150 }: { listing: Listing; mediaHeight?: number }) {
  const t = useTheme();
  const saved = useListings((s) => !!s.saved[l.id]);
  const seller = sellerOf(l.sellerId);
  return (
    <Tap hoverLift scaleTo={0.98} onPress={() => router.push(`/listing/${l.id}`)} style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View>
        <ListingMedia listing={l} height={mediaHeight} />
        <View style={[styles.price, { backgroundColor: t.inverse }]}>
          <Text style={{ fontFamily: fonts.extrabold, fontSize: 14, color: t.onInverse }}>{naira(l.price)}</Text>
        </View>
        {saved && (
          <View style={[styles.saved, { backgroundColor: t.surface }]}>
            <Icon name="heart" size={14} color="danger" />
          </View>
        )}
        {l.sold && (
          <View style={styles.sold}>
            <Text style={{ fontFamily: fonts.display, fontSize: 22, letterSpacing: 2, color: '#fff' }}>SOLD</Text>
          </View>
        )}
      </View>
      <View style={styles.body}>
        <Text variant="smallStrong" numberOfLines={2} style={{ minHeight: 36 }}>
          {l.title}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1} style={{ fontSize: 12 }}>
          {l.condition}
          {l.negotiable ? ' · negotiable' : ''} · {timeAgo(l.postedAt)}
        </Text>
        {seller && (
          <View style={styles.seller}>
            <Avatar initials={seller.initials} photo={seller.avatar} size={20} />
            <Text variant="small" color="textMuted" numberOfLines={1} style={{ flex: 1, fontSize: 12 }}>
              {seller.name.split(' ')[0]} · {l.meetup}
            </Text>
            <Icon name="shield-checkmark" size={13} color="success" />
          </View>
        )}
      </View>
    </Tap>
  );
}

/** Dashed "list something" tile that sits at the start of listing rows. */
export function SellTile({ height = 150 }: { height?: number }) {
  const t = useTheme();
  return (
    <Tap hoverLift scaleTo={0.98} onPress={() => router.push('/sell')} style={[styles.sellTile, { borderColor: t.border, minHeight: height + 90 }]}>
      <View style={[styles.sellIcon, { backgroundColor: t.primarySoft }]}>
        <Icon name="add" size={26} color="primary" />
      </View>
      <Text variant="bodyStrong" center>
        Sell something
      </Text>
      <Text variant="small" color="textMuted" center>
        Textbooks, gadgets, hostel stuff or a service — listed in a minute
      </Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  price: { position: 'absolute', left: 10, bottom: 10, paddingHorizontal: 10, height: 28, borderRadius: radius.pill, justifyContent: 'center' },
  saved: { position: 'absolute', right: 10, top: 10, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sold: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(13,12,29,0.6)', alignItems: 'center', justifyContent: 'center' },
  body: { padding: 12, gap: 5 },
  seller: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  sellTile: { borderRadius: radius.xl, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 16 },
  sellIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
