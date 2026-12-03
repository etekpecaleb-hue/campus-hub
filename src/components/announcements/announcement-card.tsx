import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { SENDERS, type Announcement } from '@/data/announcements';
import { useNow } from '@/hooks/use-now';
import { audienceLabel } from '@/lib/announcements';
import { timeAgo } from '@/lib/format';
import { useAnnouncements } from '@/store/announcements';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * One official notice. The sender carries the blue verified mark (Campus Hub vouches that it
 * really comes from the university or the union). Tapping opens the full text and marks it read.
 */
export function AnnouncementCard({ item, compact }: { item: Announcement; compact?: boolean }) {
  const t = useTheme();
  const now = useNow(60_000);
  const read = useAnnouncements((s) => !!s.read[item.id]);
  const markRead = useAnnouncements((s) => s.markRead);
  const [open, setOpen] = useState(false);
  const sender = SENDERS[item.from];
  const official = item.from === 'university' || item.from === 'ictc';

  return (
    <Tap
      scaleTo={0.99}
      onPress={() => {
        setOpen((v) => !v);
        markRead(item.id);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${sender.name}: ${item.title}`}
      style={[
        styles.card,
        { backgroundColor: t.surface, borderColor: item.urgent ? t.danger : t.border, borderLeftColor: item.urgent ? t.danger : official ? t.primary : t.violet },
      ]}>
      <View style={styles.top}>
        <View style={[styles.icon, { backgroundColor: official ? t.primarySoft : t.violetSoft }]}>
          <Icon name={sender.icon} size={18} tint={official ? t.primary : t.violet} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.inline}>
            <Text variant="smallStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
              {sender.name}
            </Text>
            <Icon name="checkmark-circle" size={14} tint={t.trust} />
          </View>
          <Text variant="small" color="textMuted">
            {item.id === 'preview' ? 'Now' : timeAgo(item.at, now)} · {audienceLabel(item.audience)}
          </Text>
        </View>
        {!read && <View style={[styles.dot, { backgroundColor: t.primary }]} />}
      </View>
      {item.urgent && <Badge label="Important" tone="danger" icon="alert-circle" style={{ alignSelf: 'flex-start' }} />}
      <Text variant="bodyStrong">{item.title}</Text>
      {!compact && (
        <Text color="textMuted" numberOfLines={open ? undefined : 2}>
          {item.body}
        </Text>
      )}
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 14, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, borderLeftWidth: 4 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
});
