import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BarChart } from '@/components/business/ui';
import { RunnerBadge } from '@/components/runners/runner-ui';
import { ThemeButton } from '@/components/theme-menu';
import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { CircleButton } from '@/components/ui/layout';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Stripes } from '@/components/ui/stripes';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { BADGES, TIER_ORDER, type BadgeTier } from '@/data/runners';
import { useLayout } from '@/hooks/use-layout';
import { clockTime, naira } from '@/lib/format';
import { useSession } from '@/store/session';
import { brandGlow, fonts, inkGlow, palette, radius, type GradientName } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * The runner app's cards, shared by the prototype (app/runner.tsx, store/runner) and the live
 * runner app (components/runners/runner-live): they only draw what they're given.
 */

/** Name, badge, the online switch and log out. Phones: name and log-out on one row, the switch underneath. */
export function RunnerHeader({
  name,
  tier,
  online,
  onOnlineChange,
  disabled,
  offline,
}: {
  name: string;
  tier: BadgeTier;
  online: boolean;
  onOnlineChange: (next: boolean) => void;
  disabled?: boolean;
  /** What the switch says while offline, when it isn't the usual (paused, being verified). */
  offline?: { desktop: string; phone: string };
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const signOut = useSession((s) => s.signOut);

  const onlineSwitch = (
    <View style={[styles.onlinePill, { backgroundColor: online ? t.successSoft : t.surfaceAlt }, !isDesktop && styles.onlineRow]}>
      {online ? <PulseDot color={t.success} size={8} /> : <View style={[styles.dot, { backgroundColor: t.textFaint }]} />}
      <Text variant="smallStrong" style={[{ color: online ? t.success : t.textMuted }, !isDesktop && { flex: 1 }]}>
        {online
          ? isDesktop
            ? 'Online'
            : 'Online — jobs near you will ring'
          : isDesktop
            ? (offline?.desktop ?? 'Offline')
            : (offline?.phone ?? 'Offline — go online to get jobs')}
      </Text>
      <Toggle value={online} onColor={t.success} disabled={disabled} onValueChange={onOnlineChange} />
    </View>
  );
  const logOut = () => {
    signOut('runner');
    router.replace('/welcome');
  };

  return (
    <View style={[styles.header, { paddingTop: isDesktop ? 14 : insets.top + 10, borderBottomColor: t.border, backgroundColor: t.surface }]}>
      <View style={styles.inline}>
        <View style={[styles.inline, { flex: 1, minWidth: 0 }]}>
          <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.logo}>
            <Icon name="bicycle" size={18} tint="#fff" />
          </LinearGradient>
          <View style={{ flexShrink: 1 }}>
            <Text variant="caption" color="primary">
              Campus Runner
            </Text>
            <View style={[styles.inline, { gap: 8 }]}>
              <Text variant="h3" numberOfLines={1}>
                {name}
              </Text>
              <RunnerBadge tier={tier} />
            </View>
          </View>
        </View>
        {isDesktop && onlineSwitch}
        <ThemeButton />
        {isDesktop ? (
          <Button title="Log out" icon="log-out-outline" size="sm" variant="ghost" onPress={logOut} />
        ) : (
          <CircleButton icon="log-out-outline" label="Log out" onPress={logOut} />
        )}
      </View>
      {!isDesktop && onlineSwitch}
    </View>
  );
}

