import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { CampusMapView } from '@/components/map/campus-map-view';
import { CodeInput } from '@/components/onboarding/code-input';
import { PayoutAccountSheet } from '@/components/pay/payout-account-sheet';
import { RunnerHeader, RunnerHistory, RunnerJobRow, RunnerLayout, RunnerLevel, runnerStyles as styles, RunnerWallet } from '@/components/runners/runner-cards';
import { LiveScanSheet } from '@/components/scan/live-scan-sheet';
import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { places, type Place } from '@/data/campus';
import { useVendor } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { fromServer, zonedDate } from '@/lib/clock';
import { dispatchApi, dispatchMessage, weekTotals, type LiveBoardJob, type LiveJob, type LiveRunnerMe } from '@/lib/dispatch';
import { useShareLocation, type ShareState } from '@/lib/dispatch/location';
import { clockTime, naira, timeAgo } from '@/lib/format';
import { messageOf, PaymentError } from '@/lib/payments';
import { withdraw as liveWithdraw } from '@/lib/payments/payouts';
import { walkLabel, walkRoute } from '@/lib/walk';
import { useCall } from '@/store/calls';
import { useLiveRunner, useLiveRunnerSync } from '@/store/runner-live';
import { useSession } from '@/store/session';
import { useTheme } from '@/theme/use-theme';

/**
 * The runner app in live mode (lib/dispatch, store/runner-live): the board of open jobs, the bags
 * the runner carries (several, up to their badge's limit), the seal scan at the counter, the code
 * fallback at the door, no-shows, and the wallet from the server. The prototype stays in
 * app/runner.tsx; both draw with components/runners/runner-cards.
 */
export function LiveRunnerHome() {
  const t = useTheme();
  const userId = useSession((s) => s.accounts.runner?.userId ?? null);
  useLiveRunnerSync(userId);
  const loaded = useLiveRunner((s) => s.loaded);
  const me = useLiveRunner((s) => s.me);
  const jobs = useLiveRunner((s) => s.jobs);
  const error = useLiveRunner((s) => s.error);
  const [switching, setSwitching] = useState(false);
  // While the runner carries a bag, its student sees them on the map (never stored).
  const sharing = useShareLocation(jobs.filter((j) => j.stage === 'to_drop').map((j) => j.orderId));
  useJobToasts(jobs);

  if (!loaded) {
    return (
      <View style={[local.center, { backgroundColor: t.background }]}>
        <ActivityIndicator color={t.primary} />
      </View>
    );
  }
  if (!me) return <NotARunner />;

  const active = jobs.filter((j) => j.stage === 'to_pickup' || j.stage === 'to_drop');
  const finished = jobs.filter((j) => j.stage === 'paid' || j.stage === 'refused' || j.stage === 'closed');

  const header = (
    <RunnerHeader
      name={me.name}
      tier={me.tier}
      online={me.online}
      disabled={switching || ((me.paused || !me.verified) && !me.online)}
      offline={
        me.paused
          ? { desktop: 'Paused', phone: 'Paused while the team reviews a delivery' }
          : !me.verified
            ? { desktop: 'Not verified yet', phone: 'Your account is being verified' }
            : undefined
      }
      onOnlineChange={async (next) => {
        if (!next && active.length) {
          toast('Finish your deliveries before going offline', '🛵');
          return;
        }
        setSwitching(true);
        try {
          await dispatchApi.setOnline(next);
          await useLiveRunner.getState().refresh();
          toast(next ? 'You’re online — jobs near you will ring' : 'You’re offline — no new jobs will come in', next ? '🟢' : '🌙');
        } catch (e) {
          toast(dispatchMessage(e), '⚠️');
        } finally {
          setSwitching(false);
        }
      }}
    />
  );

  const main = (
    <View style={{ gap: 18 }}>
      {error === 'offline' && <Notice tone="warning" icon="cloud-offline-outline" text="No connection. Showing what we had a moment ago." />}
      {me.paused && <Notice tone="warning" icon="pause-circle" text="Your account is paused while the campus team reviews a delivery. You can go online again once they’ve checked it." />}
      {!me.verified && <Notice tone="neutral" icon="hourglass-outline" text="Your runner account is still being verified. You can go online once the campus team has checked it." />}
      {finished.map((job) => (
        <Finished key={job.orderId} job={job} />
      ))}
      {active.map((job) => (
        <LiveJobCard key={job.orderId} job={job} sharing={sharing} />
      ))}
      <LiveJobs me={me} />
    </View>
  );

  return (
    <RunnerLayout
      header={header}
      main={main}
      wallet={<LiveWallet me={me} />}
      compactWallet={<LiveWallet me={me} compact />}
      level={<RunnerLevel tier={me.tier} drops={me.drops} rating={me.rating} />}
      history={<LiveHistory />}
    />
  );
}

