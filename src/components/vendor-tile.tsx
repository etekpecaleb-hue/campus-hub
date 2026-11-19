import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, Text as RNText, View } from 'react-native';

import { Badge } from '@/components/ui/badge';
import { Photo } from '@/components/ui/photo';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { VendorMeta } from '@/components/vendor-card';
import type { Vendor } from '@/data/vendors';
import { useLiveVendor } from '@/hooks/use-live-vendor';
import { gradients, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Large vendor card for desktop grids: artwork header, then details. */
export function VendorTile({ vendor, sponsored, matches }: { vendor: Vendor; sponsored?: boolean; matches?: string[] }) {
  const t = useTheme();
  const { status } = useLiveVendor(vendor);
  const g = gradients[vendor.gradient];
  return (
    <Tap
      hoverLift
      scaleTo={0.98}
      onPress={() => router.push(`/vendor/${vendor.id}`)}
      accessibilityRole="link"
      accessibilityLabel={vendor.name}
      style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, shadowColor: t.shadow }]}>
      <View style={[styles.art, !status.open && { opacity: 0.6 }]}>
        <Photo id={vendor.cover} requestWidth={320} requestHeight={160} style={StyleSheet.absoluteFill} fallbackEmoji={vendor.emoji} fallbackGradient={vendor.gradient} />
        <LinearGradient colors={['transparent', 'rgba(13,12,29,0.45)']} style={StyleSheet.absoluteFill} />
        <View style={styles.badges}>
          {sponsored && <Badge label="Sponsored" tone="inverse" icon="megaphone-outline" />}
          {!status.open && <Badge label={status.text} tone="warning" icon="time-outline" />}
          {status.closingSoon && <Badge label={status.text} tone="warning" icon="time-outline" />}
        </View>
      </View>
      <View style={[styles.logo, { borderColor: t.surface }]}>
        <LinearGradient colors={[g[0], g[1]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <RNText style={{ fontSize: 20 }}>{vendor.emoji}</RNText>
      </View>
      <View style={styles.body}>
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
        {matches && matches.length > 0 ? (
          <Text variant="small" color="primary" numberOfLines={1}>
            Has: {matches.join(', ')}
          </Text>
        ) : vendor.promo ? (
          <View style={[styles.promo, { backgroundColor: t.primarySoft }]}>
            <Icon name="pricetag" size={12} color="primary" />
            <Text variant="small" color="primary" numberOfLines={1} style={{ flex: 1, fontSize: 12 }}>
              {vendor.promo}
            </Text>
          </View>
        ) : null}
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOpacity: 1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  art: { height: 156, overflow: 'hidden' },
  logo: {
    position: 'absolute',
    left: 14,
    top: 134,
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 3,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badges: { position: 'absolute', top: 12, left: 12, gap: 6 },
  body: { padding: 16, paddingTop: 28, gap: 5 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  promo: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 5, borderRadius: radius.sm, marginTop: 4 },
});
