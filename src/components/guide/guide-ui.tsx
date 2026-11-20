import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/web/page';
import { entryNote, entryPlace, type GuideEntry } from '@/data/guide';
import { useLayout } from '@/hooks/use-layout';
import { useGuest, useSession } from '@/store/session';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * The guide's own frame. It's open to everyone — visitors with no account too — so on the website it
 * sits outside the student shell with a simple top bar; on phones it's a screen with a back button.
 */
export function GuideFrame({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  if (isDesktop) {
    return (
      <View style={{ flex: 1, backgroundColor: t.background }}>
        <GuideTopBar />
        <Page>{children}</Page>
      </View>
    );
  }
  return (
    <Screen>
      <Header title={title} subtitle={subtitle} />
      <ScrollView contentContainerStyle={styles.phoneScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </Screen>
  );
}

function GuideTopBar() {
  const t = useTheme();
  const signedIn = useSession((s) => s.student || s.staff);
  const guest = useGuest();
  return (
    <View style={[styles.bar, { backgroundColor: t.background, borderBottomColor: t.border }]}>
      <View style={styles.barInner}>
        <Tap onPress={() => router.navigate('/')} accessibilityRole="link" accessibilityLabel="Campus Hub home" style={styles.inline}>
          <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.logo}>
            <Icon name="planet" size={18} tint="#fff" />
          </LinearGradient>
          <Text style={{ fontFamily: fonts.display, fontSize: 19, color: t.text }}>campus hub</Text>
        </Tap>
        <Tap onPress={() => router.navigate('/guide')} accessibilityRole="link" style={[styles.inline, { gap: 6, marginLeft: 14 }]}>
          <Icon name="compass" size={16} color="primary" />
          <Text variant="bodyStrong">Campus guide</Text>
        </Tap>
        <View style={{ flex: 1 }} />
        {signedIn || guest ? (
          <Button title="Back to Campus Hub" size="sm" variant="secondary" icon="arrow-back" onPress={() => router.navigate('/')} />
        ) : (
          <View style={styles.inline}>
            <Button title="Log in" size="sm" variant="ghost" icon="log-in-outline" onPress={() => router.push('/login')} />
            <Button title="Join free" size="sm" variant="brand" onPress={() => router.push('/onboarding')} />
          </View>
        )}
      </View>
    </View>
  );
}

/** One place or office in a list: tap to open its page. Unconfirmed ones say so. */
export function EntryRow({ entry, detail }: { entry: GuideEntry; detail?: string }) {
  const t = useTheme();
  const note = entryNote(entry);
  const place = entryPlace(entry);
  const sub = detail ?? (place || entry.point ? (entry.where ?? entry.about) : entry.about);
  return (
    <Tap scaleTo={0.99} onPress={() => router.push(`/guide/${entry.id}`)} accessibilityRole="link" accessibilityLabel={`${entry.title}${note ? `, ${note}` : ''}`} style={styles.row}>
      <View style={[styles.emoji, { backgroundColor: t.surfaceAlt }]}>
        <Text style={{ fontSize: 20 }}>{entry.emoji}</Text>
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {entry.title}
        </Text>
        {!!sub && (
          <Text variant="small" color="textMuted" numberOfLines={1}>
            {sub}
          </Text>
        )}
        {note && (
          <View style={[styles.inline, { gap: 4 }]}>
            <Icon name="help-circle-outline" size={12} color="textFaint" />
            <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
              {note}
            </Text>
          </View>
        )}
      </View>
      <Icon name={place || entry.point ? 'location-outline' : 'chevron-forward'} size={16} color="textFaint" />
    </Tap>
  );
}

/** A titled card holding rows. */
export function GuideCard({ title, emoji, subtitle, children }: { title: string; emoji?: string; subtitle?: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={{ gap: 2 }}>
        <Text variant="h3">
          {emoji ? `${emoji}  ` : ''}
          {title}
        </Text>
        {subtitle && (
          <Text variant="small" color="textMuted">
            {subtitle}
          </Text>
        )}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  phoneScroll: { padding: 16, paddingBottom: 56, gap: 20 },
  bar: { borderBottomWidth: StyleSheet.hairlineWidth },
  barInner: { flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%', maxWidth: 1240, alignSelf: 'center', paddingHorizontal: 32, height: 64 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  emoji: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 10 },
});
