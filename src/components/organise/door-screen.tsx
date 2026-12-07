import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Panel } from '@/components/business/ui';
import { ScanSheet } from '@/components/scan/scan-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { useLayout } from '@/hooks/use-layout';
import { clockTime } from '@/lib/format';
import { doorCounts, OUTCOME_TEXT, pendingScans, TicketsError, ticketsMessage, type Outcome, type Scan } from '@/lib/tickets';
import { useDoor } from '@/store/door';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { OrganiseFrame, portalFrom, RemoteState } from './common';

const EMPTY: Scan[] = [];
/** How often a door with queued scans tries to send them. */
const SYNC_EVERY_MS = 30_000;

/** What the door finally says about a scan: the server's answer once it has one. */
const finalOutcome = (s: Scan): Outcome => s.server ?? s.outcome;

/**
 * The door (organisers and door staff). Downloads the ticket list once, then works with or without
 * signal: each scan is judged on the phone at once (signed passes are checked with the event's public
 * key), sent straight away when there's signal, and queued when there isn't. Scans the server
 * overrules later (another door let the same ticket in first) are flagged.
 */
export function DoorScreen() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const params = useLocalSearchParams<{ id: string; as?: string }>();
  const portal = portalFrom(params.as);
  const id = params.id;
  const kit = useDoor((s) => s.kits[id]);
  const scans = useDoor((s) => s.scans[id]) ?? EMPTY;
  const [error, setError] = useState<unknown>(null);
  const [scanning, setScanning] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [round, setRound] = useState(0);
  const pending = pendingScans(scans).length;

  useEffect(() => {
    let alive = true;
    useDoor
      .getState()
      .download(portal, id)
      .then(() => alive && setError(null))
      .catch((e: unknown) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [portal, id, round]);

  // Queued scans go up on their own once there's signal again.
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void useDoor.getState().sync(portal, id).catch(() => undefined), SYNC_EVERY_MS);
    return () => clearInterval(timer);
  }, [pending, portal, id]);

  const read = async (text: string) => {
    try {
      await useDoor.getState().scan(portal, id, text);
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      await useDoor.getState().download(portal, id);
      toast('Door list up to date', '✅');
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setRefreshing(false);
    }
  };

  const sync = async () => {
    setSyncing(true);
    try {
      const { sent, flagged } = await useDoor.getState().sync(portal, id);
      toast(flagged ? `${sent} scans sent. ${flagged} need a look: another door let them in first` : `${sent} scan${sent === 1 ? '' : 's'} sent`, flagged ? '⚠️' : '✅');
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setSyncing(false);
    }
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/organise/[id]', params: { id, as: portal } }));

  if (!kit) {
    return (
      <OrganiseFrame title="Door" back={back}>
        <RemoteState loading={!error} error={error} portal={portal} onRetry={() => setRound((r) => r + 1)} />
      </OrganiseFrame>
    );
  }

  const counts = doorCounts(kit);
  const last = scans[0];
  const flagged = scans.filter((s) => s.flagged).length;
  const offlineError = error instanceof TicketsError && error.code === 'offline';

  const status = (
    <View style={[styles.counter, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="caption" color="textMuted">
          In so far
        </Text>
        <Text style={{ fontFamily: fonts.display, fontSize: 40, lineHeight: 44, color: t.text }}>
          {counts.admitted.toLocaleString('en-NG')}
          <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: t.textMuted }}> / {counts.expected.toLocaleString('en-NG')}</Text>
        </Text>
        <Text variant="small" color="textMuted">
          List from {clockTime(kit.fetchedAt)}
          {offlineError ? ' · no signal, scanning offline' : ''}
        </Text>
      </View>
      <View style={{ gap: 6, alignItems: 'flex-end' }}>
        {pending > 0 ? <Badge label={`${pending} waiting to send`} tone="warning" icon="cloud-upload-outline" /> : <Badge label="All sent" tone="success" icon="checkmark-circle" />}
        {kit.passKey && <Badge label="Passes checked offline" tone="trust" icon="shield-checkmark" />}
      </View>
    </View>
  );

  const result = last ? <ResultCard scan={last} /> : null;

  const controls = (
    <View style={{ gap: 10 }}>
      <Button title="Scan tickets" icon="scan" variant="brand" size="lg" full onPress={() => setScanning(true)} />
      <View style={styles.pair}>
        <View style={{ flex: 1 }}>
          <Button title="Refresh list" icon="refresh" variant="secondary" full loading={refreshing} onPress={refresh} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title={pending ? `Send ${pending}` : 'Sent'} icon="cloud-upload-outline" variant="secondary" full disabled={!pending} loading={syncing} onPress={sync} />
        </View>
      </View>
    </View>
  );

  const history = (
    <Panel title="Scans on this phone" action={flagged ? <Badge label={`${flagged} to check`} tone="danger" icon="alert-circle" /> : undefined}>
      {!scans.length && <Text color="textMuted">Nothing scanned yet. Scans work with no signal and send themselves later.</Text>}
      {scans.slice(0, 60).map((s) => (
        <ScanRow key={s.scanId} scan={s} />
      ))}
    </Panel>
  );

  return (
    <OrganiseFrame title="Door" subtitle={`${kit.event.emoji} ${kit.event.title}`} back={back} wide>
      {kit.event.status === 'cancelled' && (
        <View style={[styles.banner, { backgroundColor: t.dangerSoft }]}>
          <Icon name="close-circle" size={16} color="danger" />
          <Text variant="small" style={{ flex: 1 }}>
            This event was cancelled. Every ticket is refused at the door.
          </Text>
        </View>
      )}
      {isDesktop ? (
        <View style={styles.cols}>
          <View style={{ flex: 2, gap: 18 }}>
            {status}
            {result}
            {controls}
          </View>
          <View style={{ flex: 3 }}>{history}</View>
        </View>
      ) : (
        <>
          {status}
          {result}
          {controls}
          {history}
        </>
      )}
      {scanning && (
        <ScanSheet
          title="Scan tickets"
          hint="Hold the ticket’s QR in the frame. Each ticket lets in the number of people it shows."
          expected=""
          onScanned={() => undefined}
          onRead={read}
          typedLabel="Ticket code"
          typedPlaceholder="RSU-7Q4M-K92X"
          onClose={() => setScanning(false)}>
          {last && <ResultCard scan={last} compact />}
        </ScanSheet>
      )}
    </OrganiseFrame>
  );
}

