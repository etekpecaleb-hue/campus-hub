import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { BADGES, OFFERS_SHOWN, rankRunners, tierOf, type BadgeTier, type RunnerProfile } from '@/data/runners';
import { radius, type ThemeColor } from '@/theme/tokens';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/use-theme';

const TIER_TONE: Record<BadgeTier, { bg: ThemeColor; fg: ThemeColor }> = {
  new: { bg: 'surfaceAlt', fg: 'textMuted' },
  trusted: { bg: 'successSoft', fg: 'success' },
  gold: { bg: 'warningSoft', fg: 'warning' },
  legend: { bg: 'primarySoft', fg: 'primary' },
};

export function RunnerBadge({ tier }: { tier: BadgeTier }) {
  const t = useTheme();
  const tone = TIER_TONE[tier];
  return (
    <View style={[styles.badge, { backgroundColor: t[tone.bg] }]}>
      <Text style={{ fontSize: 11 }}>{BADGES[tier].emoji}</Text>
      <Text variant="smallStrong" style={{ fontSize: 11, color: t[tone.fg] }}>
        {BADGES[tier].label}
      </Text>
    </View>
  );
}

export function RunnerAvatar({ runner, size = 44 }: { runner: RunnerProfile; size?: number }) {
  return <Avatar initials={runner.initials} photo={runner.photo} gradient={runner.gradient} size={size} />;
}

/** One line of stats every student sees before choosing: rating, drops, distance. */
export function RunnerStats({ runner }: { runner: RunnerProfile }) {
  const t = useTheme();
  return (
    <View style={styles.inline}>
      <Icon name="star" size={12} tint={t.warning} />
      <Text variant="smallStrong" style={{ fontSize: 12 }}>
        {runner.rating.toFixed(2)}
      </Text>
      <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
        · {runner.drops} drops{runner.minutesAway > 0 ? ` · ${runner.minutesAway} min away` : ''}
      </Text>
    </View>
  );
}

/** Seconds a student has to choose before we pick the best runner for them. */
const CHOOSE_SECONDS = 60;

/**
 * Runners who accepted the job, best first. Nearby runners are all notified, but only the top few
 * are shown — enough to choose, few enough to decide while the food is hot.
 */
export function RunnerOffers({ food, onChoose }: { food: boolean; onChoose: (runnerId: string, auto: boolean) => void }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const favourites = useSettings((s) => s.favouriteRunners);
  const toggleFavourite = useSettings((s) => s.toggleFavouriteRunner);
  const [tick, setTick] = useState(0);
  const ranked = rankRunners(food, favourites).slice(0, OFFERS_SHOWN);
  // Offers trickle in as runners accept (prototype: one every 1.5 s).
  const shown = ranked.slice(0, Math.min(ranked.length, 2 + Math.floor(tick / 1.5)));
  const left = Math.max(0, CHOOSE_SECONDS - tick);

  const bestId = ranked[0]?.id;
  const picked = useRef(false);
  const choose = (runnerId: string, auto: boolean) => {
    if (picked.current) return;
    picked.current = true;
    onChoose(runnerId, auto);
  };
  const autoPick = useRef(choose);
  useEffect(() => {
    autoPick.current = choose;
  });

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (left === 0 && bestId) autoPick.current(bestId, true);
  }, [left, bestId]);

  const pickForMe = <Button title="Pick for me" size="sm" variant="secondary" full={!isDesktop} icon="sparkles-outline" onPress={() => bestId && choose(bestId, true)} />;

  return (
    <Card style={{ gap: 12 }}>
      <View style={styles.between}>
        <View style={{ flex: 1 }}>
          <Text variant="h3">Choose your runner</Text>
          <View style={styles.dotRow}>
            <PulseDot color={t.success} size={7} />
            <Text variant="small" color="textMuted" style={{ flex: 1 }}>
              {shown.length} nearby runner{shown.length === 1 ? '' : 's'} want this delivery
              {food ? ' · Trusted and above only' : ''}
            </Text>
          </View>
        </View>
        {isDesktop && pickForMe}
      </View>
      {shown.map((r, i) => {
        const tier = tierOf(r);
        const fav = favourites.includes(r.id);
        const chooseButton = <Button title="Choose" size="sm" variant={i === 0 ? 'brand' : 'inverse'} full={!isDesktop} onPress={() => choose(r.id, false)} />;
        // Phones stack the Choose button under the runner so names and stats don't wrap.
        return (
          <Animated.View
            key={r.id}
            entering={FadeInDown.duration(220)}
            layout={LinearTransition}
            style={[styles.offer, { borderColor: i === 0 ? t.primary : t.border, backgroundColor: i === 0 ? t.primarySoft : t.surface }]}>
            <View style={styles.offerRow}>
              <RunnerAvatar runner={r} size={46} />
              <View style={{ flex: 1, gap: 3 }}>
                <View style={styles.inline}>
                  <Text variant="bodyStrong">{r.name}</Text>
                  <RunnerBadge tier={tier} />
                </View>
                <RunnerStats runner={r} />
                <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
                  {r.detail} · verified student{i === 0 ? ' · best match' : ''}
                </Text>
              </View>
              <Tap onPress={() => toggleFavourite(r.id)} accessibilityLabel={fav ? `Unfavourite ${r.name}` : `Favourite ${r.name}`} hitSlop={8}>
                <Icon name={fav ? 'heart' : 'heart-outline'} size={20} color={fav ? 'danger' : 'textFaint'} />
              </Tap>
              {isDesktop && chooseButton}
            </View>
            {!isDesktop && chooseButton}
          </Animated.View>
        );
      })}
      {!isDesktop && pickForMe}
      <Text variant="small" color="textMuted" center>
        No choice in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}? We’ll pick the best runner for you. Favourites get your next job first.
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  dotRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 22, borderRadius: radius.pill },
  offer: { gap: 10, padding: 12, borderRadius: radius.xl, borderWidth: 1.5 },
  offerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
