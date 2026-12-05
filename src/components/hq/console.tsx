import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CaChiMark } from '@/components/brand/cachi';
import { Chapters } from '@/components/hq/chapters';
import { FeatureFlags } from '@/components/hq/flags';
import { Messaging } from '@/components/hq/messaging';
import { Money } from '@/components/hq/money';
import { Overview } from '@/components/hq/overview';
import { Partners } from '@/components/hq/partners';
import { People } from '@/components/hq/people';
import { Safety } from '@/components/hq/safety';
import { System } from '@/components/hq/system';
import { MARK_TILE, MONO } from '@/components/hq/ui';
import { ThemeButton } from '@/components/theme-menu';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Octagon } from '@/components/ui/octagon';
import { SelectMenu } from '@/components/ui/select-menu';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { hqMe, type HqSection } from '@/data/hq';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { useHq } from '@/store/hq';
import { useSession } from '@/store/session';
import { cachi, cachiGlow, cachiNight, COMPANY_SCOPE } from '@/theme/company';
import { fonts, radius } from '@/theme/tokens';
import { ThemeScope, useTheme } from '@/theme/use-theme';

type SectionDef = { key: HqSection; label: string; icon: [IconName, IconName] };

const GROUPS: { title: string; items: SectionDef[] }[] = [
  {
    title: 'Platform',
    items: [
      { key: 'overview', label: 'Overview', icon: ['grid', 'grid-outline'] },
      { key: 'chapters', label: 'Chapters', icon: ['school', 'school-outline'] },
      { key: 'flags', label: 'Feature flags', icon: ['flag', 'flag-outline'] },
    ],
  },
  {
    title: 'Operations',
    items: [
      { key: 'people', label: 'People & access', icon: ['people', 'people-outline'] },
      { key: 'money', label: 'Money', icon: ['cash', 'cash-outline'] },
      { key: 'partners', label: 'Vendors & runners', icon: ['storefront', 'storefront-outline'] },
    ],
  },
  {
    title: 'Trust',
    items: [
      { key: 'safety', label: 'Content & safety', icon: ['shield-checkmark', 'shield-checkmark-outline'] },
      { key: 'messaging', label: 'Messaging', icon: ['megaphone', 'megaphone-outline'] },
      { key: 'system', label: 'System & audit', icon: ['pulse', 'pulse-outline'] },
    ],
  },
];
const SECTIONS = GROUPS.flatMap((g) => g.items);
const isSection = (s?: string): s is HqSection => SECTIONS.some((x) => x.key === s);

/** What's waiting in each queue (badges beside the sections). */
export function useHqCounts(): Partial<Record<HqSection, number>> {
  const partners = useHq((s) => s.partners);
  const moderation = useHq((s) => s.moderation);
  const refunds = useHq((s) => s.refunds);
  const payouts = useHq((s) => s.payouts);
  const services = useHq((s) => s.services);
  return {
    partners: partners.filter((p) => p.status === 'pending').length,
    safety: moderation.filter((m) => m.status === 'open' || m.appeal?.status === 'open').length,
    money: refunds.filter((r) => r.status === 'pending').length + payouts.filter((p) => p.status === 'failed').length,
    system: services.filter((s) => s.status === 'degraded' || s.status === 'down').length,
  };
}

/**
 * CaChi HQ: the company's control room above every campus. Chapters, feature flags per campus,
 * every account and its access, the money settings, vendor and runner approvals, moderation,
 * company-wide messaging, service health and the audit log of every HQ action. It wears CaChi's
 * own identity (blue, navy and the official mark), not a school's. Sample data until the backend
 * is live, and the top bar says so.
 */
export function HqConsole() {
  return (
    <ThemeScope.Provider value={COMPANY_SCOPE}>
      <Frame />
    </ThemeScope.Provider>
  );
}

