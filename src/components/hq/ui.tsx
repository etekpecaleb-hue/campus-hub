import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { useHq } from '@/store/hq';
import { cachi, cachiNight } from '@/theme/company';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export const MONO = Platform.select({ web: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', ios: 'Menlo', default: 'monospace' });

export const fmt = (n: number) => n.toLocaleString('en-NG');
export const pct = (n: number, digits = 0) => `${(n * 100).toFixed(digits)}%`;
/** ₦41.3M, ₦352k, ₦4,350 — compact naira for dense tables and tiles. */
export function money(n: number) {
  if (Math.abs(n) >= 1_000_000) return `₦${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (Math.abs(n) >= 10_000) return `₦${Math.round(n / 1000)}k`;
  return `₦${fmt(Math.round(n))}`;
}

/**
 * The navy band at the top of each HQ section, in CaChi's own colours: eyebrow, title, one line,
 * and an action on the right. A CaChi-blue rule along the foot (the campus consoles use gold).
 */
export function HqBand({ eyebrow, title, subtitle, right, children }: { eyebrow: string; title: string; subtitle?: string; right?: ReactNode; children?: ReactNode }) {
  const { isDesktop } = useLayout();
  return (
    <View style={styles.band}>
      <LinearGradient colors={cachiNight} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.bandRule} />
      <View style={[styles.bandTop, !isDesktop && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={{ flex: isDesktop ? 1 : undefined, gap: 4 }}>
          <Text variant="caption" style={{ color: '#9DBDFF' }}>
            {eyebrow}
          </Text>
          <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 28 : 22, lineHeight: isDesktop ? 32 : 26, color: '#fff' }}>{title}</Text>
          {subtitle && (
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)' }}>
              {subtitle}
            </Text>
          )}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/** A figure inside a band: label over a big number. */
export function BandStat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.bandStat}>
      <Text variant="caption" style={{ color: 'rgba(255,255,255,0.6)', fontSize: 10 }}>
        {label}
      </Text>
      <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: '#fff' }}>{value}</Text>
      {note && (
        <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12 }}>
          {note}
        </Text>
      )}
    </View>
  );
}

export function BandStats({ children }: { children: ReactNode }) {
  return <View style={styles.bandStats}>{children}</View>;
}

/** A campus, by its short name, with a dot in the school's own colour. */
export function CampusTag({ id, size = 'sm' }: { id?: string; size?: 'sm' | 'md' }) {
  const t = useTheme();
  const c = useHq((s) => s.chapters.find((x) => x.id === id));
  if (!id) {
    return (
      <View style={[styles.tag, { backgroundColor: t.surfaceAlt }]}>
        <Icon name="planet-outline" size={11} color="textMuted" />
        <Text variant="smallStrong" color="textMuted" style={{ fontSize: size === 'sm' ? 11 : 12 }}>
          All campuses
        </Text>
      </View>
    );
  }
  return (
    <View style={[styles.tag, { backgroundColor: t.surfaceAlt }]}>
      <View style={[styles.tagDot, { backgroundColor: c?.colors.green ?? t.textFaint }]} />
      <Text variant="smallStrong" style={{ fontSize: size === 'sm' ? 11 : 12 }}>
        {c?.short ?? id.toUpperCase()}
      </Text>
    </View>
  );
}

/** Is this campus inside the console's current scope? */
export function useInScope() {
  const scope = useHq((s) => s.scope);
  return (campus?: string) => scope === 'all' || !campus || campus === scope;
}

/** Label/value row for detail panels. */
export function Kv({ k, v, mono, last }: { k: string; v: ReactNode; mono?: boolean; last?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.kv, { borderColor: t.border }, last && { borderBottomWidth: 0 }]}>
      <Text variant="small" color="textMuted">
        {k}
      </Text>
      {typeof v === 'string' ? (
        <Text variant="smallStrong" style={[{ flexShrink: 1, textAlign: 'right' }, mono && { fontFamily: MONO }]}>
          {v}
        </Text>
      ) : (
        v
      )}
    </View>
  );
}

/** A thin horizontal meter (uptime, rollout, share on latest version). */
export function Meter({ value, tone = 'primary', style }: { value: number; tone?: 'primary' | 'success' | 'warning' | 'danger'; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: t.surfaceAlt }, style]}>
      <View style={[styles.meter, { width: `${Math.max(0, Math.min(1, value)) * 100}%`, backgroundColor: t[tone] }]} />
    </View>
  );
}

/** An identifier in a monospace face (payment refs, versions). */
export function Mono({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return (
    <Text variant="small" color={muted ? 'textMuted' : 'text'} style={{ fontFamily: MONO, fontSize: 12 }}>
      {children}
    </Text>
  );
}

/** A red button for destructive confirmations (suspend, pause, take down). */
export function DangerButton({ title, icon, onPress, disabled, size = 'md', full }: { title: string; icon?: IconName; onPress: () => void; disabled?: boolean; size?: 'sm' | 'md'; full?: boolean }) {
  const t = useTheme();
  return (
    <Tap
      haptic
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={[styles.danger, { height: size === 'sm' ? 36 : 46, paddingHorizontal: size === 'sm' ? 14 : 20, backgroundColor: t.danger, opacity: disabled ? 0.45 : 1, alignSelf: full ? 'stretch' : 'flex-start' }]}>
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 18} tint="#fff" />}
      <Text variant={size === 'sm' ? 'smallStrong' : 'title'} style={{ color: '#fff' }}>
        {title}
      </Text>
    </Tap>
  );
}

/**
 * The confirm step for anything HQ can't take back quietly: says what happens, asks for a reason
 * (it goes in the audit log, and to the person affected where that applies), and for the biggest
 * actions asks to type a word first.
 */
export function ConfirmSheet({
  title,
  body,
  consequences,
  confirmLabel,
  danger = true,
  reasonLabel = 'Reason (goes in the audit log)',
  reasonPlaceholder = 'Say why, in a sentence',
  needReason = true,
  typeToConfirm,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  consequences?: string[];
  confirmLabel: string;
  danger?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  needReason?: boolean;
  /** For the riskiest actions: the word to type (e.g. the campus short name). */
  typeToConfirm?: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const ready = (!needReason || reason.trim().length >= 6) && (!typeToConfirm || typed.trim().toUpperCase() === typeToConfirm.toUpperCase());
  const confirm = () => {
    if (!ready) return;
    onConfirm(reason.trim());
    onClose();
  };
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          <Button title="Cancel" variant="secondary" onPress={onClose} />
          {danger ? <DangerButton title={confirmLabel} onPress={confirm} disabled={!ready} /> : <Button title={confirmLabel} variant="primary" onPress={confirm} disabled={!ready} />}
        </View>
      }>
      <Text color="textMuted">{body}</Text>
      {!!consequences?.length && (
        <View style={[styles.consequences, { backgroundColor: danger ? t.dangerSoft : t.primarySoft }]}>
          {consequences.map((c) => (
            <View key={c} style={styles.inline}>
              <Icon name={danger ? 'alert-circle' : 'information-circle'} size={16} color={danger ? 'danger' : 'primary'} />
              <Text variant="small" style={{ flex: 1 }}>
                {c}
              </Text>
            </View>
          ))}
        </View>
      )}
      {needReason && <Field label={reasonLabel} value={reason} onChangeText={setReason} placeholder={reasonPlaceholder} maxLength={200} />}
      {typeToConfirm && <Field label={`Type ${typeToConfirm} to confirm`} value={typed} onChangeText={setTyped} placeholder={typeToConfirm} maxLength={40} />}
      <View style={styles.inline}>
        <Icon name="document-text-outline" size={14} color="textFaint" />
        <Text variant="small" color="textFaint" style={{ flex: 1 }}>
          Recorded in the audit log with your name and the time.
        </Text>
      </View>
    </Sheet>
  );
}

/** A row of filter chips (counts in the label). */
export function FilterChips<K extends string>({ options, value, onChange }: { options: { key: K; label: string; count?: number; icon?: IconName }[]; value: K; onChange: (k: K) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {options.map((o) => (
        <Chip key={o.key} label={o.count ? `${o.label} ${o.count}` : o.label} icon={o.icon} selected={value === o.key} onPress={() => onChange(o.key)} />
      ))}
    </ScrollView>
  );
}

/** Search box with a magnifier, for long lists. */
export function SearchField({ value, onChange, placeholder, label = 'Search' }: { value: string; onChange: (v: string) => void; placeholder: string; label?: string }) {
  return <Field label={label} value={value} onChangeText={onChange} placeholder={placeholder} prefix={<Icon name="search" size={18} color="textFaint" />} />;
}

/** The company mark tile: the white CaChi mark on CaChi blue (never recoloured). */
export const MARK_TILE: ViewStyle = { backgroundColor: cachi.blue, alignItems: 'center', justifyContent: 'center' };

const styles = StyleSheet.create({
  band: { borderRadius: radius.xxl, overflow: 'hidden', padding: 22, gap: 18 },
  bandRule: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: cachi.blue },
  bandTop: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  bandStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  bandStat: { flexGrow: 1, flexBasis: 130, gap: 2, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  tagDot: { width: 7, height: 7, borderRadius: 4 },
  kv: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  meter: { height: '100%', borderRadius: 3 },
  danger: { borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' },
  consequences: { gap: 8, padding: 12, borderRadius: radius.lg },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
