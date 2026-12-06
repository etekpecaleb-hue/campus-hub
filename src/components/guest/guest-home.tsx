import { router, type Href } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ByCaChi } from '@/components/brand/cachi';
import { EventCard } from '@/components/events/event-card';
import { FindYourWay } from '@/components/guest/find-your-way';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon, type IconName } from '@/components/ui/icon';
import { Screen, SectionHeader } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { VendorTile } from '@/components/vendor-tile';
import { Page } from '@/components/web/page';
import { campus } from '@/data/campus';
import { useVendors } from '@/hooks/use-catalogue';
import { useUpcomingEvents } from '@/hooks/use-events';
import { useLayout } from '@/hooks/use-layout';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const UNLOCKS: { icon: IconName; text: string }[] = [
  { icon: 'chatbubbles-outline', text: 'Your class, department and hostel chats, joined for you' },
  { icon: 'flame-outline', text: 'The campus feed, stories and Trends' },
  { icon: 'bicycle-outline', text: 'Delivery to your hostel or faculty, paid only when it arrives' },
  { icon: 'library-outline', text: 'Past questions and notes for your courses, even offline' },
];

const OTHER_WAYS: { label: string; href: Href }[] = [
  { label: 'Lecturer or staff', href: '/join/staff' },
  { label: 'Sell on campus', href: '/join/vendor' },
  { label: 'Deliver and earn', href: '/join/runner' },
];

/**
 * Home for guests (visitors, parents, people seeking admission): find your way, what's on, where to
 * eat, and what joining unlocks. Nothing here needs an account; chats, the feed and the library do.
 */
export function GuestHome() {
  const t = useTheme();
  const { isDesktop, bottomSpace } = useLayout();
  const events = useUpcomingEvents().slice(0, isDesktop ? 3 : 4);
  const vendors = useVendors();
  const EATS = vendors.filter((v) => v.category === 'food' || v.category === 'drinks').slice(0, 4);

  const hero = (
    <View style={{ gap: 10 }}>
      <View style={[styles.pill, { backgroundColor: t.surfaceAlt }]}>
        <Icon name="compass-outline" size={14} color="textMuted" />
        <Text variant="caption" color="textMuted">
          Exploring as a guest
        </Text>
      </View>
      <Text variant="display">Welcome to {campus.name}</Text>
      <Text color="textMuted" style={{ maxWidth: 640 }}>
        Find your way around, see what’s on and where to eat. Chats, the campus feed and past questions open when you join as a verified student.
      </Text>
      <View style={[styles.inline, { flexWrap: 'wrap', gap: 10 }]}>
        <Button title="Sign up" variant="brand" iconRight="arrow-forward" onPress={() => router.push('/onboarding')} />
        <Button title="Log in" variant="secondary" onPress={() => router.push('/login')} />
      </View>
    </View>
  );

  const whatsOn = events.length > 0 && (
    <View style={{ gap: 12 }}>
      <SectionHeader title="What’s on" action="All events" onAction={() => router.push('/events')} />
      {isDesktop ? (
        <View style={[styles.inline, { alignItems: 'stretch', gap: 14 }]}>
          {events.map((e) => (
            <View key={e.event.id} style={{ flex: 1 }}>
              <EventCard event={e.event} timing={e.timing} />
            </View>
          ))}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
          {events.map((e) => (
            <View key={e.event.id} style={{ width: 270 }}>
              <EventCard event={e.event} timing={e.timing} />
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );

  const eats = (
    <View style={{ gap: 12 }}>
      <SectionHeader title="Where to eat" action="Market" onAction={() => router.push('/market')} />
      {isDesktop ? (
        <View style={styles.grid}>
          {EATS.map((v) => (
            <View key={v.id} style={styles.gridCell}>
              <VendorTile vendor={v} />
            </View>
          ))}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
          {EATS.map((v) => (
            <View key={v.id} style={{ width: 220 }}>
              <VendorTile vendor={v} />
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );

  const join = (
    <Card style={{ gap: 12 }}>
      <View style={styles.inline}>
        <Icon name="shield-checkmark" size={20} color="trust" />
        <Text variant="h2" style={{ flex: 1 }}>
          Joining unlocks the rest
        </Text>
      </View>
      {UNLOCKS.map((u) => (
        <View key={u.text} style={[styles.inline, { alignItems: 'flex-start' }]}>
          <Icon name={u.icon} size={18} color="primary" />
          <Text variant="small" style={{ flex: 1 }}>
            {u.text}
          </Text>
        </View>
      ))}
      <View style={[styles.trust, { backgroundColor: t.trustSoft }]}>
        <Icon name="lock-closed" size={14} color="trust" />
        <Text variant="small" style={{ flex: 1 }}>
          Only verified RSU students get in — it keeps scammers and outsiders out.
        </Text>
      </View>
      <Button title="Sign up" variant="brand" full onPress={() => router.push('/onboarding')} />
      <View style={[styles.inline, { flexWrap: 'wrap', gap: 16 }]}>
        {OTHER_WAYS.map((w) => (
          <Tap key={w.label} onPress={() => router.push(w.href)} accessibilityRole="link">
            <Text variant="smallStrong" color="primary">
              {w.label} →
            </Text>
          </Tap>
        ))}
      </View>
    </Card>
  );

  if (isDesktop) {
    return (
      <Page>
        {hero}
        <View style={[styles.inline, { alignItems: 'flex-start', gap: 24 }]}>
          <View style={{ flex: 3, gap: 26 }}>
            <FindYourWay wide />
            {whatsOn}
          </View>
          <View style={{ flex: 2, gap: 26 }}>
            {join}
            {eats}
          </View>
        </View>
        <ByCaChi />
      </Page>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: bottomSpace, gap: 24 }} showsVerticalScrollIndicator={false}>
        {hero}
        <FindYourWay />
        {whatsOn}
        {eats}
        {join}
        <ByCaChi />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  trust: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  gridCell: { flexBasis: '46%', flexGrow: 1 },
});
