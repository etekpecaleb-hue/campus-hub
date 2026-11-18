import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** The company's public contact address (from the CaChi Cloud website). */
export const CONTACT_EMAIL = 'Cachicloud@gmail.com';

/**
 * A plain-language policy page (privacy, terms) for the website and the app. These are drafts for
 * the RSU pilot: have a Nigerian lawyer review them before launch, as the CaChi Cloud site notes too.
 */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.background }} contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 16 }, isDesktop && { paddingTop: 48 }]}>
      <View style={styles.column}>
        <Tap onPress={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))} accessibilityRole="button" style={styles.back}>
          <Icon name="arrow-back" size={16} color="textMuted" />
          <Text variant="smallStrong" color="textMuted">
            Campus Hub
          </Text>
        </Tap>
        <Text variant="display">{title}</Text>
        <View style={[styles.draft, { backgroundColor: t.warningSoft }]}>
          <Icon name="document-text-outline" size={16} color="warning" />
          <Text variant="small" style={{ flex: 1 }}>
            Draft for the Rivers State University pilot, under legal review · last updated {updated}
          </Text>
        </View>
        {children}
        <Text variant="small" color="textFaint">
          Campus Hub is made by CaChi Cloud (C3). Questions: {CONTACT_EMAIL}, or chat with Campus Hub Support in the app.
        </Text>
      </View>
    </ScrollView>
  );
}

/** A numbered section of a policy page. */
export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text variant="h3">{title}</Text>
      {children}
    </View>
  );
}

/** One paragraph, or a bullet when `bullet` is set. */
export function P({ children, bullet }: { children: ReactNode; bullet?: boolean }) {
  if (!bullet) return <Text style={{ lineHeight: 23 }}>{children}</Text>;
  return (
    <View style={styles.bullet}>
      <Text style={{ lineHeight: 23 }}>•</Text>
      <Text style={{ flex: 1, lineHeight: 23 }}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 20, paddingBottom: 64 },
  column: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 22 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  draft: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, borderRadius: radius.md },
  bullet: { flexDirection: 'row', gap: 10, paddingLeft: 4 },
});