/** Desktop: jobs on the left, wallet and level on the right. Phones: one column, the wallet first. */
export function RunnerLayout({ header, main, wallet, compactWallet, level, history }: { header: ReactNode; main: ReactNode; wallet: ReactNode; compactWallet: ReactNode; level: ReactNode; history: ReactNode }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      {header}
      <ScrollView contentContainerStyle={[styles.scroll, isDesktop && styles.scrollDesk]}>
        {isDesktop ? (
          <View style={styles.cols}>
            <View style={{ flex: 1.3 }}>{main}</View>
            <View style={{ flex: 1 }}>
              <View style={{ gap: 18 }}>
                {wallet}
                {level}
                {history}
              </View>
            </View>
          </View>
        ) : (
          <View style={{ gap: 18 }}>
            {compactWallet}
            {main}
            {level}
            {history}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

/** One open job: store → drop spot, what it pays, and the button to offer or take it. */
export function RunnerJobRow({
  index,
  emoji,
  gradient,
  title,
  detail,
  pay,
  offered,
  offeredText,
  food,
  buttonTitle,
  disabled,
  onPress,
  extra,
}: {
  index: number;
  emoji: string;
  gradient: GradientName;
  title: ReactNode;
  detail: ReactNode;
  pay: number;
  offered: boolean;
  offeredText: string;
  food: boolean;
  buttonTitle: string;
  disabled: boolean;
  onPress: () => void;
  /** Under the button (live: "Not for me", "Withdraw"). */
  extra?: ReactNode;
}) {
  const t = useTheme();
  return (
    <Animated.View
      entering={FadeInDown.delay(index * 50).duration(220)}
      layout={LinearTransition}
      style={[styles.job, { backgroundColor: offered ? t.primarySoft : t.surface, borderColor: offered ? t.primary : t.border }]}>
      <ArtTile emoji={emoji} gradient={gradient} size={48} radius={14} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {detail}
        </Text>
        {offered ? (
          <View style={[styles.inline, { gap: 6 }]}>
            <PulseDot color={t.primary} size={7} />
            <Text variant="smallStrong" color="primary">
              {offeredText}
            </Text>
          </View>
        ) : food ? (
          <View style={[styles.inline, { gap: 4 }]}>
            <Icon name="shield-checkmark" size={12} color="trust" />
            <Text variant="small" color="trust" style={{ fontSize: 12 }}>
              Food & drink · Trusted+ only
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text variant="price" style={{ color: t.success }}>
          {naira(pay)}
        </Text>
        <Button title={buttonTitle} size="sm" variant={offered ? 'secondary' : 'brand'} disabled={disabled} onPress={onPress} />
        {extra}
      </View>
    </Animated.View>
  );
}

/** Badge, the share it keeps, and what it takes to reach the next one. */
export function RunnerLevel({ tier, drops, rating }: { tier: BadgeTier; drops: number; rating: number }) {
  const t = useTheme();
  const badge = BADGES[tier];
  const next = TIER_ORDER[TIER_ORDER.indexOf(tier) + 1];
  const goal = next ? BADGES[next] : undefined;
  const progress = goal ? Math.min(1, drops / goal.minDrops) : 1;

  return (
    <View style={[styles.level, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.between}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="caption" color="textMuted">
            Your level
          </Text>
          <View style={[styles.inline, { gap: 8 }]}>
            <Text style={{ fontSize: 26 }}>{badge.emoji}</Text>
            <Text variant="h2">{badge.label}</Text>
          </View>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 26, color: t.success }}>{Math.round(badge.share * 100)}%</Text>
          <Text variant="small" color="textMuted">
            of each fee is yours
          </Text>
        </View>
      </View>
      {goal && next && (
        <View style={{ gap: 6 }}>
          <View style={styles.between}>
            <Text variant="smallStrong">
              Next: {goal.emoji} {goal.label}
            </Text>
            <Text variant="small" color="textMuted">
              {drops} / {goal.minDrops} drops
            </Text>
          </View>
          <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
            <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
          <Text variant="small" color="textMuted">
            Keep ★ {goal.minRating.toFixed(1)}+ (you’re at {rating.toFixed(2)}) and a clean record. {goal.perk}.
          </Text>
        </View>
      )}
      <View style={[styles.note, { backgroundColor: t.trustSoft, alignItems: 'center' }]}>
        <Icon name="shield-checkmark" size={16} color="trust" />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          A broken-seal report pauses your account while we check it. A confirmed one sends you back to New.
        </Text>
      </View>
    </View>
  );
}

/** The wallet: balance, today's earnings, withdraw, and (desktop) the last 7 days. */
export function RunnerWallet({
  compact,
  balance,
  today,
  drops,
  week,
  initials,
  photo,
  withdrawing,
  onWithdraw,
  children,
}: {
  compact?: boolean;
  balance: number;
  today: number;
  drops: number;
  /** Earnings per day, oldest first, ending today. */
  week: number[];
  initials: string;
  photo?: string;
  withdrawing: boolean;
  onWithdraw: () => void;
  /** Rendered under the button (the bank account sheet). */
  children?: ReactNode;
}) {
  const t = useTheme();
  const data = week.map((value, i) => ({ label: ['', '', '', '', '', '', 'Today'][i] || `-${6 - i}d`, value }));

  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.wallet}>
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 220, height: 220, right: -80, top: -100, opacity: 0.4 }]} />
      <Stripes color="rgba(255,255,255,0.04)" />
      <View style={styles.between}>
        <View style={{ gap: 2 }}>
          <Text variant="caption" style={{ color: palette.volt }}>
            Wallet
          </Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 40, lineHeight: 44, color: '#fff' }}>{naira(balance)}</Text>
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)' }}>
            Today: {naira(today)} from {drops} drop{drops === 1 ? '' : 's'}
          </Text>
        </View>
        <Avatar initials={initials} photo={photo} size={48} gradient="coral" ring />
      </View>
      <Button
        title={balance > 0 ? `Withdraw ${naira(balance)}` : 'Nothing to withdraw yet'}
        icon="flash"
        variant="accent"
        full
        disabled={balance <= 0}
        loading={withdrawing}
        onPress={onWithdraw}
      />
      {children}
      {!compact && (
        <View style={{ backgroundColor: t.surface, borderRadius: radius.lg, padding: 12 }}>
          <Text variant="smallStrong" style={{ marginBottom: 6 }}>
            Last 7 days
          </Text>
          <BarChart data={data} height={120} format={(n) => naira(n)} />
        </View>
      )}
    </LinearGradient>
  );
}

