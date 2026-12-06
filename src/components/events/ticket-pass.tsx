import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Text } from '@/components/ui/text';
import type { CampusEvent } from '@/data/events';
import type { EventTiming } from '@/lib/events';
import { naira } from '@/lib/format';
import { fmtTime } from '@/lib/hours';
import type { Ticket } from '@/store/events';
import { fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { PassQr } from './pass-qr';
import { QrCode } from './qr-code';

/** Live mode: a ticket that can no longer open the door says so across its code. */
export type PassStamp = 'used' | 'refunded' | 'cancelled';
const STAMP: Record<PassStamp, string> = { used: 'SCANNED IN', refunded: 'REFUNDED', cancelled: 'CANCELLED' };

/**
 * The ticket itself: photo header, perforation, scannable code. Designed to be shown at the gate at
 * full brightness. `pass` (live mode): the signed pass for a real QR, or null while there's none on
 * this phone yet (the door can type the code). Left out, it's the prototype's look-alike code.
 */
export function TicketPass({ ticket, event, timing, pass, stamp }: { ticket: Ticket; event: CampusEvent; timing: EventTiming; pass?: string | null; stamp?: PassStamp }) {
  const t = useTheme();
  const tier = event.tiers.find((x) => x.id === ticket.tierId);
  return (
    <View style={styles.pass}>
      <View style={styles.head}>
        <Photo id={event.photo} requestWidth={720} requestHeight={360} style={StyleSheet.absoluteFill} fallbackEmoji={event.emoji} fallbackGradient={event.gradient} />
        <LinearGradient colors={['rgba(13,12,29,0.2)', 'rgba(13,12,29,0.9)']} style={StyleSheet.absoluteFill} />
        <Stripes color="rgba(255,255,255,0.05)" />
        <View style={styles.headBody}>
          <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 1, color: palette.volt }}>CAMPUS HUB · E-TICKET</Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 27, color: '#fff' }}>{event.title}</Text>
        </View>
      </View>

      <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.body}>
        <View style={styles.grid}>
          <Field label="Date" value={timing.date} />
          <Field label="Time" value={`${timing.time} – ${fmtTime(event.start + event.durationMin)}`} />
          <Field label="Venue" value={event.venue} />
          <Field label={ticket.qty > 1 ? 'Admits' : 'Admit'} value={`${ticket.qty} · ${tier?.name ?? 'General'}`} />
          <Field label="Name" value={ticket.holder} />
          <Field label="Paid" value={ticket.total > 0 ? naira(ticket.total) : 'Free'} />
        </View>
      </LinearGradient>

      {/* Perforation: two notches in the page colour plus a dashed tear line. */}
      <View style={[styles.perf, { backgroundColor: '#1F1428' }]}>
        <View style={[styles.notch, { left: -12, backgroundColor: t.background }]} />
        <View style={styles.dashes}>
          {Array.from({ length: 18 }, (_, i) => (
            <View key={i} style={styles.dash} />
          ))}
        </View>
        <View style={[styles.notch, { right: -12, backgroundColor: t.background }]} />
      </View>

      <View style={styles.stub}>
        <View style={[styles.qr, stamp && { opacity: 0.25 }]}>
          {pass === undefined ? (
            <QrCode value={ticket.code} size={196} />
          ) : pass ? (
            <PassQr value={pass} size={212} />
          ) : (
            <View style={styles.noPass}>
              <Text variant="smallStrong" center style={{ color: '#0D0C1D' }}>
                Your QR appears here once you’re online. Until then, the door can type your code.
              </Text>
            </View>
          )}
        </View>
        {stamp && (
          <View style={styles.stamp} pointerEvents="none">
            <Text style={{ fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: 2, color: '#fff' }}>{STAMP[stamp]}</Text>
          </View>
        )}
        <Text style={{ fontFamily: fonts.extrabold, fontSize: 18, letterSpacing: 2, color: '#fff' }}>{ticket.code}</Text>
        <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)', textAlign: 'center' }}>
          Show this at the gate · works offline · turn your brightness up
        </Text>
      </View>
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 10, letterSpacing: 0.8, color: 'rgba(255,255,255,0.55)' }}>{label.toUpperCase()}</Text>
      <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: '#fff' }} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pass: { borderRadius: radius.xxl, overflow: 'hidden', backgroundColor: '#1F1428', width: '100%', maxWidth: 420, alignSelf: 'center' },
  head: { height: 150, justifyContent: 'flex-end' },
  headBody: { padding: 18, gap: 4 },
  body: { padding: 18, paddingTop: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  field: { width: '50%', gap: 2, paddingRight: 8 },
  perf: { height: 24, justifyContent: 'center' },
  notch: { position: 'absolute', top: 0, width: 24, height: 24, borderRadius: 12 },
  dashes: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 22 },
  dash: { width: 8, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.25)' },
  stub: { alignItems: 'center', gap: 10, padding: 20, paddingTop: 8 },
  qr: { padding: 10, borderRadius: radius.lg, backgroundColor: '#fff' },
  noPass: { width: 196, height: 196, alignItems: 'center', justifyContent: 'center', padding: 18 },
  stamp: { position: 'absolute', top: 96, alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 6, borderRadius: radius.md, borderWidth: 2, borderColor: '#fff', backgroundColor: 'rgba(13,12,29,0.85)' },
});
