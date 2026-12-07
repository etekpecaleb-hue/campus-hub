import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProfileButton } from '@/components/profile-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { Screen } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { campus, placeById, places, type Place, type Point } from '@/data/campus';
import { useCatalogueEvents, useVendors } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { useLiveLayer } from '@/hooks/use-live-layer';
import { useOpenNow } from '@/hooks/use-live-vendor';
import { useMyLocation } from '@/hooks/use-my-location';
import { useNow } from '@/hooks/use-now';
import { zonedDate } from '@/lib/clock';
import { eventTiming } from '@/lib/events';
import type { Padding } from '@/lib/map/geo';
import type { LiveLayer, LivePin } from '@/lib/map/live';
import { hitAt } from '@/lib/map/overlay';
import { campusSearchItems, searchCampus, type SearchItem } from '@/lib/map/search';
import { walkBetween, walkLabel, walkRoute, type Walk } from '@/lib/walk';
import { useProfile } from '@/store/profile';
import { useGuest } from '@/store/session';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { CampusMapView } from './campus-map-view';
import type { MapCamera, MapPin, PinTone } from './types';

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

const LAYERS: { key: LiveLayer; label: string; emoji: string }[] = [
  { key: 'stores', label: 'Open now', emoji: '🛍️' },
  { key: 'events', label: 'Today', emoji: '🎟️' },
  { key: 'drops', label: 'Drop spots', emoji: '📦' },
  { key: 'runner', label: 'My runner', emoji: '🛵' },
];

const TONE: Record<LiveLayer, PinTone> = { stores: 'store', events: 'event', drops: 'drop', runner: 'runner' };
const LAYER_PRIORITY: Record<LiveLayer, number> = { runner: 900, events: 70, stores: 66, drops: 64 };

/** Where directions start: you, your hostel, or a place. */
type Origin = { kind: 'me' } | { kind: 'hostel' } | { kind: 'place'; id: string };

const PANEL_W = 380;

/**
 * The campus map as its own tab: a real map filling the screen (MapLibre on OpenStreetMap, offline),
 * with search over places, buildings, stores and drop spots, walking directions from you, your hostel
 * or any place, your blue dot, and a live layer (stores open now, today's events, drop spots, your
 * runner). Desktop keeps the controls in a side panel, phones in a search bar and a bottom sheet; the
 * camera keeps what you picked clear of both.
 */
