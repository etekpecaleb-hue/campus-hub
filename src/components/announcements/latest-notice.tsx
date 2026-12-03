import { router } from 'expo-router';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AnnouncementCard } from '@/components/announcements/announcement-card';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useMyAnnouncements, useUnreadAnnouncements } from '@/hooks/use-announcements';

/** The newest notice from the school on Home, with a link to all of them. */
export function LatestNotice({ style }: { style?: StyleProp<ViewStyle> }) {
  const mine = useMyAnnouncements();
  const unread = useUnreadAnnouncements();
  const top = mine[0];
  if (!top) return null;
  return (
    <View style={[{ gap: 8 }, style]}>
      <View style={styles.head}>
        <Text variant="h3" style={{ flex: 1 }}>
          From your school
        </Text>
        <Tap onPress={() => router.push('/announcements')} accessibilityRole="link">
          <Text variant="smallStrong" color="primary">
            {unread > 0 ? `${unread} new · See all` : 'See all'}
          </Text>
        </Tap>
      </View>
      <AnnouncementCard item={top} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
