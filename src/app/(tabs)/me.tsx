import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { GuestMe } from '@/components/guest/guest-me';
import { PlanCard } from '@/components/plans/plan-card';
import { EditProfileSheet } from '@/components/profile/edit-profile-sheet';
import { PaymentMethodsSheet } from '@/components/profile/payment-methods-sheet';
import { PrivacySheet } from '@/components/profile/privacy-sheet';
import { SafetySheet } from '@/components/profile/safety-sheet';
import { shareLink } from '@/components/share-sheet';
import { THEME_LABEL, ThemeMenu } from '@/components/theme-menu';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { CircleButton, Divider, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { Grid } from '@/components/web/grid';
import { Page } from '@/components/web/page';
import { placeById } from '@/data/campus';
import { photos } from '@/data/photos';
import { PLANS } from '@/data/plans';
import { me } from '@/data/user';
import { useLayout } from '@/hooks/use-layout';
import { describeDrift, formatUtcOffset, SOURCE_LABEL, syncClock, useClock } from '@/lib/clock';
import { clockTime, naira } from '@/lib/format';
import { profileLink } from '@/lib/share';
import { useNow } from '@/hooks/use-now';
import { useOrders } from '@/store/orders';
import { useGuest, useSession } from '@/store/session';
import { initialsOf, useProfile } from '@/store/profile';
import { useSettings } from '@/store/settings';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';


/** Guests get the ways to join here instead of a profile. */
export default function MeRoute() {
  const guest = useGuest();
  return guest ? <GuestMe /> : <MeScreen />;
}

function MeScreen() {
  const { isDesktop, bottomSpace } = useLayout();
  const body = (
    <>
      <ProfileHeader />
      <PlanSection />
      <SettingsSection />
    </>
  );
  if (isDesktop) return <Page>{body}</Page>;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 22, paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
        {body}
      </ScrollView>
    </Screen>
  );
}

function ProfileHeader() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const profile = useProfile();
  const [editing, setEditing] = useState(false);
  const orders = useOrders((s) => s.orders);
  const saved = orders.reduce((n, o) => n + o.quote.savings, 0);
  const coverH = isDesktop ? 200 : 140;
  const avatar = isDesktop ? 112 : 84;

  return (
    <Animated.View entering={FadeInDown.duration(220)} style={[styles.profile, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Photo id={photos.campusAerial} requestWidth={isDesktop ? 1100 : 420} requestHeight={coverH} height={coverH} fallbackGradient="dusk">
        <LinearGradient colors={['rgba(255,90,31,0.25)', 'rgba(42,20,48,0.85)']} style={StyleSheet.absoluteFill} />
        <Stripes color="rgba(255,255,255,0.05)" />
        <View style={styles.coverBadge}>
          <Badge label="Rivers State University" tone="inverse" icon="school" />
        </View>
        {/* Phones reach the profile from your photo, not a tab — so it gets a way back. */}
        {!isDesktop && (
          <View style={styles.coverBack}>
            <CircleButton icon="chevron-back" label="Back" variant="glass" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))} />
          </View>
        )}
      </Photo>
      <View style={[styles.profileBody, { paddingHorizontal: isDesktop ? 28 : 16 }]}>
        <View style={[styles.avatarWrap, { marginTop: -avatar / 2 }]}>
          <Avatar photo={profile.photo} initials={initialsOf(profile.firstName, profile.lastName)} size={avatar} ring />
        </View>
        <View style={[styles.identity, isDesktop && styles.identityDesk]}>
          <View style={{ flex: 1, gap: 6 }}>
            <View style={styles.inline}>
              <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 32 : 26, color: t.text }}>
                {profile.firstName} {profile.lastName}
              </Text>
              <Icon name="shield-checkmark" size={20} tint={t.trust} />
            </View>
            <Text color="textMuted">
              @tobi.dev · {me.department} · {me.level} · {placeById(profile.hostelPlaceId).name}
            </Text>
            {!!profile.bio && <Text>{profile.bio}</Text>}
            <View style={[styles.inline, { flexWrap: 'wrap', gap: 6 }]}>
              {profile.interests.map((i) => (
                <View key={i} style={[styles.interest, { backgroundColor: t.primarySoft }]}>
                  <Text variant="smallStrong" color="primary" style={{ fontSize: 12 }}>
                    #{i}
                  </Text>
                </View>
              ))}
            </View>
          </View>
          <View style={[styles.inline, { gap: 8 }]}>
            <Button title="Edit profile" icon="create-outline" size="sm" variant="secondary" onPress={() => setEditing(true)} />
            <Button title="Share" icon="share-social-outline" size="sm" variant="brand" onPress={() => shareLink({ title: `${profile.firstName} ${profile.lastName} on Campus Hub`, text: `Find me on Campus Hub — ${me.department}, ${me.level}`, url: profileLink(me.id) })} />
          </View>
        </View>
        <View style={[styles.stats, { borderColor: t.border }]}>
          <Stat value="48" label="Posts" />
          <Stat value="1.2k" label="Followers" />
          <Stat value="312" label="Following" />
          <Stat value={`${orders.length}`} label="Orders" onPress={() => router.push('/orders')} />
          <Stat value={naira(saved)} label="Saved" highlight />
        </View>
      </View>
      {editing && <EditProfileSheet onClose={() => setEditing(false)} />}
    </Animated.View>
  );
}

function Stat({ value, label, highlight, onPress }: { value: string; label: string; highlight?: boolean; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Tap onPress={onPress} disabled={!onPress} scaleTo={0.97} style={styles.stat}>
      <Text style={{ fontFamily: fonts.display, fontSize: 22, color: highlight ? t.primary : t.text }}>{value}</Text>
      <Text variant="small" color="textMuted">
        {label}
      </Text>
    </Tap>
  );
}

