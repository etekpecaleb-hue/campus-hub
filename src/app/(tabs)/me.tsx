import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Switch, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Divider, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Grid } from '@/components/web/grid';
import { Page } from '@/components/web/page';
import { placeById } from '@/data/campus';
import { photos } from '@/data/photos';
import { me } from '@/data/user';
import { useLayout } from '@/hooks/use-layout';
import { describeDrift, formatUtcOffset, SOURCE_LABEL, syncClock, useClock } from '@/lib/clock';
import { clockTime, naira } from '@/lib/format';
import { useNow } from '@/hooks/use-now';
import { useOrders } from '@/store/orders';
import { useSettings, type Plan, type ThemePref } from '@/store/settings';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const PLANS: { key: Plan; name: string; price: string; tagline: string; perks: string[] }[] = [
  { key: 'free', name: 'Free', price: '₦0', tagline: 'Everything you need', perks: ['Order, chat & post', 'Join any community', 'Standard fees'] },
  {
    key: 'plus',
    name: 'Plus',
    price: '₦800/mo',
    tagline: 'Pays for itself',
    perks: ['No service fee from ₦3k', '₦100 off every delivery', 'Fewer ads · profile themes'],
  },
  { key: 'max', name: 'Max', price: '₦2,000/mo', tagline: 'The full campus life', perks: ['Zero fees, free delivery', 'No ads · priority runners', 'Event presales & AI study help'] },
];

const THEME_NEXT: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };
const THEME_LABEL: Record<ThemePref, string> = { system: 'Automatic', light: 'Light', dark: 'Dark' };

