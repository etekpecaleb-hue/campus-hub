import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { CampusMapView } from '@/components/map/campus-map-view';
import { EntryRow, GuideCard, GuideFrame } from '@/components/guide/guide-ui';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { campus } from '@/data/campus';
import { FIRST_WEEK, GUIDE, guideEntry, searchGuide, SECTIONS, START_HERE, VISITING, type GuideEntry } from '@/data/guide';
import { useLayout } from '@/hooks/use-layout';
import { useGuideChecklist } from '@/store/guide';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const pick = (ids: string[]) => ids.map((id) => guideEntry(id)).filter((e): e is GuideEntry => !!e);

/**
 * The Campus Guide: where things are at RSU for visitors and freshers — search it, tap the map, or
 * start from "New here?" and "Visiting RSU". Everything is bundled, so it works offline.
 */
export function GuideHome() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const [query, setQuery] = useState('');
  const results = searchGuide(query);
  const searching = query.trim().length > 0;

  const intro = (
    <View style={{ gap: 8 }}>
      {isDesktop && (
        <>
          <Text variant="caption" color="textMuted">
            {campus.name} · {campus.city}
          </Text>
          <Text variant="display">Campus guide</Text>
        </>
      )}
      <Text color="textMuted" style={{ maxWidth: 680 }}>
        Where things are on campus — for visitors and freshers. It’s saved in the app, so it works offline and on slow data.
      </Text>
      <View style={[styles.notice, { backgroundColor: t.warningSoft }]}>
        <Icon name="help-circle-outline" size={16} color="warning" />
        <Text variant="small" style={{ flex: 1 }}>
          Names, spots and hours marked “to confirm” are still being checked by people who know RSU. Treat them as a starting point.
        </Text>
      </View>
    </View>
  );

  const search = (
    <View style={{ gap: 10 }}>
      <Field label="Search the guide" value={query} onChangeText={setQuery} placeholder="Where is the bursary?" prefix={<Icon name="search" size={18} color="textMuted" />} />
      {searching && (
        <Animated.View entering={FadeIn.duration(220)} style={{ gap: 4 }}>
          {results.length ? (
            results.slice(0, 12).map((e) => <EntryRow key={e.id} entry={e} />)
          ) : (
            <Text variant="small" color="textMuted">
              Nothing for “{query.trim()}” yet. Try “fees”, “library”, “clinic”, “bank” or “gate”.
            </Text>
          )}
        </Animated.View>
      )}
    </View>
  );

  const map = (
    <GuideCard title="The campus map" emoji="🗺️" subtitle="Tap a place to open it in the guide.">
      <View style={styles.map}>
        <CampusMapView onPlacePress={(p) => router.push(`/guide/${p.id}`)} aspectRatio={isDesktop ? 1.5 : 1.1} label={`Map of ${campus.name}: tap a place to open it`} />
      </View>
    </GuideCard>
  );

  const startHere = (
    <GuideCard title="New here? Start here" emoji="👋" subtitle="The offices freshers need in their first weeks.">
      {pick(START_HERE).map((e) => (
        <EntryRow key={e.id} entry={e} />
      ))}
      <FirstWeek />
    </GuideCard>
  );

  const visiting = (
    <GuideCard title="Visiting RSU" emoji="🧭" subtitle="Getting in, reception, food, cash, prayer and help.">
      {pick(VISITING).map((e) => (
        <EntryRow key={e.id} entry={e} />
      ))}
    </GuideCard>
  );

  const sections = SECTIONS.map((s) => {
    const entries = GUIDE.filter((e) => e.section === s.key);
    if (!entries.length) return null;
    return (
      <View key={s.key} style={isDesktop ? styles.sectionCell : undefined}>
        <GuideCard title={s.title} emoji={s.emoji}>
          {entries.map((e) => (
            <EntryRow key={e.id} entry={e} />
          ))}
        </GuideCard>
      </View>
    );
  });

  if (isDesktop) {
    return (
      <GuideFrame title="Campus guide">
        {intro}
        <View style={styles.cols}>
          <View style={{ flex: 3, gap: 20, minWidth: 0 }}>
            {search}
            {!searching && map}
            {!searching && <View style={styles.sectionGrid}>{sections}</View>}
          </View>
          <View style={{ flex: 2, gap: 20, minWidth: 320 }}>
            {startHere}
            {visiting}
          </View>
        </View>
      </GuideFrame>
    );
  }

  return (
    <GuideFrame title="Campus guide" subtitle={campus.name}>
      {intro}
      {search}
      {!searching && (
        <Animated.View entering={FadeInDown.duration(220)} style={{ gap: 20 }}>
          {startHere}
          {visiting}
          {map}
          {sections}
        </Animated.View>
      )}
    </GuideFrame>
  );
}

/** The usual first week, ticked off as you go. Each step opens the office it needs. */
function FirstWeek() {
  const t = useTheme();
  const done = useGuideChecklist((s) => s.done);
  const toggle = useGuideChecklist((s) => s.toggle);
  const count = FIRST_WEEK.filter((s) => done[s.id]).length;
  return (
    <View style={[styles.week, { backgroundColor: t.surfaceAlt }]}>
      <View style={[styles.inline, { justifyContent: 'space-between' }]}>
        <Text variant="bodyStrong">Your first week</Text>
        <Text variant="smallStrong" color={count === FIRST_WEEK.length ? 'success' : 'textMuted'}>
          {count} of {FIRST_WEEK.length}
        </Text>
      </View>
      <Text variant="small" color="textFaint">
        The usual first week at a Nigerian university. RSU’s own steps and their order are still to confirm.
      </Text>
      {FIRST_WEEK.map((step) => {
        const entry = guideEntry(step.entry);
        const ticked = !!done[step.id];
        return (
          <View key={step.id} style={styles.step}>
            <Tap
              onPress={() => toggle(step.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: ticked }}
              aria-checked={ticked}
              accessibilityLabel={step.text}
              hitSlop={6}
              scaleTo={0.94}>
              <Icon name={ticked ? 'checkbox' : 'square-outline'} size={22} color={ticked ? 'success' : 'textMuted'} />
            </Tap>
            <Text variant="small" style={[{ flex: 1 }, ticked && { textDecorationLine: 'line-through', color: t.textMuted }]}>
              {step.text}
            </Text>
            {entry && (
              <Tap onPress={() => router.push(`/guide/${entry.id}`)} accessibilityRole="link" accessibilityLabel={`Open ${entry.title}`} hitSlop={6}>
                <Text variant="smallStrong" color="primary">
                  Where →
                </Text>
              </Tap>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, borderRadius: radius.lg },
  map: { borderRadius: radius.lg, overflow: 'hidden' },
  cols: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  sectionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  sectionCell: { flexBasis: '46%', flexGrow: 1 },
  week: { borderRadius: radius.lg, padding: 12, gap: 8, marginTop: 4 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