export function MapTab() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop, height } = useLayout();
  const guest = useGuest();
  const hostel = placeById(useProfile((s) => s.hostelPlaceId));
  const vendors = useVendors();
  const events = useCatalogueEvents();
  const statusOf = useOpenNow();
  const now = useNow(60_000);
  const location = useMyLocation();

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<SearchItem>();
  const [origin, setOrigin] = useState<Origin>();
  const [pickingOrigin, setPickingOrigin] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [layers, setLayers] = useState<Record<LiveLayer, boolean>>({ stores: false, events: false, drops: false, runner: true });
  const [lookAtMe, setLookAtMe] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [topH, setTopH] = useState(0);
  const [sheetH, setSheetH] = useState(0);

  const live = useLiveLayer({ ...layers, runner: layers.runner && !guest });
  const items = useMemo(() => campusSearchItems(vendors.filter((v) => !!v.placeId)), [vendors]);
  const itemByKey = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  const results = query.trim() ? searchCampus(items, query) : [];

  const select = (item: SearchItem | undefined) => {
    setSelected(item);
    setOrigin(undefined);
    setPickingOrigin(false);
    setLookAtMe(0);
    setQuery('');
  };
  const selectPlace = (id: string) => select(itemByKey.get(`place:${id}`));

  // What was picked, and the walk to it.
  const target = selected?.placeId ? placeById(selected.placeId) : undefined;
  const fromPlace = origin?.kind === 'hostel' ? hostel : origin?.kind === 'place' ? placeById(origin.id) : undefined;
  let walk: Walk | undefined;
  if (selected && origin?.kind === 'me' && location.here) walk = walkBetween(location.here, target ? target.doors : selected.point);
  else if (selected && fromPlace && fromPlace.id !== target?.id) walk = target ? walkRoute(fromPlace.id, target.id) : walkBetween(fromPlace.doors, selected.point);

  const askDirections = async (o: Origin) => {
    setPickingOrigin(false);
    setOrigin(o);
    if (o.kind === 'me' && !location.here) await location.start();
  };

  const locate = async () => {
    const here = location.here ?? (await location.start());
    if (here) setLookAtMe((n) => n + 1);
  };

  // The live layer as pins; tapping one opens what it stands for.
  const openLive = (pin: LivePin) => {
    if (pin.layer === 'runner') {
      if (pin.refId) router.push(`/order/${pin.refId}`);
      return;
    }
    const key = pin.layer === 'stores' && pin.refId ? `store:${pin.refId}` : pin.layer === 'drops' && pin.refId ? `drop:${pin.refId}` : `place:${pin.placeId}`;
    select(itemByKey.get(key));
  };
  const pins: MapPin[] = live.pins.map((p) => ({
    key: p.key,
    point: p.point,
    emoji: p.emoji,
    label: `${p.title}. ${p.detail}`,
    tone: TONE[p.layer],
    count: p.count,
    priority: LAYER_PRIORITY[p.layer],
    selected: p.layer !== 'runner' && !!selected && selected.kind !== 'place' && selected.key === (p.refId ? `${p.layer === 'stores' ? 'store' : 'drop'}:${p.refId}` : ''),
    onPress: () => openLive(p),
  }));
  // A building (or a drop spot's door) has no place pin of its own: pin it while it's picked.
  if (selected && (selected.kind === 'building' || selected.kind === 'drop') && !walk)
    pins.push({ key: `picked:${selected.key}`, point: selected.point, emoji: selected.emoji, label: selected.title, selected: true, priority: 1000 });

  // The camera: your dot when you asked for it, else the walk, else what you picked, else the campus.
  const camera: MapCamera =
    lookAtMe && location.here
      ? { key: `me:${lookAtMe}`, centre: location.here, zoom: 17.5 }
      : walk && walk.points.length > 1
        ? { key: `walk:${selected?.key}:${origin?.kind}:${fromPlace?.id ?? ''}:${walk.points.length}`, fit: [...walk.points, ...(target ? [target] : []), ...(fromPlace ? [fromPlace] : [])] }
        : selected
          ? { key: `pick:${selected.key}`, centre: selected.point, zoom: selected.kind === 'building' ? 17.6 : 17.2 }
          : { key: 'campus', fit: [] };

  const padding: Padding = isDesktop ? { top: 16, right: 56, bottom: 16, left: PANEL_W + 32 } : { top: topH, right: 48, bottom: sheetH, left: 0 };

  const onMapPress = (p: Point) => {
    const hit = hitAt(p);
    if (!hit) return;
    if (hit.kind === 'place') selectPlace(hit.place.id);
    else select(itemByKey.get(`building:${hit.id}`) ?? { key: `building:${hit.id}`, kind: 'building', title: hit.name, detail: 'Building', emoji: '🏢', point: hit.point, buildingId: hit.id, words: [] });
  };

  const map = (
    <CampusMapView
      fill
      route={walk}
      from={walk ? fromPlace : undefined}
      to={target}
      endLabels={walk ? { from: origin?.kind === 'me' ? 'You' : undefined, to: target ? undefined : selected?.title } : undefined}
      you={location.here}
      pins={pins}
      camera={camera}
      padding={padding}
      label={selected ? (walk ? `Walking route to ${selected.title}` : `Map of ${campus.name}, showing ${selected.title}`) : `Map of ${campus.name}`}
      onPlacePress={(p) => (p.id === target?.id && selected?.kind === 'place' ? select(undefined) : selectPlace(p.id))}
      onMapPress={onMapPress}
      onLocate={locate}
      locating={location.state === 'asking'}
    />
  );

  // ——— Panel pieces (the desktop side panel and the phone sheet share them) ———

  const searchBox = (
    <View style={[styles.search, { backgroundColor: t.surfaceSolid, borderColor: t.glassBorder }]}>
      <Icon name="search" size={18} color="textMuted" />
      <TextInput
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => results[0] && select(results[0])}
        placeholder="Search places, buildings, stores…"
        placeholderTextColor={t.textFaint}
        returnKeyType="search"
        accessibilityLabel="Search the campus map"
        style={[styles.searchInput, { color: t.text }]}
      />
      {!!query && (
        <Tap onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Clear the search" hitSlop={8}>
          <Icon name="close-circle" size={18} color="textFaint" />
        </Tap>
      )}
    </View>
  );

  const layerChips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.noGrow} contentContainerStyle={styles.chips}>
      {LAYERS.filter((l) => l.key !== 'runner' || (!guest && live.riding)).map((l) => (
        <Chip key={l.key} emoji={l.emoji} label={l.label} selected={layers[l.key]} onPress={() => setLayers((s) => ({ ...s, [l.key]: !s[l.key] }))} />
      ))}
    </ScrollView>
  );

  const resultsList = (
    <View style={{ gap: 4 }}>
      {results.length === 0 ? (
        <Text variant="small" color="textMuted">
          Nothing on the map matches “{query.trim()}”.
        </Text>
      ) : (
        results.map((r) => <Row key={r.key} emoji={r.emoji} title={r.title} detail={r.detail} note={r.unconfirmed} onPress={() => select(r)} />)
      )}
    </View>
  );

  const locationNote =
    origin?.kind === 'me' || lookAtMe
      ? location.state === 'denied'
        ? 'Location is off for Campus Hub. Allow it in your settings to walk from where you are.'
        : location.state === 'far'
          ? 'You seem to be off campus, so the map can’t walk you from where you are.'
          : location.state === 'unavailable'
            ? 'Your location isn’t available right now.'
            : undefined
      : undefined;

  const storesHere = target ? vendors.filter((v) => v.placeId === target.id) : [];
  const eventsHere = target ? events.filter((e) => e.placeId === target.id && eventTiming(e, zonedDate(now)).day === 'Today') : [];

  const details = selected && (
    <Animated.View key={selected.key} entering={FadeInDown.duration(220)} style={{ gap: 10 }}>
      <View style={styles.row}>
        <Text style={{ fontSize: 28 }}>{selected.emoji}</Text>
        <View style={{ flex: 1 }}>
          <Text variant="h3" numberOfLines={2}>
            {selected.title}
          </Text>
          <Text variant="small" color="textMuted" numberOfLines={1}>
            {selected.detail}
          </Text>
        </View>
        <Tap onPress={() => select(undefined)} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}>
          <Icon name="close" size={20} color="textMuted" />
        </Tap>
      </View>
      {!!selected.unconfirmed && <Badge label={selected.unconfirmed} tone="warning" icon="help-circle-outline" style={{ alignSelf: 'flex-start' }} />}
      {!!target?.about && <Text variant="small">{target.about}</Text>}
      {storesHere.length > 0 && (
        <View style={{ gap: 4 }}>
          <Text variant="smallStrong">Stores here</Text>
          {storesHere.map((v) => (
            <Row key={v.id} emoji={v.emoji} title={v.name} detail={statusOf(v).text} onPress={() => router.push(`/vendor/${v.id}`)} />
          ))}
        </View>
      )}
      {eventsHere.length > 0 && (
        <View style={{ gap: 4 }}>
          <Text variant="smallStrong">On today</Text>
          {eventsHere.map((e) => (
            <Row key={e.id} emoji={e.emoji} title={e.title} detail={eventTiming(e, zonedDate(now)).time} onPress={() => router.push(`/event/${e.id}`)} />
          ))}
        </View>
      )}
      <View style={{ gap: 6 }}>
        <Text variant="smallStrong">Directions</Text>
        <View style={[styles.row, { flexWrap: 'wrap', gap: 6 }]}>
          <Chip icon="locate" label="From me" selected={origin?.kind === 'me'} onPress={() => void askDirections({ kind: 'me' })} />
          {!guest && hostel.id !== target?.id && <Chip emoji="🏠" label="From my hostel" selected={origin?.kind === 'hostel'} onPress={() => void askDirections({ kind: 'hostel' })} />}
          <Chip emoji="📍" label={origin?.kind === 'place' ? `From ${placeById(origin.id).name}` : 'From a place'} selected={origin?.kind === 'place' || pickingOrigin} onPress={() => setPickingOrigin((v) => !v)} />
        </View>
        {pickingOrigin && (
          <Animated.View entering={FadeIn.duration(220)} style={[styles.row, { flexWrap: 'wrap', gap: 6 }]}>
            {places
              .filter((p) => p.id !== target?.id && p.kind !== 'gate')
              .map((p) => (
                <Chip key={p.id} emoji={p.emoji} label={p.name} selected={origin?.kind === 'place' && origin.id === p.id} onPress={() => void askDirections({ kind: 'place', id: p.id })} />
              ))}
          </Animated.View>
        )}
        {walk && (
          <Text variant="bodyStrong" color="primary">
            {walkLabel(walk)} from {origin?.kind === 'me' ? 'you' : fromPlace?.name}
          </Text>
        )}
        {origin?.kind === 'me' && location.state === 'asking' && (
          <Text variant="small" color="textMuted">
            Finding you…
          </Text>
        )}
        {!!locationNote && (
          <Text variant="small" color="textMuted">
            {locationNote}
          </Text>
        )}
      </View>
      {!!target && (
        <View style={[styles.row, { flexWrap: 'wrap' }]}>
          <Button title="Open in the guide" icon="compass" size="sm" variant="secondary" onPress={() => router.push(`/guide/${target.id}`)} />
        </View>
      )}
    </Animated.View>
  );

  const browse = (
    <View style={{ gap: 10 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.noGrow} contentContainerStyle={styles.chips}>
        {FILTERS.map((f) => (
          <Chip key={f.key} emoji={f.emoji} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </ScrollView>
      <View style={{ gap: 4 }}>
        {places
          .filter((p) => matches(p, filter))
          .map((p) => (
            <Row key={p.id} emoji={p.emoji} title={p.name} detail={p.id === hostel.id && !guest ? 'Your hostel' : undefined} onPress={() => selectPlace(p.id)} />
          ))}
      </View>
    </View>
  );

  const body = query.trim() ? resultsList : selected ? details : browse;

  if (isDesktop) {
    return (
      <View style={{ flex: 1, backgroundColor: t.background }}>
        {map}
        <View style={[styles.panel, { width: PANEL_W, borderColor: t.glassBorder }]}>
          <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
          <View style={{ padding: 16, gap: 12 }}>
            <View>
              <Text variant="caption" color="textMuted">
                {campus.name}
              </Text>
              <Text variant="h2">Campus map</Text>
            </View>
            {searchBox}
            {layerChips}
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, gap: 12 }} showsVerticalScrollIndicator={false}>
            {body}
          </ScrollView>
        </View>
      </View>
    );
  }

  // Phones: a search bar on top, a sheet above the tab bar. Picking something or searching opens the
  // sheet; otherwise it stays a short strip you can pull up for the list of places.
  const open = expanded || !!selected || !!query.trim();
  const tabBar = 96;
  return (
    <Screen noTopInset>
      {map}
      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none" onLayout={(e) => setTopH(Math.round(e.nativeEvent.layout.height))}>
        <View style={styles.row}>
          <ProfileButton size={40} />
          <View style={{ flex: 1 }}>{searchBox}</View>
        </View>
        {layerChips}
      </View>
      <View style={[styles.sheet, { bottom: tabBar, maxHeight: Math.max(220, height * 0.5), borderColor: t.glassBorder }]} onLayout={(e) => setSheetH(Math.round(e.nativeEvent.layout.height) + tabBar)}>
        <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
        <Tap
          scaleTo={1}
          onPress={() => (selected ? select(undefined) : setExpanded((v) => !v))}
          accessibilityRole="button"
          accessibilityLabel={open ? 'Make the panel smaller' : 'Show the list of places'}
          style={styles.handleRow}>
          <View style={[styles.handle, { backgroundColor: t.textFaint }]} />
          {!open && (
            <Text variant="small" color="textMuted">
              Tap a place, or pull up for the list
            </Text>
          )}
        </Tap>
        {open && (
          <ScrollView style={styles.noGrow} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 14, gap: 12 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {body}
          </ScrollView>
        )}
      </View>
    </Screen>
  );
}

/** One line in a list: an emoji, a name and what it is. */
function Row({ emoji, title, detail, note, onPress }: { emoji: string; title: string; detail?: string; note?: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Tap scaleTo={0.99} onPress={onPress} accessibilityRole="button" accessibilityLabel={detail ? `${title}, ${detail}` : title} style={[styles.item, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Text style={{ fontSize: 20 }}>{emoji}</Text>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {title}
        </Text>
        {!!(detail || note) && (
          <Text variant="caption" color="textMuted" numberOfLines={1}>
            {[detail, note].filter(Boolean).join(' · ')}
          </Text>
        )}
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  noGrow: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  chips: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  searchInput: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 } as object,
  panel: { position: 'absolute', top: 16, left: 16, bottom: 16, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12, gap: 8, paddingBottom: 8 },
  sheet: { position: 'absolute', left: 8, right: 8, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  handleRow: { alignItems: 'center', gap: 6, paddingTop: 8, paddingBottom: 10 },
  handle: { width: 36, height: 4, borderRadius: 2, opacity: 0.6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 9, borderRadius: radius.lg, borderWidth: 1 },
});
