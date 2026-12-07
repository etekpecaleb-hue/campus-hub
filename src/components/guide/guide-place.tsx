import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { CampusMapView } from '@/components/map/campus-map-view';
import { EntryRow, GuideCard, GuideFrame } from '@/components/guide/guide-ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Segmented } from '@/components/ui/segmented';
import { Text } from '@/components/ui/text';
import { fromLatLng, placeById, spotById, toLatLng, type Place, type Point } from '@/data/campus';
import { GEO } from '@/data/campus-geo';
import { entryNote, entryPlace, facultyPlace, GUIDE, guideEntry, SECTIONS, type GuideEntry } from '@/data/guide';
import { me } from '@/data/user';
import { useAccount } from '@/hooks/use-account';
import { useLayout } from '@/hooks/use-layout';
import { walkBetween, walkLabel, walkRoute, type Walk } from '@/lib/walk';
import { useGuest, useSession } from '@/store/session';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type From = 'gate' | 'home' | 'here';

/** Where you are, from the phone or browser — used on the device only, never sent anywhere. */
type Here = { state: 'idle' } | { state: 'asking' } | { state: 'denied' } | { state: 'far' } | { state: 'ok'; point: Point };

const canLocate = Platform.OS === 'web' && typeof navigator !== 'undefined' && !!navigator.geolocation;

/** A guide page: what it's for, hours, tips, the building on the map and the walk there. */
export function GuidePlace({ id }: { id?: string }) {
  const entry = guideEntry(id);
  if (!entry) {
    return (
      <GuideFrame title="Campus guide">
        <Text variant="h2">That place isn’t in the guide</Text>
        <Button title="Back to the guide" icon="compass" variant="secondary" onPress={() => router.replace('/guide')} style={{ alignSelf: 'flex-start' }} />
      </GuideFrame>
    );
  }
  return <EntryPage entry={entry} />;
}

