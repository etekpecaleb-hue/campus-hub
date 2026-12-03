import { router, type Href } from 'expo-router';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';

import { ByCaChi } from '@/components/brand/cachi';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon, type IconName } from '@/components/ui/icon';
import { Screen } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/web/page';
import { useLayout } from '@/hooks/use-layout';
import { useSession } from '@/store/session';
import { useTheme } from '@/theme/use-theme';

const WAYS: { icon: IconName; title: string; detail: string; href: Href }[] = [
  { icon: 'school', title: 'Sign up as a student', detail: 'Your school email, or matric number and ID card', href: '/onboarding' },
  { icon: 'briefcase', title: 'Lecturer or staff', detail: 'Order to your office and reach your classes', href: '/join/staff' },
  { icon: 'storefront', title: 'Sell on campus', detail: 'Food spots, printers, stores and services', href: '/join/vendor' },
  { icon: 'bicycle', title: 'Deliver and earn', detail: 'Campus Runners are verified students, paid by Campus Hub', href: '/join/runner' },
];

/** The Profile tab for guests: the ways to join, logging in, and leaving guest mode. */
export function GuestMe() {
  const t = useTheme();
  const { isDesktop, bottomSpace } = useLayout();

  const leave = () => {
    useSession.getState().leaveGuest();
    router.replace(Platform.OS === 'web' ? '/welcome' : '/onboarding');
  };

  const body = (
    <View style={styles.body}>
      <View style={{ gap: 6 }}>
        <Text variant="caption" color="textMuted">
          Exploring as a guest
        </Text>
        <Text variant="display">Join Campus Hub</Text>
        <Text color="textMuted">The map, events and stores are open to everyone. Choose how you’ll use Campus Hub to open the rest.</Text>
      </View>
      <Card padded={false} style={{ overflow: 'hidden' }}>
        {WAYS.map((w, i) => (
          <Tap
            key={w.title}
            scaleTo={0.99}
            onPress={() => router.push(w.href)}
            accessibilityRole="link"
            style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
            <View style={[styles.rowIcon, { backgroundColor: t.primarySoft }]}>
              <Icon name={w.icon} size={20} color="primary" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{w.title}</Text>
              <Text variant="small" color="textMuted">
                {w.detail}
              </Text>
            </View>
            <Icon name="chevron-forward" size={18} color="textFaint" />
          </Tap>
        ))}
      </Card>
      <Button title="I already have an account — log in" variant="secondary" size="lg" full onPress={() => router.push('/login')} />
      <Tap onPress={leave} style={{ alignSelf: 'center', paddingVertical: 6 }}>
        <Text variant="smallStrong" color="textMuted">
          Leave guest mode
        </Text>
      </Tap>
      <ByCaChi />
    </View>
  );

  if (isDesktop) return <Page>{body}</Page>;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 24, paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
        {body}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { gap: 18, width: '100%', maxWidth: 560, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rowIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