export type RunnerHistoryEntry = { id: string; kind: 'drop' | 'no_show' | 'withdrawal' | 'refused'; title: string; amount: number; at: number };

const KIND: Record<RunnerHistoryEntry['kind'], { icon: 'arrow-up' | 'time' | 'checkmark' | 'close'; tone: 'textMuted' | 'warning' | 'success' | 'danger' }> = {
  withdrawal: { icon: 'arrow-up', tone: 'textMuted' },
  no_show: { icon: 'time', tone: 'warning' },
  drop: { icon: 'checkmark', tone: 'success' },
  refused: { icon: 'close', tone: 'danger' },
};

/** Earnings and withdrawals, newest first. */
export function RunnerHistory({ title = 'Today', entries, when = clockTime, empty }: { title?: string; entries: RunnerHistoryEntry[]; when?: (at: number) => string; empty?: string }) {
  const t = useTheme();
  const soft = { withdrawal: t.surfaceAlt, no_show: t.warningSoft, drop: t.successSoft, refused: t.dangerSoft };
  return (
    <View style={{ gap: 10 }}>
      <Text variant="h2">{title}</Text>
      <View style={[styles.historyCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {entries.length === 0 && empty ? (
          <Text variant="small" color="textMuted" style={{ padding: 14 }}>
            {empty}
          </Text>
        ) : null}
        {entries.map((h, i) => (
          <Animated.View key={h.id} entering={FadeIn.duration(250)} style={[styles.historyRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
            <View style={[styles.historyIcon, { backgroundColor: soft[h.kind] }]}>
              <Icon name={KIND[h.kind].icon} size={16} color={KIND[h.kind].tone} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="smallStrong" numberOfLines={1}>
                {h.title}
              </Text>
              <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
                {when(h.at)}
              </Text>
            </View>
            {h.kind === 'refused' ? (
              <Text variant="price" style={{ color: t.textMuted }}>
                {naira(0)}
              </Text>
            ) : (
              <Text variant="price" style={{ color: h.amount < 0 ? t.textMuted : t.success }}>
                {h.amount < 0 ? `−${naira(-h.amount)}` : `+${naira(h.amount)}`}
              </Text>
            )}
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

export const runnerStyles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  active: { borderRadius: radius.xxl, borderWidth: 2, padding: 18, gap: 14 },
  tripMap: { borderRadius: radius.lg, overflow: 'hidden' },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  waitScan: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed' },
  empty: { alignItems: 'center', gap: 6, padding: 28, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
});

const styles = StyleSheet.create({
  ...runnerStyles,
  header: { gap: 10, paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  logo: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  onlinePill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 6, height: 42, borderRadius: radius.pill },
  onlineRow: { paddingLeft: 14 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  scroll: { padding: 16, paddingBottom: 48 },
  scrollDesk: { paddingHorizontal: 32, paddingTop: 28, width: '100%', maxWidth: 1180, alignSelf: 'center' },
  cols: { flexDirection: 'row', gap: 28, alignItems: 'flex-start' },
  level: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 18, gap: 14 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  job: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  wallet: { borderRadius: radius.xxl, padding: 20, gap: 14, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  historyCard: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  historyIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
