import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemeButton } from '@/components/theme-menu';
import { CaChiMark } from '@/components/brand/cachi';
import { Payouts } from '@/components/ops/money';
import { Incidents, LiveOrders } from '@/components/ops/orders';
import { CampusSettings, Overview } from '@/components/ops/overview';
import { Reports, Verification } from '@/components/ops/people';
import { Support } from '@/components/ops/support';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Octagon } from '@/components/ui/octagon';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { opsMe } from '@/data/ops';
import { isLate, useCampusOrders } from '@/hooks/use-campus-orders';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { useOnChange } from '@/hooks/use-on-change';
import { useChats } from '@/store/chats';
import { useOps } from '@/store/ops';
import { useSession } from '@/store/session';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export type Section = 'overview' | 'orders' | 'incidents' | 'verify' | 'reports' | 'support' | 'payouts' | 'settings';

const SECTIONS: { key: Section; label: string; icon: [IconName, IconName] }[] = [
  { key: 'overview', label: 'Overview', icon: ['speedometer', 'speedometer-outline'] },
  { key: 'orders', label: 'Live orders', icon: ['bicycle', 'bicycle-outline'] },
  { key: 'incidents', label: 'Incidents', icon: ['alert-circle', 'alert-circle-outline'] },
  { key: 'verify', label: 'Verification', icon: ['shield-checkmark', 'shield-checkmark-outline'] },
  { key: 'reports', label: 'Reports', icon: ['flag', 'flag-outline'] },
  { key: 'support', label: 'Support', icon: ['chatbubbles', 'chatbubbles-outline'] },
  { key: 'payouts', label: 'Payouts', icon: ['wallet', 'wallet-outline'] },
  { key: 'settings', label: 'Campus settings', icon: ['options', 'options-outline'] },
];

const isSection = (s?: string): s is Section => SECTIONS.some((x) => x.key === s);

/** What's waiting in each queue, for the badges beside the sections. */
export function useOpsCounts(): Partial<Record<Section, number>> {
  const now = useNow(30_000);
  const orders = useCampusOrders();
  const incidents = useOps((s) => s.incidents);
  const applications = useOps((s) => s.applications);
  const reports = useOps((s) => s.reports);
  const threads = useOps((s) => s.threads);
  const supportChat = useChats((s) => s.messages['dm-support']);
  // The signed-in student's own support chat counts when its last word is theirs.
  const studentWaiting = !!supportChat?.length && supportChat[supportChat.length - 1].from === 'me' ? 1 : 0;
  return {
    orders: orders.filter((o) => isLate(o, now)).length,
    incidents: incidents.filter((i) => i.status === 'open').length,
    verify: applications.filter((a) => a.status === 'new').length,
    reports: reports.filter((r) => r.status === 'open').length,
    support: threads.filter((t) => t.status === 'open').length + studentWaiting,
  };
}

/**
 * The ops console — Campus Hub's own team at a campus. Live orders and late ones, incidents (broken
 * seals, wrong items), who's waiting to be verified, what students reported, support, payouts, and
 * the campus-wide levers (pause deliveries, a notice on every student's home). It is wired to the
 * app: reports, applications and refused seals arrive here, and refunds and pauses reach students.
 */
export function OpsConsole() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const params = useLocalSearchParams<{ s?: string }>();
  const [section, setSection] = useState<Section>(isSection(params.s) ? params.s : 'overview');
  useOnChange(params.s, (s) => {
    if (isSection(s)) setSection(s);
  });
  const counts = useOpsCounts();
  const go = (s: Section) => {
    setSection(s);
    router.setParams({ s });
  };
  const label = SECTIONS.find((x) => x.key === section)?.label ?? '';

  let body: ReactNode;
  switch (section) {
    case 'overview':
      body = <Overview go={go} counts={counts} />;
      break;
    case 'orders':
      body = <LiveOrders />;
      break;
    case 'incidents':
      body = <Incidents />;
      break;
    case 'verify':
      body = <Verification />;
      break;
    case 'reports':
      body = <Reports />;
      break;
    case 'support':
      body = <Support />;
      break;
    case 'payouts':
      body = <Payouts />;
      break;
    case 'settings':
      body = <CampusSettings />;
      break;
  }

  if (isDesktop) {
    return (
      <View style={[styles.row, { backgroundColor: t.background }]}>
        <Sidebar section={section} go={go} counts={counts} />
        <View style={styles.fill}>
          <TopBar title={label} />
          <View style={styles.fill}>{body}</View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: t.background }]}>
      <View style={[styles.phoneHead, { paddingTop: insets.top + 10, borderColor: t.border }]}>
        <View style={styles.inline}>
          <View style={[styles.logo, { backgroundColor: palette.cachi }]}>
            <CaChiMark size={22} white />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="title">Campus Hub ops</Text>
            <Text variant="small" color="textMuted">
              {opsMe.name} · RSU
            </Text>
          </View>
          <PauseFlag />
          <ThemeButton />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {SECTIONS.map((s) => (
            <Chip key={s.key} label={counts[s.key] ? `${s.label} ${counts[s.key]}` : s.label} icon={section === s.key ? s.icon[0] : s.icon[1]} selected={section === s.key} onPress={() => go(s.key)} />
          ))}
        </ScrollView>
      </View>
      <View style={styles.fill}>{body}</View>
    </View>
  );
}