function ResultCard({ scan, compact }: { scan: Scan; compact?: boolean }) {
  const t = useTheme();
  const outcome = finalOutcome(scan);
  const text = OUTCOME_TEXT[outcome];
  const bg = text.tone === 'success' ? t.success : text.tone === 'warning' ? t.warning : t.danger;
  const detail = [
    scan.holder,
    scan.qty ? `admits ${scan.qty}` : null,
    scan.tier || null,
    outcome === 'duplicate' && scan.firstAt != null ? `first in at ${clockTime(scan.firstAt)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Animated.View key={scan.scanId} entering={FadeIn.duration(220)} style={[styles.result, compact && styles.resultCompact, { backgroundColor: bg }]}>
      <Icon name={text.tone === 'success' ? 'checkmark-circle' : text.tone === 'warning' ? 'help-circle' : 'close-circle'} size={compact ? 26 : 34} tint="#fff" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: fonts.extrabold, fontSize: compact ? 17 : 22, color: '#fff' }}>{scan.flagged ? 'Another door let them in first' : text.title}</Text>
        {!!detail && <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: 'rgba(255,255,255,0.9)' }}>{detail}</Text>}
        {scan.offline && !scan.synced && <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: 'rgba(255,255,255,0.8)' }}>Checked on this phone · sends when there’s signal</Text>}
      </View>
    </Animated.View>
  );
}

function ScanRow({ scan }: { scan: Scan }) {
  const t = useTheme();
  const outcome = finalOutcome(scan);
  const text = OUTCOME_TEXT[outcome];
  return (
    <View style={[styles.row, { borderColor: t.border }]}>
      <Badge label={scan.flagged ? 'Check' : text.tone === 'success' ? 'In' : 'Refused'} tone={scan.flagged ? 'danger' : text.tone} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {scan.holder || text.title}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {[scan.holder ? text.title : null, scan.qty ? `admits ${scan.qty}` : null, scan.tier || null, scan.method === 'code' ? 'typed code' : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text variant="small" color="textMuted">
          {clockTime(scan.scannedAt)}
        </Text>
        <Icon name={scan.synced ? 'cloud-done-outline' : 'cloud-offline-outline'} size={14} color={scan.synced ? 'textFaint' : 'warning'} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  counter: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  pair: { flexDirection: 'row', gap: 10 },
  cols: { flexDirection: 'row', gap: 18, alignItems: 'flex-start' },
  banner: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: radius.xl },
  resultCompact: { padding: 12, borderRadius: radius.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
});
