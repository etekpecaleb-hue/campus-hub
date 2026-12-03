import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** What a guest can't open yet, and why — said plainly, so the lock reads as care rather than a paywall. */
type Lock = { icon: IconName; title: string; body: string; studentsOnly: boolean };

const LOCKS: { match: (path: string) => boolean; lock: Lock }[] = [
  {
    match: (p) => p.startsWith('/feed') || p.startsWith('/trends'),
    lock: { icon: 'flame', title: 'The campus feed is for students', body: 'Posts, stories and Trends come from verified RSU students and official accounts. Join to see them and post your own.', studentsOnly: true },
  },
  {
    match: (p) => p.startsWith('/chat') || p.startsWith('/community') || p.startsWith('/hub'),
    lock: { icon: 'chatbubbles', title: 'Chats are for verified students', body: 'Class groups, hostel chats and messages are only for people Campus Hub has checked.', studentsOnly: true },
  },
  {
    match: (p) => p.startsWith('/library'),
    lock: { icon: 'library', title: 'The library is for students', body: 'Past questions and notes for your courses, readable offline. Join with your school email or matric number.', studentsOnly: true },
  },
  {
    match: (p) => p.startsWith('/sell') || p.startsWith('/listing') || p.startsWith('/dues'),
    lock: { icon: 'people', title: 'This part is for students', body: 'Buying and selling between students, and paying dues, need a verified student account, so everyone knows who they’re dealing with.', studentsOnly: true },
  },
  {
    match: (p) => p.startsWith('/checkout') || p.startsWith('/order'),
    lock: { icon: 'bag-handle', title: 'Ordering needs an account', body: 'Your cart is saved. Campus Hub holds your money until the order is in your hands, so it needs to know who you are. Join or log in to check out.', studentsOnly: false },
  },
  {
    match: (p) => p.startsWith('/ticket'),
    lock: { icon: 'ticket', title: 'Tickets need an account', body: 'Your tickets live in your account, which is also how you’re refunded if an event is cancelled.', studentsOnly: false },
  },
  {
    match: (p) => p.startsWith('/notifications') || p.startsWith('/search') || p.startsWith('/announcements'),
    lock: { icon: 'person-circle', title: 'That needs an account', body: 'Search and alerts cover chats, people and posts, which are only for verified students.', studentsOnly: true },
  },
];

/** The lock for a route a guest can't open, or undefined when guests are welcome there. */
export const guestLockFor = (pathname: string) => LOCKS.find((l) => l.match(pathname))?.lock;

/**
 * Covers a locked screen for guests: what it is, why it's locked, and the way in. It sits over the
 * screen instead of replacing it, so navigation underneath keeps its place.
 */
export function GuestLock({ lock }: { lock: Lock }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <Animated.View entering={FadeIn.duration(220)} aria-modal style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: t.background }]}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 24) + 24 }]}>
        <View style={[styles.card, { backgroundColor: t.surfaceSolid, borderColor: t.border }]}>
          <View style={[styles.icon, { backgroundColor: t.primarySoft }]}>
            <Icon name={lock.icon} size={28} color="primary" />
          </View>
          <Text variant="h1" center>
            {lock.title}
          </Text>
          <Text color="textMuted" center>
            {lock.body}
          </Text>
          {lock.studentsOnly && (
            <View style={[styles.trust, { backgroundColor: t.trustSoft }]}>
              <Icon name="shield-checkmark" size={16} color="trust" />
              <Text variant="small" style={{ flex: 1 }}>
                Verified RSU students only — it keeps scammers and outsiders out.
              </Text>
            </View>
          )}
          <View style={{ gap: 10, alignSelf: 'stretch' }}>
            <Button title="Join as a student" variant="brand" size="lg" full iconRight="arrow-forward" onPress={() => router.push('/onboarding')} />
            <Button title="Log in" variant="secondary" size="lg" full onPress={() => router.push('/login')} />
          </View>
          <Tap onPress={() => router.push('/join/staff')}>
            <Text variant="smallStrong" color="primary" center>
              Lecturer or staff? Request a staff account
            </Text>
          </Tap>
          <Tap onPress={back} style={styles.inline}>
            <Icon name="arrow-back" size={16} color="textMuted" />
            <Text variant="smallStrong" color="textMuted">
              Keep exploring as a guest
            </Text>
          </Tap>
        </View>
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { zIndex: 100 },
  scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16 },
  card: { width: '100%', maxWidth: 460, borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 24, gap: 14, alignItems: 'center' },
  icon: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  trust: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg, alignSelf: 'stretch' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
});