/** Shown while deliveries are paused campus-wide, so nobody forgets to switch them back on. */
function PauseFlag() {
  const t = useTheme();
  const paused = useOps((s) => s.deliveriesPaused);
  if (!paused) return null;
  return (
    <View style={[styles.flag, { backgroundColor: t.dangerSoft }]}>
      <Icon name="pause-circle" size={14} color="danger" />
      <Text variant="smallStrong" color="danger" style={{ fontSize: 12 }}>
        Deliveries paused
      </Text>
    </View>
  );
}

function Sidebar({ section, go, counts }: { section: Section; go: (s: Section) => void; counts: Partial<Record<Section, number>> }) {
  const signOut = useSession((s) => s.signOut);
  return (
    <View style={styles.sidebar}>
      <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <Stripes color="rgba(255,255,255,0.03)" />
      <ScrollView contentContainerStyle={styles.sideScroll} showsVerticalScrollIndicator={false}>
        <View style={styles.inline}>
          {/* The team's own tool, so it wears the company's mark: CaChi Cloud runs Campus Hub. */}
          <View style={[styles.logo, { backgroundColor: palette.cachi }]}>
            <CaChiMark size={24} white />
          </View>
          <View>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, lineHeight: 20, color: '#fff' }}>campus hub</Text>
            <View style={styles.opsPill}>
              <Text variant="caption" style={{ color: '#0D0C1D', fontSize: 9 }}>
                ops · RSU
              </Text>
            </View>
          </View>
        </View>
        <View style={{ gap: 4 }}>
          {SECTIONS.map((s) => {
            const on = s.key === section;
            const badge = counts[s.key];
            return (
              <Tap key={s.key} scaleTo={0.97} onPress={() => go(s.key)} accessibilityRole="link" accessibilityLabel={s.label} aria-selected={on} style={styles.navItem}>
                {on && <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius.lg }]} />}
                <Icon name={on ? s.icon[0] : s.icon[1]} size={20} tint={on ? '#fff' : 'rgba(255,255,255,0.65)'} />
                <Text variant="bodyStrong" style={{ flex: 1, color: on ? '#fff' : 'rgba(255,255,255,0.85)' }}>
                  {s.label}
                </Text>
                {!!badge && (
                  <View style={[styles.count, { backgroundColor: s.key === 'orders' || s.key === 'incidents' ? palette.red : palette.volt }]}>
                    <Text variant="caption" style={{ color: s.key === 'orders' || s.key === 'incidents' ? '#fff' : '#0D0C1D', fontSize: 10, letterSpacing: 0 }}>
                      {badge}
                    </Text>
                  </View>
                )}
              </Tap>
            );
          })}
        </View>
      </ScrollView>
      <View style={styles.sideFooter}>
        <View style={styles.inline}>
          <Octagon initials={opsMe.initials} size={38} />
          <View style={{ flex: 1 }}>
            <Text variant="smallStrong" style={{ color: '#fff' }} numberOfLines={1}>
              {opsMe.name}
            </Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12 }} numberOfLines={1}>
              {opsMe.role}
            </Text>
          </View>
        </View>
        <ThemeButton variant="sidebar" />
        <Tap
          onPress={() => {
            signOut('ops');
            router.replace(Platform.OS === 'web' ? '/welcome' : '/me');
          }}
          accessibilityRole="button"
          style={styles.inline}>
          <Icon name="log-out-outline" size={16} tint="rgba(255,255,255,0.75)" />
          <Text variant="smallStrong" style={{ color: 'rgba(255,255,255,0.75)' }}>
            Log out
          </Text>
        </Tap>
      </View>
    </View>
  );
}

function TopBar({ title }: { title: string }) {
  const t = useTheme();
  return (
    <View style={[styles.topbar, { borderColor: t.border, backgroundColor: t.surface }]}>
      <Text variant="h3" style={{ flex: 1 }}>
        {title}
      </Text>
      <PauseFlag />
      <View style={[styles.flag, { backgroundColor: t.successSoft }]}>
        <View style={[styles.dot, { backgroundColor: t.success }]} />
        <Text variant="smallStrong" color="success" style={{ fontSize: 12 }}>
          Rivers State University · live
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flex: 1, flexDirection: 'row' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  phoneHead: { paddingHorizontal: 14, paddingBottom: 10, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  sidebar: { width: 256, overflow: 'hidden' },
  sideScroll: { padding: 16, gap: 22 },
  opsPill: { alignSelf: 'flex-start', marginTop: 3, paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill, backgroundColor: palette.volt },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius.lg },
  count: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  sideFooter: { padding: 16, gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  topbar: { height: 64, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 24, borderBottomWidth: StyleSheet.hairlineWidth },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
