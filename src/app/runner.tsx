import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BarChart } from '@/components/business/ui';
import { CodeInput } from '@/components/onboarding/code-input';
import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Toggle } from '@/components/ui/toggle';
import { rider } from '@/data/user';
import { vendorById } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { clockTime, naira } from '@/lib/format';
import { RUNNER_NO_SHOW_FEE, runnerPay } from '@/lib/pricing';
import { useRunner, type RunnerJob } from '@/store/runner';
import { useSession } from '@/store/session';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** The real wait is 10 minutes; the prototype runs it at one second per minute. */
const NO_SHOW_MINUTES = 10;

export default function RunnerPortal() {
  const signedIn = useSession((s) => s.runner);
  if (Platform.OS === 'web' && !signedIn) return <Redirect href={{ pathname: '/login', params: { portal: 'runner' } }} />;
  return <RunnerHome />;
}

function RunnerHome() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const online = useRunner((s) => s.online);
  const setOnline = useRunner((s) => s.setOnline);
  const active = useRunner((s) => s.active);
  const signOut = useSession((s) => s.signOut);

  const header = (
    <View style={[styles.header, { paddingTop: isDesktop ? 14 : insets.top + 10, borderBottomColor: t.border, backgroundColor: t.surface }]}>
      <View style={[styles.inline, { flex: 1 }]}>
        <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.logo}>
          <Icon name="bicycle" size={18} tint="#fff" />
        </LinearGradient>
        <View>
          <Text variant="caption" color="primary">
            Campus Runner
          </Text>
          <Text variant="h3">{rider.name}</Text>
        </View>
      </View>
      <View style={[styles.onlinePill, { backgroundColor: online ? t.successSoft : t.surfaceAlt }]}>
        {online ? <PulseDot color={t.success} size={8} /> : <View style={[styles.dot, { backgroundColor: t.textFaint }]} />}
        <Text variant="smallStrong" style={{ color: online ? t.success : t.textMuted }}>
          {online ? 'Online' : 'Offline'}
        </Text>
        <Toggle
          value={online}
          onColor={t.success}
          onValueChange={(next) => {
            if (!next && active) {
              toast('Finish your current drop before going offline', '🛵');
              return;
            }
            setOnline(next);
            toast(next ? 'You’re online — jobs near you will ring' : 'You’re offline — no new jobs will come in', next ? '🟢' : '🌙');
          }}
        />
      </View>
      <Button
        title="Log out"
        icon="log-out-outline"
        size="sm"
        variant="ghost"
        onPress={() => {
          signOut('runner');
          router.replace('/welcome');
        }}
      />
    </View>
  );

  const main = (
    <View style={{ gap: 18 }}>
      {active ? <ActiveJob /> : null}
      <Jobs />
    </View>
  );
  const side = (
    <View style={{ gap: 18 }}>
      <Wallet />
      <History />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      {header}
      <ScrollView contentContainerStyle={[styles.scroll, isDesktop && styles.scrollDesk]}>
        {isDesktop ? (
          <View style={styles.cols}>
            <View style={{ flex: 1.3 }}>{main}</View>
            <View style={{ flex: 1 }}>{side}</View>
          </View>
        ) : (
          <View style={{ gap: 18 }}>
            <Wallet compact />
            {main}
            <History />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function ActiveJob() {
  const t = useTheme();
  const active = useRunner((s) => s.active);
  const pickedUp = useRunner((s) => s.pickedUp);
  const deliver = useRunner((s) => s.deliver);
  const startWaiting = useRunner((s) => s.startWaiting);
  const noShow = useRunner((s) => s.noShow);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(false);
  const [tick, setTick] = useState(0);
  const waitingSince = active?.waitingSince;

  // Count the no-show wait (sped up: a second per minute).
  useEffect(() => {
    if (!waitingSince) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [waitingSince]);

  // The job can finish (code accepted, no-show) a moment before the parent removes this card.
  if (!active) return null;
  const { job, stage } = active;
  const vendor = vendorById(job.vendorId);
  const pay = runnerPay(job.fee);
  const waited = waitingSince ? Math.min(NO_SHOW_MINUTES, tick) : 0;

  const enter = (value: string) => {
    setWrong(false);
    setCode(value);
    if (value.length < 4) return;
    if (deliver(value)) {
      toast(`Code confirmed — ${naira(pay)} is in your wallet. ${vendor?.name ?? 'The vendor'} was paid too.`, '💸');
    } else {
      setWrong(true);
      setCode('');
    }
  };

  return (
    <Animated.View entering={FadeInDown.springify().damping(18)} layout={LinearTransition} style={[styles.active, { backgroundColor: t.surface, borderColor: t.primary }]}>
      <View style={styles.between}>
        <Badge label={stage === 'to_pickup' ? 'Step 1 · Pick up' : 'Step 2 · Deliver'} tone="primary" icon={stage === 'to_pickup' ? 'storefront' : 'navigate'} />
        <Text variant="smallStrong" color="success">
          You earn {naira(pay)}
        </Text>
      </View>

      {stage === 'to_pickup' ? (
        <>
          <View style={styles.inline}>
            {vendor ? (
              <Photo id={vendor.cover} requestWidth={120} requestHeight={120} width={56} height={56} radius={16} fallbackEmoji={vendor.emoji} fallbackGradient={vendor.gradient} />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text variant="h3">{vendor?.name}</Text>
              <Text variant="small" color="textMuted">
                {vendor?.location} · {job.items} item{job.items > 1 ? 's' : ''}
              </Text>
            </View>
          </View>
          <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
            <Icon name="receipt-outline" size={18} color="textMuted" />
            <Text variant="small" color="textMuted" style={{ flex: 1 }}>
              Tell the counter it’s order <Text variant="smallStrong">{job.id}</Text>. Take the sealed bag — the vendor doesn’t need any code from you.
            </Text>
          </View>
          <Button
            title="I have the sealed bag"
            variant="brand"
            size="lg"
            full
            icon="bag-check"
            onPress={() => {
              pickedUp();
              toast(`Head to ${job.drop}, ${job.dropDetail}`, '🛵');
            }}
          />
        </>
      ) : (
        <>
          <View style={styles.inline}>
            <ArtTile emoji="🏠" gradient="flame" size={56} radius={16} />
            <View style={{ flex: 1 }}>
              <Text variant="h3">
                {job.drop} · {job.dropDetail}
              </Text>
              <Text variant="small" color="textMuted">
                For {job.student} · about {job.distanceM} m from {vendor?.location}
              </Text>
            </View>
          </View>
          <View style={[styles.note, { backgroundColor: t.successSoft }]}>
            <Icon name="shield-checkmark" size={18} color="success" />
            <Text variant="small" style={{ flex: 1, color: t.success }}>
              Hand over the bag first, then ask {job.student.split(' ')[0]} for their 4-digit code. Entering it pays you and {vendor?.name ?? 'the vendor'} at the same moment.
            </Text>
          </View>
          <CodeInput value={code} onChange={enter} length={4} error={wrong} />
          {wrong && (
            <Text variant="smallStrong" color="danger">
              That’s not their code. Ask them to read it from their order screen.
            </Text>
          )}
          <Tap onPress={() => enter(job.code)} style={[styles.demo, { backgroundColor: t.primarySoft }]}>
            <Text variant="small" color="primary">
              Prototype: {job.student.split(' ')[0]}’s code is {job.code} — tap to fill
            </Text>
          </Tap>
          {waitingSince ? (
            <View style={[styles.note, { backgroundColor: t.warningSoft }]}>
              <Icon name="time" size={18} color="warning" />
              <View style={{ flex: 1, gap: 8 }}>
                <Text variant="small" style={{ color: t.warning }}>
                  {waited < NO_SHOW_MINUTES
                    ? `We’ve messaged and called ${job.student.split(' ')[0]}. ${NO_SHOW_MINUTES - waited} min left before you can mark a no-show (sped up for the demo).`
                    : `10 minutes are up. Mark the no-show, take the bag back to ${vendor?.name ?? 'the vendor'}, and you still get ${naira(RUNNER_NO_SHOW_FEE)}.`}
                </Text>
                <Button
                  title={`Mark no-show · get ${naira(RUNNER_NO_SHOW_FEE)}`}
                  size="sm"
                  variant="secondary"
                  disabled={waited < NO_SHOW_MINUTES}
                  onPress={() => {
                    noShow();
                    toast(`${naira(RUNNER_NO_SHOW_FEE)} added to your wallet — return the bag to ${vendor?.name ?? 'the vendor'}`, '↩️');
                  }}
                />
              </View>
            </View>
          ) : (
            <Button title="Student isn’t here" icon="alert-circle-outline" variant="ghost" size="sm" onPress={startWaiting} />
          )}
        </>
      )}
    </Animated.View>
  );
}

function Jobs() {
  const t = useTheme();
  const online = useRunner((s) => s.online);
  const available = useRunner((s) => s.available);
  const busy = useRunner((s) => !!s.active);
  const accept = useRunner((s) => s.accept);

  return (
    <View style={{ gap: 10 }}>
      <View style={styles.between}>
        <Text variant="h2">Jobs near you</Text>
        {online && <Badge label={`${available.length} open`} tone="success" icon="radio-button-on" />}
      </View>
      {!online ? (
        <View style={[styles.empty, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Text style={{ fontSize: 34 }}>🌙</Text>
          <Text variant="bodyStrong">You’re offline</Text>
          <Text variant="small" color="textMuted" center>
            Go online when you’re free between lectures — jobs near your zones will ring.
          </Text>
        </View>
      ) : (
        available.map((job, i) => <JobRow key={job.id} job={job} index={i} disabled={busy} onAccept={() => accept(job.id)} />)
      )}
      {online && busy && (
        <Text variant="small" color="textFaint">
          Finish your current drop to take the next job.
        </Text>
      )}
    </View>
  );
}

function JobRow({ job, index, disabled, onAccept }: { job: RunnerJob; index: number; disabled: boolean; onAccept: () => void }) {
  const t = useTheme();
  const vendor = vendorById(job.vendorId);
  return (
    <Animated.View entering={FadeInDown.delay(index * 50).springify().damping(18)} layout={LinearTransition} style={[styles.job, { backgroundColor: t.surface, borderColor: t.border }]}>
      <ArtTile emoji={vendor?.emoji ?? '🛍️'} gradient={vendor?.gradient ?? 'ember'} size={48} radius={14} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {vendor?.name} → {job.drop}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {job.distanceM} m · {job.items} item{job.items > 1 ? 's' : ''} · {job.dropDetail}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text variant="price" style={{ color: t.success }}>
          {naira(runnerPay(job.fee))}
        </Text>
        <Button
          title="Accept"
          size="sm"
          variant="brand"
          disabled={disabled}
          onPress={() => {
            onAccept();
            toast(`Accepted ${job.id} — pick it up at ${vendor?.name}`, '🛵');
          }}
        />
      </View>
    </Animated.View>
  );
}

function Wallet({ compact }: { compact?: boolean }) {
  const t = useTheme();
  const wallet = useRunner((s) => s.wallet);
  const history = useRunner((s) => s.history);
  const withdraw = useRunner((s) => s.withdraw);
  const earned = history.filter((h) => h.kind !== 'withdrawal');
  const today = earned.reduce((n, h) => n + h.amount, 0);
  const drops = earned.filter((h) => h.kind === 'drop').length;
  const week = [2900, 3400, 1900, 4100, 2600, 3300, today].map((value, i) => ({ label: ['', '', '', '', '', '', 'Today'][i] || `-${6 - i}d`, value }));

  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.wallet}>
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 220, height: 220, right: -80, top: -100, opacity: 0.4 }]} />
      <Stripes color="rgba(255,255,255,0.04)" />
      <View style={styles.between}>
        <View style={{ gap: 2 }}>
          <Text variant="caption" style={{ color: palette.volt }}>
            Wallet
          </Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 40, lineHeight: 44, color: '#fff' }}>{naira(wallet)}</Text>
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)' }}>
            Today: {naira(today)} from {drops} drop{drops === 1 ? '' : 's'}
          </Text>
        </View>
        <Avatar initials={rider.initials} size={48} gradient="coral" ring />
      </View>
      <Button
        title={wallet > 0 ? `Withdraw ${naira(wallet)}` : 'Nothing to withdraw yet'}
        icon="flash"
        variant="accent"
        full
        disabled={wallet <= 0}
        onPress={() => {
          const amount = withdraw();
          toast(`${naira(amount)} sent to your bank — usually arrives in minutes`, '🏦');
        }}
      />
      {!compact && (
        <View style={{ backgroundColor: t.surface, borderRadius: radius.lg, padding: 12 }}>
          <Text variant="smallStrong" style={{ marginBottom: 6 }}>
            Last 7 days
          </Text>
          <BarChart data={week} height={120} format={(n) => naira(n)} />
        </View>
      )}
    </LinearGradient>
  );
}