export default function MeScreen() {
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
  const orders = useOrders((s) => s.orders);
  const saved = orders.reduce((n, o) => n + o.quote.savings, 0);
  const coverH = isDesktop ? 200 : 140;
  const avatar = isDesktop ? 112 : 84;

  return (
    <Animated.View entering={FadeInDown.springify().damping(18)} style={[styles.profile, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Photo id={photos.campusAerial} requestWidth={isDesktop ? 1100 : 420} requestHeight={coverH} height={coverH} fallbackGradient="dusk">
        <LinearGradient colors={['rgba(255,90,31,0.25)', 'rgba(42,20,48,0.85)']} style={StyleSheet.absoluteFill} />
        <Stripes color="rgba(255,255,255,0.05)" />
        <View style={styles.coverBadge}>
          <Badge label="Crestview University" tone="inverse" icon="school" />
        </View>
      </Photo>
      <View style={[styles.profileBody, { paddingHorizontal: isDesktop ? 28 : 16 }]}>
        <View style={[styles.avatarWrap, { marginTop: -avatar / 2 }]}>
          <Avatar photo={photos.tobi} initials={me.initials} size={avatar} ring />
        </View>
        <View style={[styles.identity, isDesktop && styles.identityDesk]}>
          <View style={{ flex: 1, gap: 6 }}>
            <View style={styles.inline}>
              <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 32 : 26, color: t.text }}>
                {me.firstName} {me.lastName}
              </Text>
              <Icon name="shield-checkmark" size={20} tint={t.primary} />
            </View>
            <Text color="textMuted">
              @tobi.dev · {me.department} · {me.level} · {placeById(me.hostelPlaceId).name}
            </Text>
            <View style={[styles.inline, { flexWrap: 'wrap', gap: 6 }]}>
              {me.interests.map((i) => (
                <View key={i} style={[styles.interest, { backgroundColor: t.primarySoft }]}>
                  <Text variant="smallStrong" color="primary" style={{ fontSize: 12 }}>
                    #{i}
                  </Text>
                </View>
              ))}
            </View>
          </View>
          <View style={[styles.inline, { gap: 8 }]}>
            <Button title="Edit profile" icon="create-outline" size="sm" variant="secondary" onPress={() => toast('Profile editing lands with sign-up in build 4', '✏️')} />
            <Button title="Share" icon="share-social-outline" size="sm" variant="brand" onPress={() => toast('Profile link copied', '🔗')} />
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
  const t = useTheme();
  const plan = useSettings((s) => s.plan);
  const setPlan = useSettings((s) => s.setPlan);

  return (
    <View style={{ gap: 14 }}>
      <View style={styles.between}>
        <View>
          <Text variant="h2">Your plan</Text>
          <Text variant="small" color="textMuted">
            Switch anytime — prices in naira, billed monthly or by semester.
          </Text>
        </View>
      </View>
      <Grid minItemWidth={260} maxColumns={3} gap={16}>
        {PLANS.map((p) => {
          const current = p.key === plan;
          const dark = p.key !== 'free';
          const content = (
            <>
              {p.key === 'plus' && (
                <>
                  <View style={[styles.glow, { backgroundColor: palette.ember, width: 220, height: 220, right: -80, top: -100, opacity: 0.5 }]} />
                  <Stripes color="rgba(255,255,255,0.045)" />
                </>
              )}
              {p.key === 'max' && <Stripes color="rgba(255,255,255,0.08)" />}
              <View style={styles.between}>
                <Text variant="h3" style={{ color: dark ? '#fff' : t.text }}>
                  Hub {p.name}
                </Text>
                {current ? (
                  <Badge label="Current" tone="accent" />
                ) : p.key === 'plus' ? (
                  <Badge label="Most popular" tone="accent" icon="flame" />
                ) : null}
              </View>
              <Text style={{ fontFamily: fonts.display, fontSize: 30, color: dark ? '#fff' : t.text }}>{p.price}</Text>
              <Text variant="smallStrong" style={{ color: dark ? 'rgba(255,255,255,0.8)' : t.textMuted }}>
                {p.tagline}
              </Text>
              <View style={{ gap: 6, flex: 1 }}>
                {p.perks.map((perk) => (
                  <View key={perk} style={styles.inline}>
                    <Icon name="checkmark-circle" size={16} tint={dark ? palette.volt : t.primary} />
                    <Text variant="small" style={{ color: dark ? '#fff' : t.text }}>
                      {perk}
                    </Text>
                  </View>
                ))}
              </View>
              <Button
                title={current ? 'Your current plan' : `Switch to ${p.name}`}
                variant={current ? 'secondary' : dark ? 'accent' : 'inverse'}
                disabled={current}
                full
                onPress={() => {
                  setPlan(p.key);
                  if (p.key !== 'free') toast(`Hub ${p.name} activated (prototype)`, p.key === 'max' ? '👑' : '⚡');
                }}
              />
            </>
          );
          return p.key === 'free' ? (
            <View key={p.key} style={[styles.plan, { backgroundColor: t.surface, borderColor: current ? t.primary : t.border }]}>
              {content}
            </View>
          ) : (
            <LinearGradient
              key={p.key}
              colors={p.key === 'plus' ? inkGlow : brandGlow}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.plan, { borderColor: current ? palette.volt : 'transparent' }]}>
              {content}
            </LinearGradient>
          );
        })}
      </Grid>
    </View>
  );
}

function SettingsSection() {
  const t = useTheme();
  const { dataSaver, toggleDataSaver, themePref, setThemePref } = useSettings();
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
        <MenuRow
          icon="leaf-outline"
          label="Data Saver"
          detail="Lighter images, no video autoplay"
          right={<Switch value={dataSaver} onValueChange={toggleDataSaver} trackColor={{ true: t.primary, false: t.surfaceAlt }} thumbColor="#fff" />}
        />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="contrast-outline" label="Appearance" detail={THEME_LABEL[themePref]} onPress={() => setThemePref(THEME_NEXT[themePref])} />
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
        <MenuRow icon="card-outline" label="Payment methods" detail="Cards, bank transfer, USSD" onPress={() => toast('Saved cards & bank accounts live here', '💳')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="briefcase-outline" label="Switch to vendor dashboard" detail="Iya Basira’s Kitchen · prototype" onPress={() => router.push('/business')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="shield-outline" label="Safety & help" detail="Report, block, support" onPress={() => toast('Report, block & support centre', '🛟')} />
        <Divider style={{ marginLeft: 60 }} />
        <MenuRow icon="log-out-outline" label="Sign out" detail="Prototype: replays sign-up & student verification" onPress={() => router.push('/onboarding')} />
      </View>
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
  glow: { position: 'absolute', borderRadius: 999 },
  plan: { borderRadius: radius.xxl, borderWidth: 2, padding: 20, gap: 10, overflow: 'hidden', minHeight: 300 },
  menu: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  menuIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
