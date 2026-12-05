import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemeButton } from '@/components/theme-menu';
import { BarChart } from '@/components/business/ui';
import { CampusMap } from '@/components/campus-map';
import { CodeInput } from '@/components/onboarding/code-input';
import { PayoutAccountSheet } from '@/components/pay/payout-account-sheet';
import { RunnerBadge } from '@/components/runners/runner-ui';
import { ScanSheet } from '@/components/scan/scan-sheet';
import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { CircleButton } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Toggle } from '@/components/ui/toggle';
import { placeById, spotById } from '@/data/campus';
import { BADGES, TIER_ORDER } from '@/data/runners';
import { rider } from '@/data/user';
import { vendorById } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { isLive } from '@/lib/backend/config';
import { clockTime, naira } from '@/lib/format';
import { isLivePayments, messageOf, PaymentError } from '@/lib/payments';
import { withdraw as liveWithdraw } from '@/lib/payments/payouts';
import { RUNNER_NO_SHOW_FEE } from '@/lib/pricing';
import { walkLabel, walkRoute } from '@/lib/walk';
import { myPay, runnerProfile, runnerTier, useRunner, type RunnerJob } from '@/store/runner';
import { useSession } from '@/store/session';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** The real wait is 10 minutes; the prototype runs it at one second per minute. */
const NO_SHOW_MINUTES = 10;

