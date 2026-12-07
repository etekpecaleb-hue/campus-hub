import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import type { Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { campus } from '@/data/campus';
import { EVENT_CATEGORIES } from '@/data/events';
import { useLayout } from '@/hooks/use-layout';
import { PORTALS, type Portal } from '@/lib/backend';
import { campusWhen, TicketsError, ticketsMessage, type EventCategoryName, type EventStatus, type HostKind } from '@/lib/tickets';
import type { GradientName } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Organiser screens run as whichever portal opened them (`?as=`): SUG, staff, or a student club admin. */
export const portalFrom = (value: string | undefined, fallback: Portal = 'sug'): Portal => (PORTALS as readonly string[]).includes(value ?? '') ? (value as Portal) : fallback;

export const HOSTS: HostKind[] = ['sug-ug', 'sug-pg', 'staff', 'community', 'campus'];
export const hostFrom = (value: string | undefined, portal: Portal): HostKind =>
  HOSTS.includes(value as HostKind) ? (value as HostKind) : portal === 'staff' ? 'staff' : portal === 'student' ? 'community' : 'sug-ug';

export const STATUS: Record<EventStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  review: { label: 'Waiting for review', tone: 'warning' },
  published: { label: 'On sale', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

export const CATEGORIES = EVENT_CATEGORIES.filter((c): c is { key: EventCategoryName; emoji: string } => c.key !== 'All');

/** A cover that fits the category until events get photo uploads (README → Events: follow-ups). */
export const CATEGORY_GRADIENT: Record<EventCategoryName, GradientName> = { Social: 'coral', Tech: 'night', Sports: 'ember', Culture: 'raspberry', Careers: 'dusk' };

/** "Fri 12 Dec · 7:00 PM" for a server timestamp, on the campus clock. */
export function whenLabel(iso: string) {
  const w = campusWhen(Date.parse(iso), campus.utcOffsetMin);
  return `${w.date} · ${w.time}`;
}

export const num = (v: number | string | null | undefined) => Number(v ?? 0);

/** Full-screen organiser page: a header with a way back, and a centred column that widens on desktop. */
export function OrganiseFrame({ title, subtitle, right, back, wide, children }: { title: string; subtitle?: string; right?: ReactNode; back?: () => void; wide?: boolean; children: ReactNode }) {
  const { isDesktop } = useLayout();
  return (
    <Screen>
      <Header title={title} subtitle={subtitle} right={right} onBack={back ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.scroll, isDesktop && styles.scrollDesk]} keyboardShouldPersistTaps="handled">
        <View style={[styles.column, { maxWidth: wide && isDesktop ? 1080 : 640 }]}>{children}</View>
      </ScrollView>
    </Screen>
  );
}

/** Loading, refusal and sign-in states for organiser screens. */
export function RemoteState({ loading, error, portal, onRetry }: { loading: boolean; error: unknown; portal: Portal; onRetry: () => void }) {
  const t = useTheme();
  if (loading) return <ActivityIndicator style={{ marginTop: 48 }} color={t.primary} />;
  const code = error instanceof TicketsError ? error.code : '';
  const signIn = code === 'sign_in_required';
  const icon: IconName = signIn ? 'person-circle-outline' : code === 'offline' ? 'cloud-offline-outline' : 'alert-circle-outline';
  return (
    <View style={styles.state}>
      <Icon name={icon} size={36} color="textMuted" />
      <Text variant="h3" center>
        {signIn ? 'Sign in to carry on' : code === 'offline' ? 'No connection' : 'Couldn’t load this'}
      </Text>
      <Text color="textMuted" center>
        {signIn ? 'Organising events uses the account you signed in with on this portal.' : ticketsMessage(error)}
      </Text>
      {signIn ? (
        <Button title="Sign in" icon="log-in-outline" variant="brand" onPress={() => router.push({ pathname: '/login', params: { portal } })} />
      ) : (
        <Button title="Try again" icon="refresh" variant="secondary" onPress={onRetry} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 48 },
  scrollDesk: { paddingHorizontal: 32, paddingTop: 12 },
  column: { width: '100%', alignSelf: 'center', gap: 18 },
  state: { alignItems: 'center', gap: 10, paddingVertical: 32, maxWidth: 420, alignSelf: 'center' },
});
