import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemeButton } from '@/components/theme-menu';
import { ByCaChi } from '@/components/brand/cachi';
import { ChapterLogo } from '@/components/brand/chapter-logo';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Octagon } from '@/components/ui/octagon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { useSession, type Portal } from '@/store/session';
import { chapter } from '@/theme/chapter';
import { brandGlow, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export type ConsoleSection<K extends string> = { key: K; label: string; icon: [IconName, IconName]; badge?: number };

type Props<K extends string> = {
  portal: Portal;
  /** Shown under the logo and on phones: "ICTC portal", "SUG portal". */
  office: string;
  sections: ConsoleSection<K>[];
  section: K;
  go: (key: K) => void;
  person: { name: string; role: string; initials: string };
  /** Optional control in the top bar (e.g. the union switch). */
  topRight?: ReactNode;
  /** A short honesty label in the top bar, e.g. "Sample data until records are connected". */
  note?: string;
  children: ReactNode;
};

/**
 * The frame for the university's own portals (ICTC, SUG), built like the vendor and team consoles:
 * a navy sidebar with the chapter crest and sections on desktop, a header with section chips on
 * phones. The CaChi byline sits at the foot of the sidebar.
 */
export function OfficeConsole<K extends string>({ portal, office, sections, section, go, person, topRight, note, children }: Props<K>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const signOut = useSession((s) => s.signOut);
  const label = sections.find((s) => s.key === section)?.label ?? '';
  const logOut = () => {
    signOut(portal);
    router.replace(Platform.OS === 'web' ? '/welcome' : '/me');
  };

  if (!isDesktop) {
    return (
      <View style={[styles.fill, { backgroundColor: t.background }]}>
        <View style={[styles.phoneHead, { paddingTop: insets.top + 10, borderColor: t.border, backgroundColor: t.surfaceSolid }]}>
          <View style={styles.inline}>
            <View style={{ flex: 1 }}>
              <ChapterLogo size={34} title={17} />
            </View>
            <View style={[styles.officePill, { backgroundColor: t.violetSoft }]}>
              <Text variant="smallStrong" color="violet" style={{ fontSize: 11 }}>
                {office}
              </Text>
            </View>
            <ThemeButton style={{ width: 34, height: 34, borderRadius: 17 }} />
            <Tap onPress={logOut} hitSlop={10} accessibilityRole="button" accessibilityLabel="Log out">
              <Icon name="log-out-outline" size={20} color="textMuted" />
            </Tap>
          </View>
          {topRight}
          {!!note && (
            <View style={[styles.flag, { backgroundColor: t.warningSoft, alignSelf: 'flex-start' }]}>
              <Icon name="flask-outline" size={13} color="warning" />
              <Text variant="smallStrong" color="warning" style={{ fontSize: 11 }}>
                {note}
              </Text>
            </View>
          )}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {sections.map((s) => (
              <Chip key={s.key} label={s.badge ? `${s.label} ${s.badge}` : s.label} icon={section === s.key ? s.icon[0] : s.icon[1]} selected={section === s.key} onPress={() => go(s.key)} />
            ))}
          </ScrollView>
        </View>
        <View style={styles.fill}>{children}</View>
      </View>
    );
  }

  return (
    <View style={[styles.row, { backgroundColor: t.background }]}>
      <View style={styles.sidebar}>
        <LinearGradient colors={['#0B1430', chapter.colors.navy, '#2A1F5E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={styles.goldRule} />
        <ScrollView contentContainerStyle={styles.sideScroll} showsVerticalScrollIndicator={false}>
          <View style={{ gap: 10 }}>
            <ChapterLogo size={38} title={18} onDark />
            <View style={styles.officeTag}>
              <Text variant="caption" style={{ color: '#0E1530', fontSize: 9 }}>
                {office}
              </Text>
            </View>
          </View>
          <View style={{ gap: 4 }}>
            {sections.map((s) => {
              const on = s.key === section;
              return (
                <Tap key={s.key} scaleTo={0.97} onPress={() => go(s.key)} accessibilityRole="link" accessibilityLabel={s.label} aria-selected={on} style={styles.navItem}>
                  {on && <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius.lg }]} />}
                  <Icon name={on ? s.icon[0] : s.icon[1]} size={20} tint={on ? '#fff' : 'rgba(255,255,255,0.65)'} />
                  <Text variant="bodyStrong" style={{ flex: 1, color: on ? '#fff' : 'rgba(255,255,255,0.85)' }}>
                    {s.label}
                  </Text>
                  {!!s.badge && (
                    <View style={styles.count}>
                      <Text variant="caption" style={{ color: '#0E1530', fontSize: 10, letterSpacing: 0 }}>
                        {s.badge}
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
            <Octagon initials={person.initials} size={38} />
            <View style={{ flex: 1 }}>
              <Text variant="smallStrong" style={{ color: '#fff' }} numberOfLines={1}>
                {person.name}
              </Text>
              <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12 }} numberOfLines={1}>
                {person.role}
              </Text>
            </View>
          </View>
          <ThemeButton variant="sidebar" />
          <Tap onPress={logOut} accessibilityRole="button" style={styles.inline}>
            <Icon name="log-out-outline" size={16} tint="rgba(255,255,255,0.75)" />
            <Text variant="smallStrong" style={{ color: 'rgba(255,255,255,0.75)' }}>
              Log out
            </Text>
          </Tap>
          <ByCaChi onDark size={16} />
        </View>
      </View>
      <View style={styles.fill}>
        <View style={[styles.topbar, { borderColor: t.border, backgroundColor: t.surface }]}>
          <Text variant="h3" style={{ flex: 1 }}>
            {label}
          </Text>
          {topRight}
          {!!note && (
            <View style={[styles.flag, { backgroundColor: t.warningSoft }]}>
              <Icon name="flask-outline" size={13} color="warning" />
              <Text variant="smallStrong" color="warning" style={{ fontSize: 12 }}>
                {note}
              </Text>
            </View>
          )}
          <View style={[styles.flag, { backgroundColor: t.successSoft }]}>
            <View style={[styles.dot, { backgroundColor: t.success }]} />
            <Text variant="smallStrong" color="success" style={{ fontSize: 12 }}>
              {chapter.name} · {chapter.short} chapter
            </Text>
          </View>
        </View>
        <View style={styles.fill}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flex: 1, flexDirection: 'row' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  phoneHead: { paddingHorizontal: 14, paddingBottom: 10, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  officePill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill },
  sidebar: { width: 260, overflow: 'hidden' },
  goldRule: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 3, backgroundColor: chapter.colors.gold },
  sideScroll: { padding: 18, gap: 26 },
  officeTag: { alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: chapter.colors.gold },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius.lg },
  count: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, backgroundColor: chapter.colors.gold },
  sideFooter: { padding: 18, gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  topbar: { height: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 24, borderBottomWidth: StyleSheet.hairlineWidth },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