/** Toasts for what the server did: a job that became this runner's, a bag paid for or refused. No codes, no seal numbers. */
function useJobToasts(jobs: LiveJob[]) {
  const seen = useRef<Map<string, LiveJob['stage']> | null>(null);
  const key = jobs.map((j) => `${j.orderId}:${j.stage}`).join(',');
  useEffect(() => {
    const now = new Map(useLiveRunner.getState().jobs.map((j) => [j.orderId, j.stage] as const));
    const before = seen.current;
    seen.current = now;
    if (!before) return;
    for (const job of useLiveRunner.getState().jobs) {
      const was = before.get(job.orderId);
      if (was === job.stage) continue;
      if (!was && job.stage === 'to_pickup') toast(`${job.code} is yours — pick it up at ${job.vendorName}`, '🙌🏾');
      else if (job.stage === 'paid') toast(`Paid — ${naira(job.paid)} for ${job.code}. ${job.vendorName} was paid too.`, '💸');
      else if (job.stage === 'refused') toast(`${job.buyerFirst} refused ${job.code}. Nobody was paid; the team is reviewing it.`, '🛡️');
    }
  }, [key]);
}

/** Signed in to the runner portal with an account that has no runner profile. */
function NotARunner() {
  const t = useTheme();
  const signOut = useSession((s) => s.signOut);
  return (
    <View style={[local.center, { backgroundColor: t.background, padding: 24, gap: 12 }]}>
      <Text style={{ fontSize: 40 }}>🛵</Text>
      <Text variant="h2" center>
        This account isn’t a runner yet
      </Text>
      <Text color="textMuted" center style={{ maxWidth: 360 }}>
        Runners are verified students. Ask the campus team to set up your runner account, then sign in again.
      </Text>
      <Button
        title="Log out"
        icon="log-out-outline"
        variant="secondary"
        onPress={() => {
          signOut('runner');
          router.replace('/welcome');
        }}
      />
    </View>
  );
}

function Notice({ tone, icon, text }: { tone: 'warning' | 'neutral'; icon: 'cloud-offline-outline' | 'pause-circle' | 'hourglass-outline'; text: string }) {
  const t = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: tone === 'warning' ? t.warningSoft : t.surfaceAlt }]}>
      <Icon name={icon} size={18} color={tone === 'warning' ? 'warning' : 'textMuted'} />
      <Text variant="small" style={{ flex: 1, color: tone === 'warning' ? t.warning : t.textMuted }}>
        {text}
      </Text>
    </View>
  );
}

