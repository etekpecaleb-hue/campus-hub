import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { RunnerAvatar, RunnerBadge, RunnerStats } from '@/components/runners/runner-ui';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { OFFERS_SHOWN } from '@/data/runners';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { trustedNow } from '@/lib/clock';
import { dispatchApi, dispatchMessage, offersFromRow, type LiveOffers } from '@/lib/dispatch';
import { useOrders } from '@/store/orders';
import { useSession } from '@/store/session';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const POLL_MS = 4_000;

/**
 * Live "Choose your runner": the runners who offered to take this delivery (order_offers), best
 * first, with the server's countdown. Choosing goes to choose_runner, "Pick for me" to
 * pick_runner_for_me; when time runs out the server picks, and the order reloads with its runner.
 * The prototype's simulated version is RunnerOffers (runner-ui).
 */
export function LiveRunnerOffers({ dbId, food }: { dbId: string; food: boolean }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const userId = useSession((s) => s.accounts[s.as]?.userId ?? null);
  const [data, setData] = useState<LiveOffers | null>(null);
  /** When the choice closes, in network time (the server's countdown, not the phone's clock). */
  const [deadline, setDeadline] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [favourites, setFavourites] = useState<Record<string, boolean>>({});
  const [reload, setReload] = useState(0);
  const now = useNow(1_000);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const next = offersFromRow(await dispatchApi.offers(dbId));
        if (!alive) return;
        setData(next);
        setDeadline(next.secondsLeft == null ? null : trustedNow() + next.secondsLeft * 1000);
        // A runner has it (chosen, picked for the student, or the window closed): the order reloads.
        if (next.runnerId) void useOrders.getState().fetchOrder(dbId).catch(() => undefined);
      } catch {
        // Keep showing the last offers; the next poll tries again.
      }
    };
    void load();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [dbId, reload]);

  const offers = (data?.offers ?? []).slice(0, OFFERS_SHOWN);
  const left = deadline == null ? null : Math.max(0, Math.round((deadline - now) / 1000));
  const isFavourite = (id: string, fallback: boolean) => favourites[id] ?? fallback;

  const choose = async (runnerId: string, name: string) => {
    setBusy(runnerId);
    try {
      await dispatchApi.choose(dbId, runnerId);
      toast(`${name} is your runner`, '🛵');
      await useOrders.getState().fetchOrder(dbId);
    } catch (e) {
      toast(dispatchMessage(e), '⚠️');
      setReload((n) => n + 1);
    } finally {
      setBusy(null);
    }
  };

  const pickForMe = async () => {
    setBusy('auto');
    try {
      const res = await dispatchApi.pickForMe(dbId);
      if (res === 'assigned') {
        toast('We picked the best runner for you', '🛵');
        await useOrders.getState().fetchOrder(dbId);
      } else if (res === 'auto') {
        toast('The first good runner who accepts gets it', '🛵');
        setReload((n) => n + 1);
      } else {
        toast('Couldn’t pick a runner just now. Try again in a moment.', '⚠️');
      }
    } catch (e) {
      toast(dispatchMessage(e), '⚠️');
    } finally {
      setBusy(null);
    }
  };

  const toggleFavourite = async (runnerId: string, on: boolean) => {
    if (!userId) return;
    setFavourites((f) => ({ ...f, [runnerId]: on }));
    try {
      await dispatchApi.favourite(userId, runnerId, on);
    } catch (e) {
      setFavourites((f) => ({ ...f, [runnerId]: !on }));
      toast(dispatchMessage(e), '⚠️');
    }
  };

  const pickButton = (
    <Button title="Pick for me" size="sm" variant="secondary" full={!isDesktop} icon="sparkles-outline" loading={busy === 'auto'} disabled={!!busy} onPress={() => void pickForMe()} />
  );

  return (
    <Card style={{ gap: 12 }}>
      <View style={styles.between}>
        <View style={{ flex: 1 }}>
          <Text variant="h3">Choose your runner</Text>
          <View style={styles.dotRow}>
            <PulseDot color={t.success} size={7} />
            <Text variant="small" color="textMuted" style={{ flex: 1 }}>
              {offers.length
                ? `${offers.length} nearby runner${offers.length === 1 ? '' : 's'} want this delivery`
                : 'Waiting for runners near you to offer…'}
              {food ? ' · Trusted and above only' : ''}
            </Text>
          </View>
        </View>
        {isDesktop && pickButton}
      </View>
      {offers.map((r, i) => {
        const fav = isFavourite(r.id, r.favourite);
        const chooseButton = (
          <Button
            title="Choose"
            size="sm"
            variant={i === 0 ? 'brand' : 'inverse'}
            full={!isDesktop}
            loading={busy === r.id}
            disabled={!!busy}
            onPress={() => void choose(r.id, r.name)}
          />
        );
        return (
          <Animated.View
            key={r.id}
            entering={FadeInDown.duration(220)}
            layout={LinearTransition.duration(220)}
            style={[styles.offer, { borderColor: i === 0 ? t.primary : t.border, backgroundColor: i === 0 ? t.primarySoft : t.surface }]}>
            <View style={styles.offerRow}>
              <RunnerAvatar runner={r} size={46} />
              <View style={{ flex: 1, gap: 3 }}>
                <View style={styles.inline}>
                  <Text variant="bodyStrong">{r.name}</Text>
                  <RunnerBadge tier={r.tier} />
                </View>
                <RunnerStats runner={r} />
                <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
                  {r.detail}
                  {i === 0 ? ' · best match' : ''}
                </Text>
              </View>
              <Tap onPress={() => void toggleFavourite(r.id, !fav)} accessibilityLabel={fav ? `Unfavourite ${r.name}` : `Favourite ${r.name}`} hitSlop={8}>
                <Icon name={fav ? 'heart' : 'heart-outline'} size={20} color={fav ? 'danger' : 'textFaint'} />
              </Tap>
              {isDesktop && chooseButton}
            </View>
            {!isDesktop && chooseButton}
          </Animated.View>
        );
      })}
      {!isDesktop && pickButton}
      <Text variant="small" color="textMuted" center>
        {left != null
          ? `No choice in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}? We’ll pick the best runner for you.`
          : `Once runners offer, you have ${data?.chooseSeconds ?? 60} seconds to choose before we pick the best one.`}{' '}
        Favourites get your next job first.
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  dotRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  offer: { gap: 10, padding: 12, borderRadius: radius.xl, borderWidth: 1.5 },
  offerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