function PlanSection() {
  const plan = useSettings((s) => s.plan);
  return (
    <View style={{ gap: 14 }}>
      <View style={styles.between}>
        <View style={{ flex: 1 }}>
          <Text variant="h2">Your plan</Text>
          <Text variant="small" color="textMuted">
            Switch anytime — prices in naira, billed monthly or by semester.
          </Text>
        </View>
        <Button title="Compare plans" size="sm" variant="secondary" iconRight="arrow-forward" onPress={() => router.push('/plans')} />
      </View>
      <Grid minItemWidth={260} maxColumns={3} gap={16}>
        {PLANS.map((p) => (
          <PlanCard key={p.key} plan={p} billing="monthly" current={p.key === plan} onChoose={() => router.push({ pathname: '/plans', params: { choose: p.key } })} />
        ))}
      </Grid>
    </View>
  );
}

function SettingsSection() {
  const t = useTheme();
  const { dataSaver, toggleDataSaver } = useSettings();
  const [sheet, setSheet] = useState<'payments' | 'safety' | 'privacy' | null>(null);
  const clock = useClock();
  const now = useNow(30_000);
  const drift = describeDrift(clock.offsetMs);
  return (
    <View style={{ gap: 14 }}>
      <Text variant="h2">Settings</Text>
      <View style={[styles.menu, { backgroundColor: t.surface, borderColor: t.border }]}>
        <MenuRow icon="receipt-outline" label="My orders" detail="Track, rate & reorder" onPress={() => router.push('/orders')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="ticket-outline" label="My tickets" detail="Event tickets — they open offline at the gate" onPress={() => router.push('/tickets')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="library-outline" label="E-Library" detail="Saved files, downloads & reading progress" onPress={() => router.push('/library')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="bookmark-outline" label="Saved posts" detail="Posts you bookmarked in the feed" onPress={() => router.push({ pathname: '/feed', params: { saved: '1' } })} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="heart-outline" label="Saved for later" detail="Products you’re keeping an eye on" onPress={() => router.push({ pathname: '/market', params: { saved: '1' } })} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow
          icon="leaf-outline"
          label="Data Saver"
          detail="Lighter images, no video autoplay"
          right={<Toggle value={dataSaver} onValueChange={toggleDataSaver} />}
        />
        <Divider style={{ marginLeft: 60 }} />
        <ThemeMenu
          trigger={(open, pref) => (
            <MenuRow icon="contrast-outline" label="Appearance" detail={THEME_LABEL[pref]} onPress={open} right={<Icon name="chevron-expand" size={16} color="textFaint" />} />
          )}
        />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow
          icon="time-outline"
          label={`Clock · ${clockTime(now - clock.offsetMs)}`}
          detail={`${SOURCE_LABEL[clock.source]} · ${clock.timeZone} (${formatUtcOffset(clock.utcOffsetMin)})${drift === 'correct' ? ' · your phone is right' : ` · your phone is ${drift}`}`}
          onPress={() => {
            syncClock().then(() => toast('Clock re-synced with network time', '🕰️'));
          }}
        />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="card-outline" label="Payment methods" detail="Cards, bank transfer, USSD" onPress={() => setSheet('payments')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="briefcase-outline" label="Switch to vendor dashboard" detail="Iya Basira’s Kitchen · prototype" onPress={() => router.push('/business')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow
          icon="id-card-outline"
          label="Staff portal"
          detail="Lecturers and staff: order to the office, reach classes · prototype"
          onPress={() => {
            useSession.getState().signIn('staff');
            router.push('/staff');
          }}
        />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="lock-closed-outline" label="Privacy" detail="Last seen, read receipts, who can message you" onPress={() => setSheet('privacy')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="shield-outline" label="Safety & help" detail="Support chat, report, blocked people" onPress={() => setSheet('safety')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow
          icon="log-out-outline"
          label="Sign out"
          detail={Platform.OS === 'web' ? 'Back to the Campus Hub website' : 'Prototype: replays sign-up & verification'}
          onPress={() => {
            useSession.getState().signOut('student');
            router.replace(Platform.OS === 'web' ? '/welcome' : '/onboarding');
          }}
        />
      </View>
      {sheet === 'payments' && <PaymentMethodsSheet onClose={() => setSheet(null)} />}
      {sheet === 'safety' && <SafetySheet onClose={() => setSheet(null)} />}
      {sheet === 'privacy' && <PrivacySheet onClose={() => setSheet(null)} />}
    </View>
  );
}

function MenuRow({ icon, label, detail, onPress, right }: { icon: IconName; label: string; detail?: string; onPress?: () => void; right?: ReactNode }) {
  const t = useTheme();
  return (
    <Tap onPress={onPress} disabled={!onPress} scaleTo={0.99} style={styles.menuRow}>
      <View style={[styles.menuIcon, { backgroundColor: t.primarySoft }]}>
        <Icon name={icon} size={18} color="primary" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        {detail && (
          <Text variant="small" color="textMuted">
            {detail}
          </Text>
        )}
      </View>
      {right ?? <Icon name="chevron-forward" size={16} color="textFaint" />}
    </Tap>
  );
}

const styles = StyleSheet.create({
  coverBack: { position: 'absolute', top: 12, left: 12 },
  profile: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  coverBadge: { position: 'absolute', top: 14, right: 14 },
  profileBody: { paddingBottom: 18, gap: 14 },
  avatarWrap: { alignSelf: 'flex-start' },
  identity: { gap: 12 },
  identityDesk: { flexDirection: 'row', alignItems: 'flex-start' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  interest: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  stats: { flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14, gap: 4 },
  stat: { flexGrow: 1, minWidth: 90, gap: 0 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  menu: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  menuIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