/** A delivery that ended in the last few minutes. */
function Finished({ job }: { job: LiveJob }) {
  const t = useTheme();
  const paid = job.stage === 'paid';
  const refused = job.stage === 'refused';
  return (
    <Animated.View entering={FadeInDown.duration(220)} style={[styles.note, { backgroundColor: paid ? t.successSoft : refused ? t.dangerSoft : t.surfaceAlt, alignItems: 'center' }]}>
      <Icon name={paid ? 'checkmark-circle' : refused ? 'close-circle' : 'information-circle-outline'} size={20} color={paid ? 'success' : refused ? 'danger' : 'textMuted'} />
      <Text variant="small" style={{ flex: 1 }}>
        {paid ? (
          <>
            <Text variant="smallStrong">Paid {naira(job.paid)}</Text> for {job.code} · {job.vendorName} → {job.drop}
          </>
        ) : refused ? (
          `${job.buyerFirst} refused ${job.code}. Nobody was paid, and the team is reviewing what happened.`
        ) : (
          `${job.code} was cancelled.`
        )}
      </Text>
    </Animated.View>
  );
}

const placeOf = (id: string | null) => (id ? places.find((p) => p.id === id) : undefined);

/** The store → drop spot walk, when both places are on the campus map. */
function tripOf(job: { vendorPlaceId: string | null; dropPlaceId: string | null }) {
  const store = placeOf(job.vendorPlaceId);
  const drop = placeOf(job.dropPlaceId);
  return { store, drop, trip: store && drop && store.id !== drop.id ? walkRoute(store.id, drop.id) : undefined };
}

function TripMap({ store, drop, trip, label, note }: { store: Place; drop: Place; trip: ReturnType<typeof walkRoute>; label: string; note: string }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.tripMap}>
        <CampusMapView route={trip} from={store} to={drop} aspectRatio={1.7} label={label} />
      </View>
      <View style={styles.inline}>
        <Icon name="walk" size={16} color="primary" />
        <Text variant="smallStrong">{walkLabel(trip)}</Text>
        <Text variant="small" color="textMuted" style={{ flex: 1 }} numberOfLines={1}>
          {note}
        </Text>
      </View>
    </View>
  );
}

type Busy = null | 'arrived' | 'release' | 'missing' | 'no_show';

