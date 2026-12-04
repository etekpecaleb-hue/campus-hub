import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { CampusMap } from '@/components/campus-map';
import { ProfileButton } from '@/components/profile-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Screen } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { Page, PageHeader } from '@/components/web/page';
import { campus, confirmNote, placeById, places, type Place } from '@/data/campus';
import { useLayout } from '@/hooks/use-layout';
import { walkLabel, walkRoute } from '@/lib/walk';
import { useProfile } from '@/store/profile';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Filter = 'all' | 'academic' | 'hostel' | 'services' | 'landmark';

const FILTERS: { key: Filter; label: string; emoji: string }[] = [
  { key: 'all', label: 'Everything', emoji: '🗺️' },
  { key: 'academic', label: 'Faculties', emoji: '🎓' },
  { key: 'hostel', label: 'Hostels', emoji: '🛏️' },
  { key: 'services', label: 'Food & services', emoji: '🍲' },
  { key: 'landmark', label: 'Landmarks', emoji: '📍' },
];

const SERVICES = new Set(['food', 'bank', 'health', 'office', 'sports', 'worship']);
const matches = (p: Place, f: Filter) =>
  f === 'all' ? p.kind !== 'gate' : f === 'services' ? SERVICES.has(p.kind) : f === 'landmark' ? p.kind === 'landmark' || p.kind === 'gate' : p.kind === f;

/**
 * The campus map as its own tab: filter places, tap one for the walk from your hostel, then open
 * its page in the campus guide. The map itself is the shared CampusMap (drag, pinch, zoom).
 */
export function MapTab() {
  const t = useTheme();
  const { isDesktop, bottomSpace } = useLayout();
  const hostel = placeById(useProfile((s) => s.hostelPlaceId));
  const [filter, setFilter] = useState<Filter>('all');
  const [id, setId] = useState<string>();
  const to = id ? placeById(id) : undefined;
  const walk = to && to.id !== hostel.id ? walkRoute(hostel.id, to.id) : undefined;
  const list = places.filter((p) => matches(p, filter));

  const chips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={[styles.chips, !isDesktop && { paddingHorizontal: 16 }]}>
      {FILTERS.map((f) => (
        <Chip key={f.key} emoji={f.emoji} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
      ))}
    </ScrollView>
  );

  const map = (
    <CampusMap
      route={walk}
      from={walk ? hostel : undefined}
      to={to}
      aspectRatio={isDesktop ? 1.45 : 0.95}
      label={to ? `Walking route from ${hostel.name} to ${to.name}` : `Map of ${campus.name}`}
      onPlacePress={(p) => setId(p.id === id ? undefined : p.id)}
    />
  );

  const detail = to ? (
    <Animated.View key={to.id} entering={FadeInDown.duration(220)}>
      <Card style={{ gap: 8 }}>
        <View style={styles.row}>
          <Text style={{ fontSize: 28 }}>{to.emoji}</Text>
          <View style={{ flex: 1 }}>
            <Text variant="h3">{to.name}</Text>
            <Text variant="small" color="textMuted">
              {walk ? `${walkLabel(walk)} from ${hostel.name}` : to.id === hostel.id ? 'Your hostel' : campus.name}
            </Text>
          </View>
        </View>
        {!!to.about && <Text variant="small">{to.about}</Text>}
        {confirmNote(to) && <Badge label={confirmNote(to)!} tone="warning" icon="help-circle-outline" />}
        <View style={[styles.row, { flexWrap: 'wrap' }]}>
          <Button title="Open in the guide" icon="compass" size="sm" variant="secondary" onPress={() => router.push(`/guide/${to.id}`)} />
          <Button title="Clear" size="sm" variant="ghost" onPress={() => setId(undefined)} />
        </View>
      </Card>
    </Animated.View>
  ) : (
    <Text variant="small" color="textFaint" style={!isDesktop ? { paddingHorizontal: 16 } : undefined}>
      Tap a place on the map or in the list for the walk from {hostel.name}. Drag to look around, pinch or use the buttons to zoom.
    </Text>
  );

  const placeList = (
    <View style={{ gap: 6 }}>
      {list.map((p) => {
        const on = p.id === id;
        return (
          <Tap
            key={p.id}
            scaleTo={0.99}
            onPress={() => setId(on ? undefined : p.id)}
            accessibilityRole="button"
            accessibilityLabel={p.name}
            style={[styles.place, { backgroundColor: on ? t.primarySoft : t.surface, borderColor: on ? t.primary : t.border }]}>
            <Text style={{ fontSize: 20 }}>{p.emoji}</Text>
            <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
              {p.name}
            </Text>
            {p.id === hostel.id && <Badge label="You" tone="primary" />}
          </Tap>
        );
      })}
    </View>
  );

  if (isDesktop) {
    return (
      <Page>
        <PageHeader eyebrow={campus.name} title="Campus map" subtitle={`Find any place on campus and the walk from ${hostel.name}.`} />
        <View style={{ flexDirection: 'row', gap: 22, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: 14 }}>
            {chips}
            <View style={[styles.mapBox, { borderColor: t.border }]}>{map}</View>
          </View>
          <View style={{ width: 340, gap: 14 }}>
            {detail}
            <Text variant="h3">Places</Text>
            {placeList}
          </View>
        </View>
      </Page>
    );
  }

  return (
    <Screen>
      <View style={styles.head}>
        <ProfileButton />
        <View style={{ flex: 1 }}>
          <Text variant="h2">Campus map</Text>
          <Text variant="small" color="textMuted">
            {campus.name}
          </Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
        {chips}
        <View style={{ paddingHorizontal: 16 }}>
          <View style={[styles.mapBox, { borderColor: t.border }]}>{map}</View>
        </View>
        <View style={{ paddingHorizontal: 16 }}>{to ? detail : null}</View>
        {!to && detail}
        <View style={{ paddingHorizontal: 16, gap: 8 }}>
          <Text variant="h3">Places</Text>
          {placeList}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 },
  chips: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mapBox: { borderRadius: radius.xl, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  place: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius.lg, borderWidth: 1 },
});