export default function RunnerPortal() {
  const signedIn = useSession((s) => s.runner);
  if ((Platform.OS === 'web' || isLive) && !signedIn) return <Redirect href={{ pathname: '/login', params: { portal: 'runner' } }} />;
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

  const onlineSwitch = (
    <View style={[styles.onlinePill, { backgroundColor: online ? t.successSoft : t.surfaceAlt }, !isDesktop && styles.onlineRow]}>
      {online ? <PulseDot color={t.success} size={8} /> : <View style={[styles.dot, { backgroundColor: t.textFaint }]} />}
      <Text variant="smallStrong" style={[{ color: online ? t.success : t.textMuted }, !isDesktop && { flex: 1 }]}>
        {online ? (isDesktop ? 'Online' : 'Online — jobs near you will ring') : isDesktop ? 'Offline' : 'Offline — go online to get jobs'}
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
  );
  const logOut = () => {
    signOut('runner');
    router.replace('/welcome');
  };

  // Phones: name and log-out on one row, the online switch full width underneath.
  const header = (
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
                {rider.name}
              </Text>
              <RunnerBadge tier={runnerTier} />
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

  const main = (
    <View style={{ gap: 18 }}>
      {active ? <ActiveJob /> : null}
      <Jobs />
    </View>
  );
  const side = (
    <View style={{ gap: 18 }}>
      <Wallet />
      <Level />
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
            <Level />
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
  const sealConfirmed = useRunner((s) => s.sealConfirmed);
  const deliver = useRunner((s) => s.deliver);
  const startWaiting = useRunner((s) => s.startWaiting);
  const noShow = useRunner((s) => s.noShow);
  const [scanning, setScanning] = useState(false);
  const [byCode, setByCode] = useState(false);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(false);
  const [tick, setTick] = useState(0);
  const waitingSince = active?.waitingSince;
  const jobId = active?.job.id;

  // The student (or "Pick for me") just chose this runner.
  useEffect(() => {
    const job = useRunner.getState().active?.job;
    if (!job) return;
    toast(`${job.student.split(' ')[0]} chose you — pick it up at ${vendorById(job.vendorId)?.name ?? 'the vendor'}`, '🙌🏾');
  }, [jobId]);

  // Count the no-show wait (sped up: a second per minute).
  useEffect(() => {
    if (!waitingSince) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [waitingSince]);

  // The job can finish (seal confirmed, no-show) a moment before the parent removes this card.
  if (!active) return null;
  const { job, stage } = active;
  const vendor = vendorById(job.vendorId);
  // The delivery leg on the campus map: store → drop spot, along the paths.
  const spot = spotById(job.dropSpotId);
  const store = vendor ? placeById(vendor.placeId) : undefined;
  const drop = spot ? placeById(spot.placeId) : undefined;
  const trip = store && drop && store.id !== drop.id ? walkRoute(store.id, drop.id) : undefined;
  const pay = myPay(job.fee);
  const waited = waitingSince ? Math.min(NO_SHOW_MINUTES, tick) : 0;
  const first = job.student.split(' ')[0];
  const paid = (how: string) => toast(`${how} — ${naira(pay)} is in your wallet. ${vendor?.name ?? 'The vendor'} was paid too.`, '💸');

  const enter = (value: string) => {
    setWrong(false);
    setCode(value);
    if (value.length < 4) return;
    if (deliver(value)) {
      paid('Code confirmed');
    } else {
      setWrong(true);
      setCode('');
    }
  };

  return (
    <Animated.View entering={FadeInDown.duration(220)} layout={LinearTransition} style={[styles.active, { backgroundColor: t.surface, borderColor: t.primary }]}>
      <View style={styles.between}>
        <Badge label={stage === 'to_pickup' ? 'Step 1 · Pick up' : 'Step 2 · Deliver'} tone="primary" icon={stage === 'to_pickup' ? 'storefront' : 'navigate'} />
        <Text variant="smallStrong" color="success">
          You earn {naira(pay)}
        </Text>
      </View>

      {trip && store && drop && (
        <View style={{ gap: 8 }}>
          <View style={styles.tripMap}>
            <CampusMap
              route={trip}
              from={store}
              to={drop}
              aspectRatio={1.7}
              label={`Map: ${vendor?.name ?? store.name} to ${job.drop}, about ${trip.minutes} minutes on foot`}
            />
          </View>
          <View style={styles.inline}>
            <Icon name="walk" size={16} color="primary" />
            <Text variant="smallStrong">{walkLabel(trip)}</Text>
            <Text variant="small" color="textMuted" style={{ flex: 1 }} numberOfLines={1}>
              {stage === 'to_pickup' ? `once you have the bag` : `to ${job.drop}`}
            </Text>
          </View>
        </View>
      )}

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
              Tell the counter it’s order <Text variant="smallStrong">{job.id}</Text>. The bag must be closed with seal <Text variant="smallStrong">{job.seal}</Text> — scan it
              before you leave. That logs the bag to you; the vendor doesn’t need any code.
            </Text>
          </View>
          <Button title="Scan the seal" variant="brand" size="lg" full icon="scan" onPress={() => setScanning(true)} />
          <Button
            title="Seal missing or broken? Don’t take it"
            icon="alert-circle-outline"
            variant="ghost"
            size="sm"
            style={{ alignSelf: 'center' }}
            onPress={() => toast(`We’ve asked ${vendor?.name ?? 'the vendor'} to re-seal it. Wait for a fresh seal`, '🛡️')}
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
          <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
            <Icon name="shield-checkmark" size={18} color="trust" />
            <Text variant="small" style={{ flex: 1 }}>
              Hand {first} the bag. They check seal {job.seal} is unbroken and scan it. That pays you and {vendor?.name ?? 'the vendor'} at the same moment.
            </Text>
          </View>
          {byCode ? (
            <>
              <CodeInput value={code} onChange={enter} length={4} error={wrong} />
              {wrong && (
                <Text variant="smallStrong" color="danger">
                  That’s not their code. Ask them to read it from their order screen.
                </Text>
              )}
              <Tap onPress={() => enter(job.code)} style={[styles.demo, { backgroundColor: t.primarySoft }]}>
                <Text variant="small" color="primary">
                  Prototype: {first}’s code is {job.code} — tap to fill
                </Text>
              </Tap>
            </>
          ) : (
            <>
              <View style={[styles.waitScan, { borderColor: t.border }]}>
                <PulseDot color={t.primary} size={8} />
                <Text variant="bodyStrong" style={{ flex: 1 }}>
                  Waiting for {first} to scan the seal…
                </Text>
              </View>
              <Button
                title={`Prototype: ${first} scans the seal`}
                icon="scan"
                variant="secondary"
                full
                onPress={() => {
                  sealConfirmed();
                  paid(`${first} confirmed the seal`);
                }}
              />
              <Tap onPress={() => setByCode(true)} style={{ alignSelf: 'center' }}>
                <Text variant="smallStrong" color="primary">
                  {first}’s phone can’t scan? Enter their 4-digit code
                </Text>
              </Tap>
            </>
          )}
          {waitingSince ? (
            <View style={[styles.note, { backgroundColor: t.warningSoft }]}>
              <Icon name="time" size={18} color="warning" />
              <View style={{ flex: 1, gap: 8 }}>
                <Text variant="small" style={{ color: t.warning }}>
                  {waited < NO_SHOW_MINUTES
                    ? `We’ve messaged and called ${first}. ${NO_SHOW_MINUTES - waited} min left before you can mark a no-show (sped up for the demo).`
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
      {scanning && (
        <ScanSheet
          title="Scan the seal"
          hint={`Scan the QR on the seal sticker before you leave ${vendor?.name ?? 'the counter'}. It should read ${job.seal}.`}
          expected={job.seal}
          onClose={() => setScanning(false)}
          onScanned={() => {
            setScanning(false);
            pickedUp();
            toast(`Seal ${job.seal} is logged to you. Head to ${job.drop}, ${job.dropDetail}`, '🛵');
          }}
        />
      )}
    </Animated.View>
  );
}

function Jobs() {
  const t = useTheme();
  const online = useRunner((s) => s.online);
  const available = useRunner((s) => s.available);
  const busy = useRunner((s) => !!s.active);
  const offered = useRunner((s) => s.offered);
  const offer = useRunner((s) => s.offer);

  return (
    <View style={{ gap: 10 }}>
      <View style={styles.between}>
        <Text variant="h2">Jobs near you</Text>
        {online && <Badge label={`${available.length} open`} tone="success" icon="radio-button-on" />}
      </View>
      {online && (
        <Text variant="small" color="textMuted">
          Offer to take a job. The student picks from the runners who offer, or we pick the best match for them. Food and drinks need Trusted or above.
        </Text>
      )}
      {!online ? (
        <View style={[styles.empty, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Text style={{ fontSize: 34 }}>🌙</Text>
          <Text variant="bodyStrong">You’re offline</Text>
          <Text variant="small" color="textMuted" center>
            Go online when you’re free between lectures — jobs near your zones will ring.
          </Text>
        </View>
      ) : (
        available.map((job, i) => (
          <JobRow key={job.id} job={job} index={i} offered={offered === job.id} disabled={busy || (!!offered && offered !== job.id)} onOffer={() => offer(job.id)} />
        ))
      )}
      {online && busy && (
        <Text variant="small" color="textFaint">
          Finish your current drop to take the next job.
        </Text>
      )}
    </View>
  );
}

function JobRow({ job, index, offered, disabled, onOffer }: { job: RunnerJob; index: number; offered: boolean; disabled: boolean; onOffer: () => void }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const vendor = vendorById(job.vendorId);
  const first = job.student.split(' ')[0];
  return (
    <Animated.View
      entering={FadeInDown.delay(index * 50).duration(220)}
      layout={LinearTransition}
      style={[styles.job, { backgroundColor: offered ? t.primarySoft : t.surface, borderColor: offered ? t.primary : t.border }]}>
      <ArtTile emoji={vendor?.emoji ?? '🛍️'} gradient={vendor?.gradient ?? 'ember'} size={48} radius={14} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {vendor?.name} → {job.drop}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {job.distanceM} m · {job.items} item{job.items > 1 ? 's' : ''} · {job.dropDetail}
        </Text>
        {offered ? (
          <View style={[styles.inline, { gap: 6 }]}>
            <PulseDot color={t.primary} size={7} />
            <Text variant="smallStrong" color="primary">
              Offer sent — {first} is choosing a runner…
            </Text>
          </View>
        ) : job.food ? (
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
          {naira(myPay(job.fee))}
        </Text>
        <Button
          title={offered ? 'Offered' : isDesktop ? 'Offer to deliver' : 'Offer'}
          size="sm"
          variant={offered ? 'secondary' : 'brand'}
          disabled={disabled || offered}
          onPress={() => {
            onOffer();
            toast(`Offer sent for ${job.id} — ${first} sees your photo, rating and badge`, '🙋🏾');
          }}
        />
      </View>
    </Animated.View>
  );
}

/** Badge, the share it keeps, and what it takes to reach the next one. */
function Level() {
  const t = useTheme();
  const badge = BADGES[runnerTier];
  const next = TIER_ORDER[TIER_ORDER.indexOf(runnerTier) + 1];
  const goal = next ? BADGES[next] : undefined;
  const progress = goal ? Math.min(1, runnerProfile.drops / goal.minDrops) : 1;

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
              {runnerProfile.drops} / {goal.minDrops} drops
            </Text>
          </View>
          <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
            <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
          <Text variant="small" color="textMuted">
            Keep ★ {goal.minRating.toFixed(1)}+ (you’re at {runnerProfile.rating.toFixed(2)}) and a clean record. {goal.perk}.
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


function Wallet({ compact }: { compact?: boolean }) {
  const t = useTheme();
  const wallet = useRunner((s) => s.wallet);
  const history = useRunner((s) => s.history);
  const withdraw = useRunner((s) => s.withdraw);
  const [withdrawing, setWithdrawing] = useState(false);
  const [addingBank, setAddingBank] = useState(false);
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
        loading={withdrawing}
        onPress={async () => {
          if (!isLivePayments) {
            const amount = withdraw();
            toast(`${naira(amount)} sent to your bank — usually arrives in minutes`, '🏦');
            return;
          }
          // Live: Campus Hub sends what the server says is available, as a Paystack transfer.
          setWithdrawing(true);
          try {
            const res = await liveWithdraw({ partyType: 'runner' });
            withdraw();
            toast(
              res.status === 'requested'
                ? `${naira(res.amountKobo / 100)} goes out once your new account’s 24-hour wait ends`
                : `${naira(res.amountKobo / 100)} sent to your bank — usually arrives in minutes`,
              '🏦',
            );
          } catch (e) {
            if (e instanceof PaymentError && e.code === 'add_a_verified_payout_account_first') setAddingBank(true);
            toast(messageOf(e), '⚠️');
          } finally {
            setWithdrawing(false);
          }
        }}
      />
      {addingBank && <PayoutAccountSheet party={{ partyType: 'runner' }} onClose={() => setAddingBank(false)} />}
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
  header: { gap: 10, paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  logo: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  onlinePill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 6, height: 42, borderRadius: radius.pill },
  onlineRow: { paddingLeft: 14 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  scroll: { padding: 16, paddingBottom: 48 },
  scrollDesk: { paddingHorizontal: 32, paddingTop: 28, width: '100%', maxWidth: 1180, alignSelf: 'center' },
  cols: { flexDirection: 'row', gap: 28, alignItems: 'flex-start' },
  active: { borderRadius: radius.xxl, borderWidth: 2, padding: 18, gap: 14 },
  tripMap: { borderRadius: radius.lg, overflow: 'hidden' },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  demo: { padding: 12, borderRadius: radius.lg },
  waitScan: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed' },
  level: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 18, gap: 14 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  empty: { alignItems: 'center', gap: 6, padding: 28, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  job: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  wallet: { borderRadius: radius.xxl, padding: 20, gap: 14, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  historyCard: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  historyIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