/** One bag in the runner's hands: collect it (seal scan), then deliver it (the student's scan or code). */
function LiveJobCard({ job, sharing }: { job: LiveJob; sharing: ShareState }) {
  const t = useTheme();
  const vendor = useVendor(job.vendorId);
  const now = useNow(15_000);
  const [scanning, setScanning] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string>();
  const [busy, setBusy] = useState<Busy>(null);
  const [releasing, setReleasing] = useState(false);
  const [byCode, setByCode] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string>();
  const [checkingCode, setCheckingCode] = useState(false);
  const [reported, setReported] = useState(false);

  const { store, drop, trip } = tripOf(job);
  const first = job.buyerFirst;
  const storeName = job.vendorName;
  const refresh = (full?: boolean) => useLiveRunner.getState().refresh(full);

  const act = async (what: Exclude<Busy, null>, run: () => Promise<unknown>, done?: string) => {
    setBusy(what);
    try {
      await run();
      if (done) toast(done, '✅');
    } catch (e) {
      toast(dispatchMessage(e), '⚠️');
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const scanned = async (seal: string) => {
    setScanBusy(true);
    try {
      const res = await dispatchApi.scanSeal(job.orderId, seal);
      if (res === 'picked_up') {
        setScanning(false);
        toast(`Bag logged to you. Head to ${job.drop}${job.dropDetail ? `, ${job.dropDetail}` : ''}`, '🛵');
        void refresh(true);
      } else {
        setScanError(`That seal isn’t the one on ${job.code}. Don’t take the bag: ${storeName} has been asked to check it.`);
      }
    } catch (e) {
      setScanError(dispatchMessage(e));
    } finally {
      setScanBusy(false);
    }
  };

  const enter = async (value: string) => {
    setCodeError(undefined);
    setCode(value);
    if (value.length < 4 || checkingCode) return;
    setCheckingCode(true);
    try {
      const res = await dispatchApi.handover(job.orderId, value);
      if (res === 'delivered') {
        toast(`Code confirmed — ${naira(job.pay)} is on its way to your wallet`, '💸');
      } else if (res === 'locked') {
        setByCode(false);
        toast(`Too many wrong codes. ${first} has to scan the seal now.`, '🛡️');
      } else {
        setCodeError(`That’s not their code. Ask them to read it from their order screen.`);
        setCode('');
      }
    } catch (e) {
      setCodeError(dispatchMessage(e));
      setCode('');
    } finally {
      setCheckingCode(false);
      void refresh(true);
    }
  };

  const pickup = job.stage === 'to_pickup';
  const late = job.collectBy != null && now >= job.collectBy;
  const canReport = job.noShowAfter != null && now >= job.noShowAfter;
  const minsToReport = job.noShowAfter != null ? Math.max(1, Math.ceil((job.noShowAfter - now) / 60_000)) : 0;

  return (
    <Animated.View entering={FadeInDown.duration(220)} layout={LinearTransition.duration(220)} style={[styles.active, { backgroundColor: t.surface, borderColor: t.primary }]}>
      <View style={styles.between}>
        <Badge label={pickup ? 'Step 1 · Pick up' : 'Step 2 · Deliver'} tone="primary" icon={pickup ? 'storefront' : 'navigate'} />
        <Text variant="smallStrong" color="success">
          You earn {naira(job.pay)}
        </Text>
      </View>

      {trip && store && drop && (
        <TripMap
          store={store}
          drop={drop}
          trip={trip}
          label={`Map: ${storeName} to ${job.drop}, about ${trip.minutes} minutes on foot`}
          note={pickup ? 'once you have the bag' : `to ${job.drop}`}
        />
      )}

      {/* An in-app call (lib/calls): first name and photo only, no phone numbers either way. */}
      <Button
        title={`Call ${first}`}
        icon="call-outline"
        variant="secondary"
        size="sm"
        style={{ alignSelf: 'flex-start' }}
        onPress={() =>
          useCall.getState().start({ kind: 'voice', title: first, initials: first.slice(0, 1).toUpperCase(), masked: true, willAnswer: true, live: { side: 'runner', order: job.orderId } })
        }
      />

      {pickup ? (
        <>
          <View style={styles.inline}>
            {vendor ? (
              <Photo id={vendor.cover} requestWidth={120} requestHeight={120} width={56} height={56} radius={16} fallbackEmoji={vendor.emoji} fallbackGradient={vendor.gradient} />
            ) : (
              <ArtTile emoji="🛍️" gradient="ember" size={56} radius={16} />
            )}
            <View style={{ flex: 1 }}>
              <Text variant="h3">
                {storeName} · {job.code}
              </Text>
              <Text variant="small" color="textMuted">
                {job.vendorLocation ? `${job.vendorLocation} · ` : ''}
                {job.itemCount} item{job.itemCount === 1 ? '' : 's'}
              </Text>
            </View>
          </View>
          {job.ready ? (
            <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
              <Icon name="receipt-outline" size={18} color="textMuted" />
              <Text variant="small" color="textMuted" style={{ flex: 1 }}>
                Tell the counter it’s order <Text variant="smallStrong">{job.code}</Text>.{' '}
                {job.seal ? (
                  <>
                    The bag must be closed with seal <Text variant="smallStrong">{job.seal}</Text> — scan it before you leave.
                  </>
                ) : (
                  'Scan the seal on the bag before you leave.'
                )}{' '}
                That logs the bag to you; the store doesn’t need any code.
              </Text>
            </View>
          ) : (
            <View style={[styles.waitScan, { borderColor: t.border }]}>
              <PulseDot color={t.primary} size={8} />
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {storeName} is still preparing it. You can scan the seal once the bag is sealed.
              </Text>
            </View>
          )}
          {job.ready && job.collectBy != null && (
            <View style={styles.inline}>
              <Icon name="time-outline" size={16} color={late ? 'danger' : 'warning'} />
              <Text variant="small" style={{ flex: 1, color: late ? t.danger : t.warning }}>
                {late ? 'The pickup time is up. Collect it now, or it goes to another runner.' : `Collect it by ${clockTime(job.collectBy)}, or it goes to another runner.`}
              </Text>
            </View>
          )}
          <Button
            title="Scan the seal"
            variant="brand"
            size="lg"
            full
            icon="scan"
            disabled={!job.ready}
            onPress={() => {
              setScanError(undefined);
              setScanning(true);
            }}
          />
          {job.ready && (
            <Button
              title="Seal missing or broken? Don’t take it"
              icon="alert-circle-outline"
              variant="ghost"
              size="sm"
              style={{ alignSelf: 'center' }}
              loading={busy === 'missing'}
              onPress={() => act('missing', () => dispatchApi.scanSeal(job.orderId, ''), `We’ve asked ${storeName} to seal it again. Wait for a fresh seal.`)}
            />
          )}
          {releasing ? (
            <View style={[styles.note, { backgroundColor: t.surfaceAlt, alignItems: 'center' }]}>
              <Text variant="small" style={{ flex: 1 }}>
                Give {job.code} back? It goes to the next runner.
              </Text>
              <Button title="Keep it" size="sm" variant="ghost" onPress={() => setReleasing(false)} />
              <Button
                title="Give it back"
                size="sm"
                variant="secondary"
                loading={busy === 'release'}
                onPress={() => act('release', () => dispatchApi.release(job.orderId), `${job.code} goes to the next runner`).then(() => setReleasing(false))}
              />
            </View>
          ) : (
            <Tap onPress={() => setReleasing(true)} style={{ alignSelf: 'center' }}>
              <Text variant="smallStrong" color="textMuted">
                Can’t make it? Give it back
              </Text>
            </Tap>
          )}
        </>
      ) : (
        <>
          <View style={styles.inline}>
            <ArtTile emoji="🏠" gradient="flame" size={56} radius={16} />
            <View style={{ flex: 1 }}>
              <Text variant="h3">
                {job.drop}
                {job.dropDetail ? ` · ${job.dropDetail}` : ''}
              </Text>
              <Text variant="small" color="textMuted">
                For {job.buyer} · {job.code} from {storeName}
              </Text>
            </View>
          </View>
          <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
            <Icon name={sharing === 'sharing' ? 'location' : 'location-outline'} size={18} color="trust" />
            <Text variant="small" style={{ flex: 1 }}>
              {sharing === 'denied'
                ? `Location is off, so ${first} sees an estimate instead. Turn it on in your settings to show them where you are.`
                : sharing === 'unavailable'
                  ? `We couldn’t get your location, so ${first} sees an estimate instead.`
                  : `${first} sees where you are while you carry this bag. Your location isn’t stored, and sharing stops when the delivery ends.`}
            </Text>
          </View>
          {job.arrivedAt == null && (
            <Button
              title="I’m at the drop spot"
              variant="brand"
              size="lg"
              full
              icon="location"
              loading={busy === 'arrived'}
              onPress={() => act('arrived', () => dispatchApi.arrived(job.orderId), `${first} knows you’re here`)}
            />
          )}
          <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
            <Icon name="shield-checkmark" size={18} color="trust" />
            <Text variant="small" style={{ flex: 1 }}>
              Hand {first} the bag. They check {job.seal ? `seal ${job.seal}` : 'the seal'} is unbroken and scan it. That pays you and {storeName} at the same moment.
            </Text>
          </View>
          {job.handoverLocked ? (
            <View style={[styles.note, { backgroundColor: t.dangerSoft }]}>
              <Icon name="lock-closed" size={18} color="danger" />
              <Text variant="small" style={{ flex: 1, color: t.danger }}>
                Too many wrong codes were tried, so the code no longer works. {first} has to scan the seal.
              </Text>
            </View>
          ) : byCode ? (
            <View style={{ gap: 10 }}>
              <CodeInput value={code} onChange={(v) => void enter(v)} length={4} error={!!codeError} disabled={checkingCode} />
              {codeError && (
                <Text variant="smallStrong" color="danger">
                  {codeError}
                </Text>
              )}
              <Tap onPress={() => setByCode(false)} style={{ alignSelf: 'center' }}>
                <Text variant="smallStrong" color="primary">
                  {first} can scan after all
                </Text>
              </Tap>
            </View>
          ) : (
            <>
              <View style={[styles.waitScan, { borderColor: t.border }]}>
                <PulseDot color={t.primary} size={8} />
                <Text variant="bodyStrong" style={{ flex: 1 }}>
                  Waiting for {first} to scan the seal…
                </Text>
              </View>
              <Tap onPress={() => setByCode(true)} style={{ alignSelf: 'center' }}>
                <Text variant="smallStrong" color="primary">
                  {first}’s phone can’t scan? Enter their 4-digit code
                </Text>
              </Tap>
            </>
          )}
          {job.arrivedAt != null &&
            (reported ? (
              <Notice tone="neutral" icon="hourglass-outline" text={`We’ve told ${first} and the campus team. Keep the bag safe until they reply.`} />
            ) : canReport ? (
              <Button
                title={`${first} isn’t here — report a no-show`}
                icon="alert-circle-outline"
                variant="secondary"
                full
                loading={busy === 'no_show'}
                onPress={() => act('no_show', () => dispatchApi.reportNoShow(job.orderId).then(() => setReported(true)))}
              />
            ) : (
              <View style={[styles.note, { backgroundColor: t.warningSoft }]}>
                <Icon name="time" size={18} color="warning" />
                <Text variant="small" style={{ flex: 1, color: t.warning }}>
                  We’ve told {first} you’re here. If they don’t come, you can report a no-show in {minsToReport} min.
                </Text>
              </View>
            ))}
        </>
      )}
      {scanning && (
        <LiveScanSheet
          title="Scan the seal"
          hint={`Scan the QR on the seal sticker before you leave ${storeName}.`}
          busy={scanBusy}
          error={scanError}
          onRetry={() => setScanError(undefined)}
          onClose={() => setScanning(false)}
          onScanned={(seal) => void scanned(seal)}
        />
      )}
    </Animated.View>
  );
}

/** Open jobs: offer on "choose" orders, take "auto" ones; "Not for me" takes one off the board. */
function LiveJobs({ me }: { me: LiveRunnerMe }) {
  const t = useTheme();
  const board = useLiveRunner((s) => s.board);
  const full = me.jobs >= me.jobLimit;
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.between}>
        <Text variant="h2">Jobs near you</Text>
        {me.online && <Badge label={`${board.length} open`} tone="success" icon="radio-button-on" />}
      </View>
      {me.online && (
        <Text variant="small" color="textMuted">
          Offer to take a job. The student picks from the runners who offer, or we pick the best match for them. Food and drinks need Trusted or above.
        </Text>
      )}
      {!me.online ? (
        <View style={[styles.empty, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Text style={{ fontSize: 34 }}>🌙</Text>
          <Text variant="bodyStrong">You’re offline</Text>
          <Text variant="small" color="textMuted" center>
            Go online when you’re free between lectures — jobs near your zones will ring.
          </Text>
        </View>
      ) : board.length === 0 ? (
        <View style={[styles.empty, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Text style={{ fontSize: 34 }}>🛵</Text>
          <Text variant="bodyStrong">No open jobs right now</Text>
          <Text variant="small" color="textMuted" center>
            Stay online — new deliveries near you will ring.
          </Text>
        </View>
      ) : (
        board.map((job, i) => <LiveJobRow key={job.orderId} job={job} index={i} full={full} />)
      )}
      {me.online && full && (
        <Text variant="small" color="textFaint">
          {me.jobLimit === 1
            ? 'Finish your current drop to take the next job.'
            : `You’re carrying ${me.jobLimit} jobs, the most your badge allows. Deliver one to take the next.`}
        </Text>
      )}
    </View>
  );
}

function LiveJobRow({ job, index, full }: { job: LiveBoardJob; index: number; full: boolean }) {
  const { isDesktop } = useLayout();
  const vendor = useVendor(job.vendorId);
  const [busy, setBusy] = useState(false);
  const { trip } = tripOf(job);
  const distance = trip ? `${Math.max(50, Math.round(trip.metres / 10) * 10)} m · ` : '';
  const refresh = () => useLiveRunner.getState().refresh();

  const run = async (call: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await call();
      if (done) toast(done, '🙋🏾');
    } catch (e) {
      toast(dispatchMessage(e), '⚠️');
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  const choose = job.choice === 'choose';
  return (
    <RunnerJobRow
      index={index}
      emoji={vendor?.emoji ?? '🛍️'}
      gradient={vendor?.gradient ?? 'ember'}
      title={`${job.vendorName} → ${job.drop}`}
      detail={`${distance}${job.items} item${job.items === 1 ? '' : 's'}${job.dropDetail ? ` · ${job.dropDetail}` : ''}${job.ready ? ' · sealed' : ''}`}
      pay={job.pay}
      offered={job.offered}
      offeredText="Offer sent — the student is choosing a runner…"
      food={job.food}
      buttonTitle={job.offered ? 'Offered' : choose ? (isDesktop ? 'Offer to deliver' : 'Offer') : isDesktop ? 'Take this job' : 'Take'}
      disabled={busy || job.offered || full}
      onPress={() =>
        void run(
          () => dispatchApi.accept(job.orderId),
          choose ? `Offer sent for ${job.code} — the student sees your photo, rating and badge` : undefined,
        )
      }
      extra={
        <Tap
          disabled={busy}
          onPress={() => void run(() => (job.offered ? dispatchApi.withdrawOffer(job.orderId) : dispatchApi.decline(job.orderId)))}
          hitSlop={6}>
          <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
            {job.offered ? 'Withdraw offer' : 'Not for me'}
          </Text>
        </Tap>
      }
    />
  );
}

/** Midnight today where the user is, as device ms (what the history stores). */
function todayStart(now: number) {
  const d = zonedDate(now);
  const sinceMidnight = ((d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 + d.getMilliseconds();
  return fromServer(now - sinceMidnight);
}

function LiveWallet({ me, compact }: { me: LiveRunnerMe; compact?: boolean }) {
  const balance = useLiveRunner((s) => s.balance);
  const history = useLiveRunner((s) => s.history);
  const now = useNow(60_000);
  const [withdrawing, setWithdrawing] = useState(false);
  const [addingBank, setAddingBank] = useState(false);
  const start = todayStart(now);
  const week = weekTotals(history, start);
  const drops = history.filter((h) => h.kind === 'drop' && h.at >= start).length;

  return (
    <RunnerWallet
      compact={compact}
      balance={balance}
      today={week[6]}
      drops={drops}
      week={week}
      initials={me.initials}
      photo={me.photo}
      withdrawing={withdrawing}
      onWithdraw={async () => {
        // Campus Hub sends what the server says is available, as a Paystack transfer.
        setWithdrawing(true);
        try {
          const res = await liveWithdraw({ partyType: 'runner' });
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
          void useLiveRunner.getState().refresh(true);
        }
      }}>
      {addingBank && <PayoutAccountSheet party={{ partyType: 'runner' }} onClose={() => setAddingBank(false)} />}
    </RunnerWallet>
  );
}

function LiveHistory() {
  const history = useLiveRunner((s) => s.history);
  const now = useNow(60_000);
  const start = todayStart(now);
  return (
    <RunnerHistory
      title="This week"
      entries={history}
      when={(at) => (at >= start ? clockTime(at) : `${timeAgo(at, now)} · ${clockTime(at)}`)}
      empty="No deliveries in the last 7 days yet."
    />
  );
}

const local = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