function Frame() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const params = useLocalSearchParams<{ s?: string }>();
  const [section, setSection] = useState<HqSection>(isSection(params.s) ? params.s : 'overview');
  useOnChange(params.s, (s) => {
    if (isSection(s)) setSection(s);
  });
  const counts = useHqCounts();
  const go = (s: HqSection) => {
    setSection(s);
    router.setParams({ s });
  };
  const label = SECTIONS.find((x) => x.key === section)?.label ?? '';

  let body: ReactNode;
  switch (section) {
    case 'overview':
      body = <Overview go={go} counts={counts} />;
      break;
    case 'chapters':
      body = <Chapters />;
      break;
    case 'flags':
      body = <FeatureFlags />;
      break;
    case 'people':
      body = <People />;
      break;
    case 'money':
      body = <Money />;
      break;
    case 'partners':
      body = <Partners />;
      break;
    case 'safety':
      body = <Safety />;
      break;
    case 'messaging':
      body = <Messaging />;
      break;
    case 'system':
      body = <System />;
      break;
  }

  if (isDesktop) {
    return (
      <View style={[styles.row, { backgroundColor: t.background }]}>
        <Sidebar section={section} go={go} counts={counts} />
        <View style={styles.fill}>
          <View style={[styles.topbar, { borderColor: t.border, backgroundColor: t.surface }]}>
            <View style={{ flex: 1 }}>
              <Text variant="caption" color="textFaint" style={{ fontSize: 10 }}>
                CaChi HQ
              </Text>
              <Text variant="h3">{label}</Text>
            </View>
            <ScopeMenu />
            <SampleFlag />
            <EnvPill />
          </View>
          <View style={styles.fill}>{body}</View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: t.background }]}>
      <View style={[styles.phoneHead, { paddingTop: insets.top + 10, borderColor: t.border, backgroundColor: t.surfaceSolid }]}>
        <View style={styles.inline}>
          <View style={[styles.logo, MARK_TILE]}>
            <CaChiMark size={22} white />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="title">CaChi HQ</Text>
            <Text variant="small" color="textMuted" numberOfLines={1}>
              {hqMe.name}
            </Text>
          </View>
          <ThemeButton style={{ width: 34, height: 34, borderRadius: 17 }} />
          <LogOut />
        </View>
        <View style={[styles.inline, { flexWrap: 'wrap', gap: 8 }]}>
          <ScopeMenu />
          <SampleFlag />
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

function logOutNow(signOut: (p: 'hq') => void) {
  signOut('hq');
  router.replace(Platform.OS === 'web' ? '/welcome' : '/me');
}