function History() {
  const t = useTheme();
  const history = useRunner((s) => s.history);
  return (
    <View style={{ gap: 10 }}>
      <Text variant="h2">Today</Text>
      <View style={[styles.historyCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {history.map((h, i) => (
          <Animated.View key={h.id} entering={FadeIn.duration(250)} style={[styles.historyRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
            <View style={[styles.historyIcon, { backgroundColor: h.kind === 'withdrawal' ? t.surfaceAlt : h.kind === 'no_show' ? t.warningSoft : t.successSoft }]}>
              <Icon
                name={h.kind === 'withdrawal' ? 'arrow-up' : h.kind === 'no_show' ? 'time' : 'checkmark'}
                size={16}
                color={h.kind === 'withdrawal' ? 'textMuted' : h.kind === 'no_show' ? 'warning' : 'success'}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="smallStrong" numberOfLines={1}>
                {h.title}
              </Text>
              <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
                {clockTime(h.at)}
              </Text>
            </View>
            <Text variant="price" style={{ color: h.amount < 0 ? t.textMuted : t.success }}>
              {h.amount < 0 ? `−${naira(-h.amount)}` : `+${naira(h.amount)}`}
            </Text>
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  logo: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  onlinePill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 6, height: 42, borderRadius: radius.pill },
  dot: { width: 8, height: 8, borderRadius: 4 },
  scroll: { padding: 16, paddingBottom: 48 },
  scrollDesk: { paddingHorizontal: 32, paddingTop: 28, width: '100%', maxWidth: 1180, alignSelf: 'center' },
  cols: { flexDirection: 'row', gap: 28, alignItems: 'flex-start' },
  active: { borderRadius: radius.xxl, borderWidth: 2, padding: 18, gap: 14 },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  demo: { padding: 12, borderRadius: radius.lg },
  empty: { alignItems: 'center', gap: 6, padding: 28, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  job: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  wallet: { borderRadius: radius.xxl, padding: 20, gap: 14, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  historyCard: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  historyIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
