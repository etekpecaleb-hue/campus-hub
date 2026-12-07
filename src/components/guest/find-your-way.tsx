import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { CampusMapView } from '@/components/map/campus-map-view';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { campus, confirmNote, places, placeById, type Place } from '@/data/campus';
import { walkLabel, walkRoute } from '@/lib/walk';

/** Where visitors come in: the way in from RSU Road. */
const ENTRANCE = 'gate';

/** What a first visit is usually about, roughly in the order people ask for it. */
const PICKS = ['senate', 'library', 'food-court', 'health', 'bank', 'convocation', 'science', 'engineering', 'law', 'management', 'social-sciences', 'environmental', 'sports', 'chapel', 'mosque'];

/**
 * The campus map for visitors: pick a place and see the walk from the gate. Places the team hasn't
 * confirmed yet say so, so a placeholder never passes for a fact.
 */
export function FindYourWay({ wide }: { wide?: boolean }) {
  const [id, setId] = useState<string>();
  const gate = placeById(ENTRANCE);
  const to = id ? placeById(id) : undefined;
  const walk = to ? walkRoute(gate.id, to.id) : undefined;
  const note = to && confirmNote(to);
  const picks = PICKS.map((p) => places.find((x) => x.id === p)).filter((p): p is Place => !!p);

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ gap: 2 }}>
        <View style={styles.titleRow}>
          <Text variant="h2" style={{ flex: 1 }}>
            Find your way
          </Text>
          <Tap onPress={() => router.push('/guide')} accessibilityRole="link" hitSlop={8}>
            <Text variant="smallStrong" color="primary">
              Campus guide →
            </Text>
          </Tap>
        </View>
        <Text variant="small" color="textMuted">
          Pick a place to see the walk from the {gate.name}
          {confirmNote(gate) ? ' (its name is still to confirm)' : ''}.
        </Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {picks.map((p) => (
          <Chip key={p.id} emoji={p.emoji} label={p.name} selected={p.id === id} onPress={() => setId(p.id === id ? undefined : p.id)} />
        ))}
      </ScrollView>
      <CampusMapView
        route={walk}
        from={walk ? gate : undefined}
        to={to}
        aspectRatio={wide ? 1.7 : 1.05}
        label={to ? `Walking route from the ${gate.name} to ${to.name}` : `Map of ${campus.name}`}
      />
      {to ? (
        <View style={{ gap: 6 }}>
          <Text variant="title">
            {to.emoji} {to.name}
          </Text>
          {walk && (
            <Text variant="small" color="textMuted">
              {walkLabel(walk)} from the {gate.name}
            </Text>
          )}
          {!!to.about && <Text variant="small">{to.about}</Text>}
          {note && <Badge label={note} tone="warning" icon="help-circle-outline" />}
          <Tap onPress={() => router.push(`/guide/${to.id}`)} accessibilityRole="link" style={{ alignSelf: 'flex-start' }}>
            <Text variant="smallStrong" color="primary">
              More about {to.name} in the campus guide →
            </Text>
          </Tap>
        </View>
      ) : (
        <Text variant="small" color="textFaint">
          Drag to look around, pinch or use the buttons to zoom. Places marked “to confirm” are still being checked by people who know the campus.
        </Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  chips: { gap: 8, paddingRight: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