function LogOut() {
  const signOut = useSession((s) => s.signOut);
  return (
    <Tap onPress={() => logOutNow(signOut)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Log out">
      <Icon name="log-out-outline" size={20} color="textMuted" />
    </Tap>
  );
}

/** Honest label: every figure in the console is sample data until the backend is live. */
function SampleFlag() {
  const t = useTheme();
  return (
    <View style={[styles.flag, { backgroundColor: t.warningSoft }]}>
      <Icon name="flask-outline" size={13} color="warning" />
      <Text variant="smallStrong" color="warning" style={{ fontSize: 12 }}>
        Sample data · backend not live
      </Text>
    </View>
  );
}

function EnvPill() {
  const t = useTheme();
  const chapters = useHq((s) => s.chapters);
  const live = chapters.filter((c) => c.status === 'live').length;
  return (
    <View style={[styles.flag, { backgroundColor: t.primarySoft }]}>
      <View style={[styles.dot, { backgroundColor: t.primary }]} />
      <Text variant="smallStrong" color="primary" style={{ fontSize: 12 }}>
        {chapters.length} chapters · {live} live
      </Text>
    </View>
  );
}

/** Which campus the whole console is looking at. */
function ScopeMenu() {
  const t = useTheme();
  const scope = useHq((s) => s.scope);
  const setScope = useHq((s) => s.setScope);
  const chapters = useHq((s) => s.chapters);
  const current = chapters.find((c) => c.id === scope);
  return (
    <SelectMenu
      title="Show"
      value={scope}
      onChange={setScope}
      options={[{ value: 'all', label: 'All campuses', icon: 'planet-outline', detail: `${chapters.length} chapters` }, ...chapters.map((c) => ({ value: c.id, label: c.short, icon: 'school-outline' as IconName, detail: c.name }))]}
      trigger={(open) => (
        <Tap onPress={open} accessibilityRole="button" accessibilityLabel={`Campus: ${current?.short ?? 'All campuses'}`} style={[styles.scope, { borderColor: t.border, backgroundColor: t.surfaceSolid }]}>
          <Icon name={current ? 'school-outline' : 'planet-outline'} size={15} color="primary" />
          <Text variant="smallStrong">{current ? current.short : 'All campuses'}</Text>
          <Icon name="chevron-down" size={14} color="textMuted" />
        </Tap>
      )}
    />
  );
}

function Sidebar({ section, go, counts }: { section: HqSection; go: (s: HqSection) => void; counts: Partial<Record<HqSection, number>> }) {
  const signOut = useSession((s) => s.signOut);
  return (
    <View style={styles.sidebar}>
      <LinearGradient colors={cachiNight} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.blueRule} />
      <ScrollView contentContainerStyle={styles.sideScroll} showsVerticalScrollIndicator={false}>
        <View style={styles.inline}>
          {/* The company's own tool: the official mark, white on CaChi blue, never recoloured. */}
          <View style={[styles.logo, MARK_TILE]}>
            <CaChiMark size={24} white />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.inline}>
              <Text style={{ fontFamily: fonts.display, fontSize: 19, lineHeight: 22, color: '#fff' }}>CaChi HQ</Text>
              <View style={styles.c3}>
                <Text style={{ fontFamily: MONO, fontSize: 10, lineHeight: 12, color: 'rgba(255,255,255,0.75)' }}>C3</Text>
              </View>
            </View>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>
              Campus Hub platform console
            </Text>
          </View>
        </View>
        {GROUPS.map((g) => (
          <View key={g.title} style={{ gap: 3 }}>
            <Text variant="caption" style={{ color: 'rgba(255,255,255,0.45)', fontSize: 10, paddingHorizontal: 12, marginBottom: 4 }}>
              {g.title}
            </Text>
            {g.items.map((s) => {
              const on = s.key === section;
              const badge = counts[s.key];
              return (
                <Tap key={s.key} scaleTo={0.98} onPress={() => go(s.key)} accessibilityRole="link" accessibilityLabel={s.label} aria-selected={on} style={styles.navItem}>
                  {on && <LinearGradient colors={cachiGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius.md }]} />}
                  <Icon name={on ? s.icon[0] : s.icon[1]} size={19} tint={on ? '#fff' : 'rgba(255,255,255,0.65)'} />
                  <Text variant="bodyStrong" style={{ flex: 1, fontSize: 14, color: on ? '#fff' : 'rgba(255,255,255,0.85)' }}>
                    {s.label}
                  </Text>
                  {!!badge && (
                    <View style={[styles.count, { backgroundColor: on ? '#fff' : s.key === 'system' ? '#F97066' : 'rgba(255,255,255,0.16)' }]}>
                      <Text variant="caption" style={{ color: on ? cachi.navy : '#fff', fontSize: 10, letterSpacing: 0 }}>
                        {badge}
                      </Text>
                    </View>
                  )}
                </Tap>
              );
            })}
          </View>
        ))}
      </ScrollView>
      <View style={styles.sideFooter}>
        <View style={styles.inline}>
          <Octagon initials={hqMe.initials} size={38} />
          <View style={{ flex: 1 }}>
            <Text variant="smallStrong" style={{ color: '#fff' }} numberOfLines={1}>
              {hqMe.name}
            </Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12 }} numberOfLines={1}>
              {hqMe.role}
            </Text>
          </View>
        </View>
        <ThemeButton variant="sidebar" />
        <Tap onPress={() => logOutNow(signOut)} accessibilityRole="button" style={styles.inline}>
          <Icon name="log-out-outline" size={16} tint="rgba(255,255,255,0.75)" />
          <Text variant="smallStrong" style={{ color: 'rgba(255,255,255,0.75)' }}>
            Log out
          </Text>
        </Tap>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flex: 1, flexDirection: 'row' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 38, height: 38, borderRadius: 12 },
  c3: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  phoneHead: { paddingHorizontal: 14, paddingBottom: 10, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  sidebar: { width: 264, overflow: 'hidden' },
  blueRule: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 3, backgroundColor: cachi.blue },
  sideScroll: { padding: 16, gap: 22 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 9, borderRadius: radius.md },
  count: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  sideFooter: { padding: 16, gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  topbar: { height: 68, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 24, borderBottomWidth: StyleSheet.hairlineWidth },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  dot: { width: 8, height: 8, borderRadius: 4 },
  scope: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1 },
});
