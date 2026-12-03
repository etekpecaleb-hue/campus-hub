import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ByCaChi } from '@/components/brand/cachi';
import { ChapterLogo } from '@/components/brand/chapter-logo';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { useSession, type Portal } from '@/store/session';
import { useTheme } from '@/theme/use-theme';

/**
 * The frame for the university's own portals (ICTC, SUG): the chapter logo, which office you're
 * signed in as, and log out. Content is one column on phones, two on desktop.
 */
export function OfficeShell({ portal, office, children }: { portal: Portal; office: string; children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const signOut = useSession((s) => s.signOut);
  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <View style={[styles.top, { paddingTop: insets.top + 10, borderColor: t.border, backgroundColor: t.surfaceSolid }]}>
        <View style={[styles.inner, styles.row]}>
          <ChapterLogo size={36} title={18} />
          <View style={[styles.office, { backgroundColor: t.violetSoft }]}>
            <Text variant="smallStrong" color="violet" numberOfLines={1} style={{ fontSize: 12 }}>
              {office}
            </Text>
          </View>
          <View style={{ flex: 1 }} />
          <Tap
            onPress={() => {
              signOut(portal);
              router.replace(Platform.OS === 'web' ? '/welcome' : '/me');
            }}
            accessibilityRole="button"
            style={styles.row}>
            <Icon name="log-out-outline" size={16} tint={t.textMuted} />
            {isDesktop && (
              <Text variant="smallStrong" color="textMuted">
                Log out
              </Text>
            )}
          </Tap>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingVertical: 24, paddingBottom: insets.bottom + 40 }}>
        <View style={[styles.inner, { gap: 20 }]}>
          {children}
          <ByCaChi />
        </View>
      </ScrollView>
    </View>
  );
}

/** Two columns on desktop (main + side), stacked on phones. */
export function OfficeColumns({ main, side }: { main: ReactNode; side: ReactNode }) {
  const { isDesktop } = useLayout();
  if (!isDesktop) {
    return (
      <View style={{ gap: 20 }}>
        {main}
        {side}
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 24, alignItems: 'flex-start' }}>
      <View style={{ flex: 1.3, gap: 20 }}>{main}</View>
      <View style={{ flex: 1, gap: 20 }}>{side}</View>
    </View>
  );
}

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  const t = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Text variant="small" color="textMuted">
        {label}
      </Text>
      <Text variant="h2">{value}</Text>
      {note && (
        <Text variant="small" color="textFaint" style={{ fontSize: 11 }}>
          {note}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  inner: { width: '100%', maxWidth: 1180, alignSelf: 'center', paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  office: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, flexShrink: 1 },
  stat: { flexGrow: 1, flexBasis: 150, gap: 2, padding: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
});