function EntryPage({ entry }: { entry: GuideEntry }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const guest = useGuest();
  const signedIn = useSession((s) => s.student || s.staff) && !guest;
  const account = useAccount();
  const section = SECTIONS.find((s) => s.key === entry.section);
  const note = entryNote(entry);
  // "Your faculty office" is in your faculty's building when we know your faculty.
  const ownFaculty = entry.id === 'faculty' && signedIn && account.role === 'student' ? facultyPlace(me.faculty) : undefined;
  const place = entryPlace(entry) ?? ownFaculty;
  const point = entry.point;
  const related = GUIDE.filter((e) => e.section === entry.section && e.id !== entry.id).slice(0, 6);

  const facts = (
    <View style={[styles.facts, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Fact icon="time-outline" label="Opening hours" value={entry.hours ?? 'To confirm'} faint={!entry.hours} />
      <Fact
        icon="location-outline"
        label="Where"
        value={
          place
            ? ownFaculty
              ? `${place.name} (your faculty)`
              : place.confirm === 'spot' || place.confirm === 'both'
                ? 'On the map below — spot to confirm'
                : 'On the campus map below'
            : point
              ? (entry.where ?? 'On the map below')
              : 'Location to confirm'
        }
        faint={!place && !point}
      />
    </View>
  );

  const tips = entry.tips.length > 0 && (
    <GuideCard title="Good to know" emoji="💡">
      {entry.tips.map((tip) => (
        <View key={tip.text} style={styles.tip}>
          <Icon name="bulb" size={16} color="primary" />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="small">{tip.text}</Text>
            <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
              {tip.general ? 'General tip' : 'To confirm'}
            </Text>
          </View>
        </View>
      ))}
    </GuideCard>
  );

  const notOnMap = !place && !point && (
    <GuideCard title="Not on the map yet" emoji="🔎">
      <Text variant="small" color="textMuted">
        {entry.id === 'faculty'
          ? 'It’s in your own faculty’s building. Pick your faculty below to see where it is.'
          : 'We haven’t confirmed where this is yet. Ask a staff member or a senior student — and once it’s confirmed, it goes on the map here.'}
      </Text>
      {entry.id === 'faculty' &&
        GUIDE.filter((e) => e.section === 'teaching' && e.title.startsWith('Faculty')).map((e) => <EntryRow key={e.id} entry={e} />)}
    </GuideCard>
  );

  const head = (
    <View style={{ gap: 10 }}>
      <View style={styles.inline}>
        <View style={[styles.bigEmoji, { backgroundColor: t.surfaceAlt }]}>
          <Text style={{ fontSize: 30 }}>{entry.emoji}</Text>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          {section && (
            <Text variant="caption" color="textMuted">
              {section.title}
            </Text>
          )}
          <Text variant={isDesktop ? 'display' : 'h1'}>{entry.title}</Text>
        </View>
      </View>
      {note && <Badge label={note} tone="warning" icon="help-circle-outline" style={{ alignSelf: 'flex-start' }} />}
      {!!entry.about && <Text>{entry.about}</Text>}
    </View>
  );

  const directions = (place || point) && <Directions place={place} point={point} title={entry.title} spotConfirmed={!!place && place.confirm !== 'spot' && place.confirm !== 'both'} />;

  const relatedCard = related.length > 0 && section && (
    <GuideCard title={`More ${section.title.toLowerCase()}`} emoji={section.emoji}>
      {related.map((e) => (
        <EntryRow key={e.id} entry={e} />
      ))}
    </GuideCard>
  );

  if (isDesktop) {
    return (
      <GuideFrame title={entry.title}>
        <View style={styles.cols}>
          <View style={{ flex: 1, gap: 20, minWidth: 0 }}>
            {head}
            {facts}
            {tips}
            {notOnMap}
            {relatedCard}
          </View>
          <View style={{ flex: 1.2, gap: 20, minWidth: 0 }}>{directions}</View>
        </View>
      </GuideFrame>
    );
  }

  return (
    <GuideFrame title={entry.title} subtitle={section?.title}>
      {head}
      {facts}
      {directions}
      {tips}
      {notOnMap}
      {relatedCard}
    </GuideFrame>
  );
}

function Fact({ icon, label, value, faint }: { icon: IconName; label: string; value: string; faint?: boolean }) {
  return (
    <View style={styles.fact}>
      <Icon name={icon} size={18} color="textMuted" />
      <Text variant="small" color="textMuted" style={{ width: 110 }}>
        {label}
      </Text>
      <Text variant="smallStrong" color={faint ? 'textFaint' : 'text'} style={{ flex: 1 }}>
        {value}
      </Text>
    </View>
  );
}

/** The building on the map and the walk there — from the gate, your hostel (or office), or where you are. */
function Directions({ place, point, title, spotConfirmed }: { place?: Place; point?: Point; title: string; spotConfirmed: boolean }) {
  const guest = useGuest();
  const signedIn = useSession((s) => s.student || s.staff) && !guest;
  const account = useAccount();
  const gate = placeById('gate');
  // Your hostel (or office) only means something once you're signed in.
  const homeSpot = signedIn ? spotById(account.defaultSpot) : undefined;
  const home = homeSpot ? placeById(homeSpot.placeId) : undefined;
  const [from, setFrom] = useState<From>('gate');
  const [here, setHere] = useState<Here>({ state: 'idle' });

  const locate = () => {
    setFrom('here');
    if (!canLocate) return;
    setHere({ state: 'asking' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = fromLatLng(pos.coords.latitude, pos.coords.longitude);
        // Only meaningful on (or right next to) campus; anywhere else the walk starts at the gate.
        const near = p.x > -200 && p.y > -200 && p.x < GEO.width + 200 && p.y < GEO.height + 200;
        setHere(near ? { state: 'ok', point: p } : { state: 'far' });
      },
      () => setHere({ state: 'denied' }),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  };

  const target = place ? place.doors : point ? [point] : [];
  const fromPlace = from === 'home' && home ? home : gate;
  const start: Point | undefined = from === 'here' && here.state === 'ok' ? here.point : undefined;
  const walk: Walk | undefined =
    start ? walkBetween(start, target) : place && fromPlace.id !== place.id ? walkRoute(fromPlace.id, place.id) : target.length ? walkBetween(fromPlace.doors, target) : undefined;
  const sameSpot = !start && place && fromPlace.id === place.id;

  const options: { key: From; label: string }[] = [
    { key: 'gate', label: 'From the gate' },
    ...(home ? [{ key: 'home' as const, label: account.role === 'staff' ? 'From your office' : 'From your hostel' }] : []),
    ...(canLocate ? [{ key: 'here' as const, label: 'From where you are' }] : []),
  ];

  const status =
    from === 'here'
      ? here.state === 'asking'
        ? 'Finding where you are…'
        : here.state === 'denied'
          ? 'Location is off, so the walk starts at the gate. Your location stays on your device.'
          : here.state === 'far'
            ? 'You’re not on campus yet, so the walk starts at the gate.'
            : here.state === 'ok'
              ? 'From where you are now. Your location stays on your device.'
              : undefined
      : undefined;

  const openMaps = () => {
    const dest = place ? place.door : point;
    if (!dest) return;
    const { lat, lng } = toLatLng(dest);
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=walking`);
  };

  return (
    <GuideCard title="Find it" emoji="🗺️">
      {options.length > 1 && (
        <Segmented<From>
          value={from}
          onChange={(k) => (k === 'here' ? locate() : setFrom(k))}
          options={options.map((o) => ({ key: o.key, label: o.label }))}
        />
      )}
      <View style={styles.map}>
        <CampusMapView
          route={sameSpot ? undefined : walk}
          from={!start && !sameSpot ? fromPlace : undefined}
          to={place}
          focus={!place && point ? point : undefined}
          you={start ?? (from === 'home' && home ? walk?.points[0] : undefined)}
          aspectRatio={1.25}
          label={walk ? `Walking route to ${title}, about ${walk.minutes} minutes` : `Map showing ${title}`}
        />
      </View>
      {status && (
        <Animated.View entering={FadeIn.duration(220)}>
          <Text variant="small" color="textMuted">
            {status}
          </Text>
        </Animated.View>
      )}
      {sameSpot ? (
        <Text variant="small" color="textMuted">
          {from === 'home' ? 'That’s where you are already.' : 'This is where walks start.'}
        </Text>
      ) : (
        walk && (
          <View style={styles.inline}>
            <Icon name="walk" size={18} color="primary" />
            <Text variant="bodyStrong">{walkLabel(walk)}</Text>
            <Text variant="small" color="textMuted" style={{ flex: 1 }} numberOfLines={1}>
              {start ? 'from where you are' : `from ${fromPlace.name}`}
            </Text>
          </View>
        )
      )}
      {spotConfirmed || point ? (
        <Button title="Open in Google Maps" icon="navigate" variant="secondary" full onPress={openMaps} />
      ) : (
        <Text variant="small" color="textFaint">
          Its spot on the map is still to confirm, so there’s no Google Maps link yet.
        </Text>
      )}
    </GuideCard>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bigEmoji: { width: 60, height: 60, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  facts: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingVertical: 6 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  tip: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  map: { borderRadius: radius.lg, overflow: 'hidden' },
  cols: { flexDirection: 'row', alignItems: 'flex-start', gap: 28 },
});
