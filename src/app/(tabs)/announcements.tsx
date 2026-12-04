import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { AnnouncementCard } from '@/components/announcements/announcement-card';
import { Chip } from '@/components/ui/chip';
import { ProfileButton } from '@/components/profile-button';
import { Screen } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { Page, PageHeader } from '@/components/web/page';
import { useLayout } from '@/hooks/use-layout';
import { useMyAnnouncements } from '@/hooks/use-announcements';

type Filter = 'all' | 'school' | 'sug';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'school', label: 'University' },
  { key: 'sug', label: 'Students’ Union' },
];

/** Announcements from the university and the students' unions, only the ones meant for you. */
export default function AnnouncementsScreen() {
  const { isDesktop, bottomSpace } = useLayout();
  const mine = useMyAnnouncements();
  const [filter, setFilter] = useState<Filter>('all');
  const visible = mine.filter((a) => filter === 'all' || (filter === 'sug' ? a.from.startsWith('sug') : !a.from.startsWith('sug')));

  const chips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={[styles.chips, isDesktop && { paddingHorizontal: 0 }]}>
      {FILTERS.map((f) => (
        <Chip key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
      ))}
    </ScrollView>
  );

  const list = (
    <View style={{ gap: 12 }}>
      {visible.map((a, i) => (
        <Animated.View key={a.id} entering={FadeInDown.delay(i * 30).duration(220)}>
          <AnnouncementCard item={a} />
        </Animated.View>
      ))}
      {visible.length === 0 && (
        <Text color="textMuted" center style={{ paddingVertical: 40 }}>
          Nothing here yet.
        </Text>
      )}
    </View>
  );

  if (isDesktop) {
    return (
      <Page>
        <PageHeader eyebrow="From your school" title="Announcements" subtitle="Notices from the university and the students’ unions, picked for your level and department." />
        <View style={{ maxWidth: 760, gap: 16 }}>
          {chips}
          {list}
        </View>
      </Page>
    );
  }

  return (
    <Screen>
      <View style={styles.head}>
        <ProfileButton />
        <View style={{ flex: 1 }}>
          <Text variant="h2">Announcements</Text>
          <Text variant="small" color="textMuted">
            From the university and the students’ unions
          </Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace, gap: 14 }}>
        {chips}
        <View style={{ paddingHorizontal: 16 }}>{list}</View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 },
  chips: { gap: 8, paddingHorizontal: 16 },
});
