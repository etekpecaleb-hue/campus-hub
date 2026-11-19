import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Photo } from '@/components/ui/photo';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { prepLabel, type Vendor } from '@/data/vendors';
import { useLiveVendor } from '@/hooks/use-live-vendor';
import { compact, naira } from '@/lib/format';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export function VendorMeta({ vendor, light }: { vendor: Vendor; light?: boolean }) {
  const t = useTheme();
  const fg = light ? 'rgba(255,255,255,0.9)' : t.textMuted;
  const delivery = vendor.fulfillment.includes('delivery')
    ? vendor.deliveryFee === 0
      ? 'Free delivery'
      : `${naira(vendor.deliveryFee)} delivery`
    : 'Pickup only';
  return (
    <View style={styles.meta}>
      <Icon name="star" size={13} tint={t.warning} />
      <Text variant="smallStrong" style={{ color: light ? '#fff' : t.text }}>
        {vendor.rating.toFixed(1)}
      </Text>
      <Text variant="small" style={{ color: fg }}>
        ({compact(vendor.reviews)}) · {prepLabel(vendor)} · {delivery}
      </Text>
    </View>
  );
}

/** Row-style vendor card used in lists. */
export function VendorCard({ vendor, sponsored, matches }: { vendor: Vendor; sponsored?: boolean; matches?: string[] }) {
  const t = useTheme();
  const { status } = useLiveVendor(vendor);
  return (
    <Tap
      scaleTo={0.98}
      onPress={() => router.push(`/vendor/${vendor.id}`)}
      accessibilityRole="button"
      accessibilityLabel={vendor.name}
      style={[
        styles.card,
        { backgroundColor: t.surface, borderColor: t.border, opacity: status.open ? 1 : 0.72 },
      ]}>
      <Photo id={vendor.cover} requestWidth={80} requestHeight={80} width={76} height={76} radius={18} fallbackEmoji={vendor.emoji} fallbackGradient={vendor.gradient} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.titleRow}>
          <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
            {vendor.name}
          </Text>
          {vendor.verified && <Icon name="checkmark-circle" size={15} tint={t.trust} />}
        </View>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {vendor.tagline}
        </Text>
        <VendorMeta vendor={vendor} />
        {(sponsored || !status.open || status.closingSoon || !!matches?.length) && (
          <View style={styles.badges}>
            {sponsored && <Badge label="Sponsored" tone="neutral" icon="megaphone-outline" />}
            {!status.open && <Badge label={`${status.text} · Pre-order`} tone="warning" icon="time-outline" />}
            {status.closingSoon && <Badge label={status.text} tone="warning" icon="time-outline" />}
            {!!matches?.length && (
              <Text variant="small" color="primary" numberOfLines={1}>
                Has: {matches.join(', ')}
              </Text>
            )}
          </View>
        )}
      </View>
      <Icon name="chevron-forward" size={18} color="textFaint" />
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  badges: { flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 2, flexWrap: 'wrap' },
});
