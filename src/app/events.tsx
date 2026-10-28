import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { DateBlock, EventCard, FriendsGoing, priceLabel } from '@/components/events/event-card';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { CircleButton, Header, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { Grid } from '@/components/web/grid';
import { Page, PageHeader } from '@/components/web/page';
import { campus } from '@/data/campus';
import { people } from '@/data/chat';
import { EVENT_CATEGORIES, type EventCategory } from '@/data/events';
import { useUpcomingEvents, type TimedEvent } from '@/hooks/use-events';
import { useLayout } from '@/hooks/use-layout';
import { useEvents } from '@/store/events';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function EventsScreen() {
  const { isDesktop } = useLayout();
  const all = useUpcomingEvents();
  const ticketCount = useEvents((s) => s.tickets.length);
  const [category, setCategory] = useState<EventCategory | 'All'>('All');

  const list = category === 'All' ? all : all.filter((e) => e.event.category === category);
  // Feature the biggest paid event coming up; fall back to the soonest.
  const featured = [...all].filter((e) => !e.timing.live).sort((a, b) => b.event.going * (b.event.tiers[0].price > 0 ? 2 : 1) - a.event.going * (a.event.tiers[0].price > 0 ? 2 : 1))[0] ?? all[0];
  const thisWeek = all.filter((e) => e.timing.minutes < 7 * 24 * 60).length;

  const chips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={styles.chips}>
      {EVENT_CATEGORIES.map((c) => (
        <Chip key={c.key} label={c.key} emoji={c.emoji} selected={category === c.key} onPress={() => setCategory(c.key)} />
      ))}
    </ScrollView>
  );

  const cards = list.map((e, i) => (
    <Animated.View key={e.event.id} entering={FadeInDown.delay(i * 50).springify().damping(18)}>
      <EventCard event={e.event} timing={e.timing} />
    </Animated.View>
  ));

  const empty = (
    <View style={styles.empty}>
      <Text style={{ fontSize: 44 }}>🗓️</Text>
      <Text variant="bodyStrong">Nothing in {category} this week</Text>
      <Text variant="small" color="textMuted" center>
        Clubs post new events every few days — check back, or follow a community to get notified.
      </Text>
    </View>
  );

  if (isDesktop) {
    return (
      <Page>
        <PageHeader
          eyebrow="Events"
          title={`What’s on at ${campus.short}`}
          subtitle={`${thisWeek} events this week — tickets live in your wallet and work offline at the gate.`}
          right={<Button title={ticketCount ? `My tickets · ${ticketCount}` : 'My tickets'} icon="ticket-outline" variant="secondary" onPress={() => router.push('/tickets')} />}
        />
        {featured && <Featured item={featured} wide />}
        <View style={{ gap: 16 }}>
          {chips}
          {list.length ? (
            <Grid minItemWidth={290} maxColumns={4} gap={18}>
              {cards}
            </Grid>
          ) : (
            empty
          )}
        </View>
      </Page>
    );
  }

  return (
    <Screen>
      <Header
        title="Events"
        subtitle={`${thisWeek} this week at ${campus.short}`}
        right={<CircleButton icon="ticket-outline" label="My tickets" dot={ticketCount > 0} onPress={() => router.push('/tickets')} />}
      />
      <ScrollView contentContainerStyle={{ paddingBottom: 40, gap: 16 }}>
        {featured && (
          <View style={{ paddingHorizontal: 16 }}>
            <Featured item={featured} />
          </View>
        )}
        {chips}
        <View style={{ paddingHorizontal: 16, gap: 14 }}>{list.length ? cards : empty}</View>
      </ScrollView>
    </Screen>
  );
}

function Featured({ item: { event, timing }, wide }: { item: TimedEvent; wide?: boolean }) {
  const host = people[event.hostId];
  return (
    <Tap scaleTo={0.99} onPress={() => router.push(`/event/${event.id}`)} style={[styles.featured, wide && styles.featuredWide]}>
      <Photo id={event.photo} requestWidth={wide ? 1200 : 720} requestHeight={wide ? 640 : 520} style={StyleSheet.absoluteFill} fallbackEmoji={event.emoji} fallbackGradient={event.gradient} />
      <LinearGradient
        colors={['rgba(13,12,29,0.05)', 'rgba(42,20,48,0.55)', 'rgba(13,12,29,0.95)']}
        start={wide ? { x: 1, y: 0 } : { x: 0, y: 0 }}
        end={wide ? { x: 0, y: 0.6 } : { x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Stripes color="rgba(255,255,255,0.04)" />
      <View style={styles.featuredTop}>
        <View style={styles.pill}>
          <Icon name="flame" size={13} tint="#FFB547" />
          <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 0.6, color: '#fff' }}>FEATURED</Text>
        </View>
      </View>
      <View style={[styles.featuredBody, wide && { maxWidth: 560 }]}>
        <View style={styles.inline}>
          <DateBlock timing={timing} size={wide ? 58 : 50} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: fonts.extrabold, fontSize: 13, color: 'rgba(255,255,255,0.85)' }}>
              {timing.date} · {timing.time}
            </Text>
            <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: 'rgba(255,255,255,0.75)' }} numberOfLines={1}>
              {host?.name} · {event.venue}
            </Text>
          </View>
        </View>
        <Text style={{ fontFamily: fonts.display, fontSize: wide ? 40 : 28, lineHeight: wide ? 44 : 31, color: '#fff' }}>{event.title}</Text>
        <View style={[styles.inline, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1 }}>
            <FriendsGoing event={event} size={26} onDark />
          </View>
          <Button title={priceLabel(event)} variant="accent" size="sm" iconRight="arrow-forward" onPress={() => router.push(`/event/${event.id}`)} />
        </View>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  chips: { gap: 8, paddingHorizontal: 16 },
  empty: { alignItems: 'center', gap: 8, padding: 32 },
  featured: { height: 380, borderRadius: radius.xxl, overflow: 'hidden', justifyContent: 'space-between' },
  featuredWide: { height: 400 },
  featuredTop: { padding: 16, flexDirection: 'row' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 26, borderRadius: radius.pill, backgroundColor: 'rgba(13,12,29,0.55)' },
  featuredBody: { padding: 20, gap: 12 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
