import { LinearGradient } from 'expo-linear-gradient';
import { router, type Href } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { Linking, ScrollView, StyleSheet, Text as RNText, View, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';

import { HeroBackdrop } from '@/components/landing/hero-backdrop';
import { ChapterLogo } from '@/components/brand/chapter-logo';
import { ByCaChi } from '@/components/brand/cachi';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Segmented } from '@/components/ui/segmented';
import { Stepper } from '@/components/ui/stepper';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { campus } from '@/data/campus';
import { COMMISSION_RATE, adPlans } from '@/data/business';
import { people } from '@/data/chat';
import { photos } from '@/data/photos';
import { useLayout } from '@/hooks/use-layout';
import { naira } from '@/lib/format';
import { AVG_DELIVERY_FEE, RUNNER_NO_SHOW_FEE, RUNNER_SHARE, runnerPay } from '@/lib/pricing';
import type { Portal } from '@/store/session';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const MAX_W = 1180;
type Anchor = 'students' | 'money' | 'runners' | 'vendors';

/** The public website: what Campus Hub is, plus the three doors in — students, vendors and runners. */
export default function Welcome() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const scroll = useRef<ScrollViewInstance>(null);
  // Section offsets, recorded from layout events and only read when a nav link is pressed.
  const anchors = useRef<Partial<Record<Anchor, number>>>({});
  const go = (a: Anchor) => scroll.current?.scrollTo({ y: Math.max(0, (anchors.current[a] ?? 0) - 72), animated: true });

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Nav onJump={go} />
      <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: 0 }}>
        <Hero />
        <Portals />
        <View onLayout={(e) => (anchors.current.students = e.nativeEvent.layout.y)}>
          <Doors />
        </View>
        <View onLayout={(e) => (anchors.current.money = e.nativeEvent.layout.y)}>
          <MoneyFlow />
        </View>
        <View onLayout={(e) => (anchors.current.runners = e.nativeEvent.layout.y)}>
          <Runners />
        </View>
        <View onLayout={(e) => (anchors.current.vendors = e.nativeEvent.layout.y)}>
          <Vendors />
        </View>
        <Networks />
        <Faq />
        <FinalCta />
        <Footer wide={isDesktop} />
      </ScrollView>
    </View>
  );
}

function Wrap({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ width: '100%', maxWidth: MAX_W, alignSelf: 'center', paddingHorizontal: 20 }, style]}>{children}</View>;
}

function Logo({ light }: { light?: boolean }) {
  return (
    <View style={styles.inline}>
      <ChapterLogo size={38} title={20} onDark={light} />
    </View>
  );
}

function Nav({ onJump }: { onJump: (a: Anchor) => void }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const links: { label: string; to: Anchor }[] = [
    { label: 'Students', to: 'students' },
    { label: 'How payment works', to: 'money' },
    { label: 'Runners', to: 'runners' },
    { label: 'Vendors', to: 'vendors' },
  ];
  return (
    <View style={[styles.nav, { backgroundColor: t.background, borderBottomColor: t.border }]}>
      <Wrap style={styles.navInner}>
        <Logo />
        {isDesktop && (
          <View style={[styles.inline, { gap: 26, marginLeft: 36 }]}>
            {links.map((l) => (
              <Tap key={l.label} onPress={() => onJump(l.to)}>
                <Text variant="bodyStrong" color="textMuted">
                  {l.label}
                </Text>
              </Tap>
            ))}
          </View>
        )}
        <View style={{ flex: 1 }} />
        <View style={styles.inline}>
          <Button title="Log in" size="sm" variant="ghost" icon="log-in-outline" onPress={() => router.push('/login')} />
          <Button title={isDesktop ? 'Join free' : 'Join'} size="sm" variant="brand" onPress={() => router.push('/onboarding')} />
        </View>
      </Wrap>
    </View>
  );
}

function Hero() {
  const { isDesktop } = useLayout();
  const crowd = ['amaka', 'chidi', 'zainab', 'seyi', 'kemi'].map((id) => people[id]);
  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      {/* Campus photos crossfading behind everything, under a dark wash. */}
      <HeroBackdrop />
      {/* Smaller glows on phones so the headline keeps its contrast. */}
      <View pointerEvents="none" style={[styles.glow, { backgroundColor: palette.ember, opacity: 0.22 }, isDesktop ? { width: 620, height: 620, right: -220, top: -260 } : { width: 300, height: 300, right: -150, top: -150 }]} />
      <View pointerEvents="none" style={[styles.glow, { backgroundColor: palette.raspberry, opacity: 0.2 }, isDesktop ? { width: 420, height: 420, left: -180, bottom: -220 } : { width: 260, height: 260, left: -140, bottom: -120 }]} />
      <Stripes color="rgba(255,255,255,0.035)" />
      <Wrap style={[styles.heroInner, isDesktop && { flexDirection: 'row', alignItems: 'center' }]}>
        <Animated.View entering={FadeInUp.duration(500)} style={{ flex: 1, gap: 22, maxWidth: 620 }}>
          <View style={styles.livePill}>
            <View style={[styles.dot, { backgroundColor: palette.volt }]} />
            <Text variant="smallStrong" style={{ color: '#fff' }}>
              Live at {campus.name} · more campuses soon
            </Text>
          </View>
          <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 60 : 42, lineHeight: isDesktop ? 64 : 45, color: '#fff', letterSpacing: -1.5 }}>
            Your whole campus.{'\n'}
            {/* Raw Text so it inherits the headline size instead of the body variant. */}
            <RNText style={{ color: palette.volt }}>One app.</RNText>
          </Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: isDesktop ? 19 : 16, lineHeight: isDesktop ? 29 : 25, color: 'rgba(255,255,255,0.82)' }}>
            Order food and services, chat with your department, buy event tickets, sell to other students and get every past question — and your money is
            held safely until the order is in your hands.
          </Text>
          <View style={[styles.inline, { flexWrap: 'wrap', gap: 12 }]}>
            <Button title="Join as a student" variant="brand" size="lg" iconRight="arrow-forward" onPress={() => router.push('/onboarding')} />
            <Button title="Log in" variant="secondary" size="lg" onPress={() => router.push({ pathname: '/login', params: { portal: 'student' } })} />
          </View>
          <View style={[styles.inline, { flexWrap: 'wrap', gap: 18 }]}>
            <TextLink label="Become a vendor" href="/join/vendor" light />
            <TextLink label="Earn as a runner" href="/join/runner" light />
            <TextLink label="Look around as a guest" href="/guest" light />
            <TextLink label="Campus guide" href="/guide" light />
          </View>
          <View style={[styles.inline, { gap: 12, marginTop: 4 }]}>
            <View style={{ flexDirection: 'row' }}>
              {crowd.map((p, i) => (
                <View key={p.id} style={{ marginLeft: i === 0 ? 0 : -10, borderRadius: 20, borderWidth: 2, borderColor: '#2A1430' }}>
                  <Avatar initials={p.initials} photo={p.avatar} size={34} />
                </View>
              ))}
            </View>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)', flexShrink: 1 }}>
              <Text variant="smallStrong" style={{ color: '#fff' }}>
                4,800 students
              </Text>{' '}
              · 62 vendors · 900+ deliveries a week
            </Text>
          </View>
        </Animated.View>
        <HeroVisual compact={!isDesktop} />
      </Wrap>
    </LinearGradient>
  );
}

/** Real photos with floating cards from the product: tracking, a ticket, a chat and a payout. */
function HeroVisual({ compact }: { compact: boolean }) {
  const t = useTheme();
  const w = compact ? 340 : 500;
  const s = compact ? 0.68 : 1;
  return (
    <View style={{ width: w, height: compact ? 330 : 500, alignSelf: 'center', pointerEvents: 'none' }}>
      <Photo id={photos.jollof} requestWidth={520} requestHeight={620} width={260 * s} height={320 * s} radius={28} style={[styles.shadow, { position: 'absolute', left: 120 * s, top: 40 * s, transform: [{ rotate: '4deg' }] }]} />
      <Photo id={photos.dance} requestWidth={360} requestHeight={440} width={170 * s} height={210 * s} radius={24} style={[styles.shadow, { position: 'absolute', left: 0, top: 210 * s, transform: [{ rotate: '-7deg' }] }]} />
      <Photo id={photos.studying} requestWidth={320} requestHeight={320} width={150 * s} height={150 * s} radius={24} style={[styles.shadow, { position: 'absolute', right: 0, top: 300 * s, transform: [{ rotate: '6deg' }] }]} />

      <Animated.View entering={FadeInDown.delay(250).duration(220)} style={[styles.float, styles.shadow, { backgroundColor: t.surface, left: compact ? 0 : -10, top: 10 * s, width: 230 * s + 20 }]}>
        <View style={styles.inline}>
          <View style={[styles.floatIcon, { backgroundColor: t.successSoft }]}>
            <Icon name="bicycle" size={16} color="success" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="smallStrong">Runner on the way</Text>
            <Text variant="small" color="textMuted" style={{ fontSize: 11 }}>
              Emeka · 6 min to Hostel A
            </Text>
          </View>
        </View>
        <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
          <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: '72%', height: '100%', borderRadius: 3 }} />
        </View>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(400).duration(220)} style={[styles.float, styles.shadow, { backgroundColor: t.surface, right: compact ? 0 : -6, top: 150 * s }]}>
        <View style={styles.inline}>
          <View style={[styles.floatIcon, { backgroundColor: t.primarySoft }]}>
            <Icon name="ticket" size={16} color="primary" />
          </View>
          <View>
            <Text variant="smallStrong">NACOSS Dinner</Text>
            <Text variant="small" color="textMuted" style={{ fontSize: 11 }}>
              2 × VIP · opens offline
            </Text>
          </View>
        </View>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(550).duration(220)} style={[styles.float, styles.shadow, { backgroundColor: palette.volt, left: compact ? 20 : 40, bottom: compact ? 4 : 18 }]}>
        <View style={styles.inline}>
          <Icon name="lock-open" size={16} tint="#0D0C1D" />
          <Text variant="smallStrong" style={{ color: '#0D0C1D' }}>
            Seal scanned · vendor & runner paid
          </Text>
        </View>
      </Animated.View>
    </View>
  );
}

const PORTAL_CARDS: { portal: Portal; title: string; detail: string; icon: IconName; join: { label: string; href: Href } }[] = [
  { portal: 'student', title: 'Student portal', detail: 'Orders, chats, events, tickets & the library', icon: 'school', join: { label: 'New? Join free', href: '/onboarding' } },
  { portal: 'staff', title: 'Staff portal', detail: 'Lecturers & staff: order to your office, reach classes', icon: 'briefcase', join: { label: 'Staff? Request access', href: '/join/staff' } },
  { portal: 'vendor', title: 'Vendor portal', detail: 'Live orders, menu, hours, ads & payouts', icon: 'storefront', join: { label: 'Not a vendor? Apply', href: '/join/vendor' } },
  { portal: 'runner', title: 'Runner portal', detail: 'Delivery jobs, seal scans & wallet', icon: 'bicycle', join: { label: 'Not a runner? Apply', href: '/join/runner' } },
];

/** The portal log-ins, floating over the bottom of the hero so they're the first thing you see. */
function Portals() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  return (
    <Wrap style={{ marginTop: isDesktop ? -46 : -30 }}>
      <View style={[styles.portalBar, styles.shadow, { backgroundColor: t.surface, borderColor: t.border }, isDesktop && { flexDirection: 'row' }]}>
        <View style={[styles.portalIntro, isDesktop && { width: 190 }]}>
          <Text variant="caption" color="primary">
            Log in
          </Text>
          <Text variant="h3">Choose your portal</Text>
        </View>
        {PORTAL_CARDS.map((p) => (
          <View
            key={p.portal}
            style={[
              styles.portalCard,
              isDesktop ? { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: t.border } : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border },
            ]}>
            <View style={styles.inline}>
              <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.portalIcon}>
                <Icon name={p.icon} size={18} tint="#fff" />
              </LinearGradient>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{p.title}</Text>
                <Text variant="small" color="textMuted">
                  {p.detail}
                </Text>
              </View>
            </View>
            <View style={[styles.inline, { gap: 14 }]}>
              <Button
                title="Log in"
                size="sm"
                variant={p.portal === 'student' ? 'brand' : 'inverse'}
                icon="log-in-outline"
                onPress={() => router.push({ pathname: '/login', params: { portal: p.portal } })}
              />
              <Tap onPress={() => router.push(p.join.href)}>
                <Text variant="smallStrong" color="primary">
                  {p.join.label}
                </Text>
              </Tap>
            </View>
          </View>
        ))}
      </View>
    </Wrap>
  );
}

function TextLink({ label, href, light }: { label: string; href: Href; light?: boolean }) {
  return (
    <Tap onPress={() => router.push(href)} style={styles.inline}>
      <Text variant="bodyStrong" style={{ color: light ? '#fff' : undefined }} color={light ? undefined : 'primary'}>
        {label}
      </Text>
      <Icon name="arrow-forward" size={16} tint={light ? '#fff' : undefined} color="primary" />
    </Tap>
  );
}

function SectionTitle({ eyebrow, title, subtitle, light, center }: { eyebrow: string; title: string; subtitle?: string; light?: boolean; center?: boolean }) {
  const { isDesktop } = useLayout();
  return (
    <View style={{ gap: 8, maxWidth: 720, alignSelf: center ? 'center' : 'flex-start' }}>
      <Text variant="caption" color="primary" center={center} style={light ? { color: palette.volt } : undefined}>
        {eyebrow}
      </Text>
      <Text center={center} style={{ fontFamily: fonts.display, fontSize: isDesktop ? 42 : 30, lineHeight: isDesktop ? 46 : 34, letterSpacing: -0.8 }} color={light ? undefined : 'text'}>
        <RNText style={light ? { color: '#fff' } : undefined}>{title}</RNText>
      </Text>
      {subtitle && (
        <Text center={center} style={{ fontSize: 17, lineHeight: 26, color: light ? 'rgba(255,255,255,0.8)' : undefined }} color={light ? undefined : 'textMuted'}>
          {subtitle}
        </Text>
      )}
    </View>
  );
}

const DOORS: { key: string; portal: Portal; portalName: string; title: string; pitch: string; photo: string; badge: string; icon: IconName; points: string[]; cta: string; href: Href }[] = [
  {
    key: 'students',
    portal: 'student',
    portalName: 'student',
    title: 'Students',
    pitch: 'Everything on campus, in your pocket',
    photo: photos.studying,
    badge: 'Free',
    icon: 'school',
    points: ['Order food, printing & laundry — track it live', 'Your class, department and hostel groups, already joined', 'Event tickets, dues, past questions and a student market'],
    cta: 'Join as a student',
    href: '/onboarding',
  },
  {
    key: 'vendors',
    portal: 'vendor',
    portalName: 'vendor',
    title: 'Vendors',
    pitch: 'Sell to every student on campus',
    photo: photos.suya,
    badge: `${Math.round(COMMISSION_RATE * 100)}% per order`,
    icon: 'storefront',
    points: ['No sign-up or monthly fee — only 6% when you sell', 'Your own dashboard: orders, menu, hours, ads, payouts', 'Paid the moment the student confirms — no fake transfer alerts'],
    cta: 'Become a vendor',
    href: '/join/vendor',
  },
  {
    key: 'runners',
    portal: 'runner',
    portalName: 'runner',
    title: 'Campus Runners',
    pitch: 'Earn between lectures',
    photo: photos.campusAerial,
    badge: `${naira(runnerPay(AVG_DELIVERY_FEE))}+ a drop`,
    icon: 'bicycle',
    points: ['Deliver around campus on foot, bicycle or bike', 'Paid by Campus Hub the second the student confirms', 'Pick your zones and hours — exams come first'],
    cta: 'Become a runner',
    href: '/join/runner',
  },
];

function Doors() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  return (
    <Wrap style={styles.section}>
      <SectionTitle eyebrow="Three ways in" title="One campus. Everyone wins." subtitle="Students order and connect, vendors sell to the whole campus, and runners earn by bringing it to the door." />
      <View style={[styles.doors, isDesktop && { flexDirection: 'row' }]}>
        {DOORS.map((d, i) => (
          <Animated.View key={d.key} entering={FadeInDown.delay(i * 90).duration(220)} style={[styles.door, { backgroundColor: t.surface, borderColor: t.border }, isDesktop && { flex: 1 }]}>
            <Photo id={d.photo} requestWidth={720} requestHeight={360} height={170} fallbackGradient="ember">
              <LinearGradient colors={['rgba(13,12,29,0)', 'rgba(13,12,29,0.7)']} style={StyleSheet.absoluteFill} />
              <View style={styles.doorTop}>
                <View style={[styles.doorIcon, { backgroundColor: '#fff' }]}>
                  <Icon name={d.icon} size={20} tint={palette.ember} />
                </View>
                <View style={[styles.doorBadge, { backgroundColor: palette.volt }]}>
                  <Text variant="smallStrong" style={{ color: '#0D0C1D', fontSize: 12 }}>
                    {d.badge}
                  </Text>
                </View>
              </View>
              <View style={styles.doorTitle}>
                <Text style={{ fontFamily: fonts.display, fontSize: 26, color: '#fff' }}>{d.title}</Text>
              </View>
            </Photo>
            <View style={{ padding: 20, gap: 14, flex: 1 }}>
              <Text variant="h3">{d.pitch}</Text>
              <View style={{ gap: 10, flex: 1 }}>
                {d.points.map((p) => (
                  <View key={p} style={[styles.inline, { alignItems: 'flex-start' }]}>
                    <Icon name="checkmark-circle" size={18} color="primary" />
                    <Text style={{ flex: 1 }}>{p}</Text>
                  </View>
                ))}
              </View>
              <Button title={d.cta} variant={i === 0 ? 'brand' : 'inverse'} full iconRight="arrow-forward" onPress={() => router.push(d.href)} />
              <Tap onPress={() => router.push({ pathname: '/login', params: { portal: d.portal } })} style={{ alignSelf: 'center' }}>
                <Text variant="smallStrong" color="primary">
                  Already in? Log in to the {d.portalName} portal
                </Text>
              </Tap>
            </View>
          </Animated.View>
        ))}
      </View>
    </Wrap>
  );
}

/** Worked example: one ₦5,500 delivery order, and exactly who gets what when the seal is scanned. */
function MoneyFlow() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const food = 5000;
  const delivery = 500;
  const service = 100;
  const vendor = Math.round(food * (1 - COMMISSION_RATE));
  const runner = runnerPay(delivery);
  const hub = food + delivery + service - vendor - runner;
  const total = food + delivery + service;
  const steps: { icon: IconName; title: string; body: string }[] = [
    { icon: 'card', title: 'You pay once', body: 'Card, bank transfer or USSD. Campus Hub holds the money — the vendor and runner can see it’s paid, but can’t touch it.' },
    { icon: 'shield-checkmark', title: 'Your bag is sealed', body: 'The vendor closes it with a numbered, tamper-evident seal and the runner scans it at pickup. Picking up yourself? You get a 4-digit code.' },
    { icon: 'scan', title: 'You scan it — everyone’s paid', body: 'Check the seal is unbroken and scan it. That pays the vendor (minus 6%) and the runner at the same second. Broken seal? Don’t accept it — you’re refunded in full.' },
  ];
  const split = [
    { label: 'Vendor', value: vendor, color: palette.ember, note: `food price − ${Math.round(COMMISSION_RATE * 100)}%` },
    { label: 'Runner', value: runner, color: '#22B07D', note: 'delivery fee, paid by Campus Hub' },
    { label: 'Campus Hub', value: hub, color: palette.cachi, note: 'commission + service fee' },
  ];
  return (
    <View style={{ backgroundColor: t.surfaceSunken }}>
      <Wrap style={styles.section}>
        <SectionTitle eyebrow="How payment works" title="Money moves only when the order is in your hands" subtitle="Vendors never pay runners and nobody chases anybody — one scan settles everything." />
        <View style={[{ gap: 16 }, isDesktop && { flexDirection: 'row' }]}>
          {steps.map((s, i) => (
            <View key={s.title} style={[styles.step, { backgroundColor: t.surface, borderColor: t.border }, isDesktop && { flex: 1 }]}>
              <View style={styles.inline}>
                <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.stepNum}>
                  <Text style={{ fontFamily: fonts.display, fontSize: 18, color: '#fff' }}>{i + 1}</Text>
                </LinearGradient>
                <Icon name={s.icon} size={22} color="trust" />
              </View>
              <Text variant="h3">{s.title}</Text>
              <Text color="textMuted">{s.body}</Text>
            </View>
          ))}
        </View>
        <View style={[styles.splitCard, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Text variant="bodyStrong">
            Example: {naira(food)} of food + {naira(delivery)} delivery + {naira(service)} service fee = {naira(total)} paid
          </Text>
          <View style={styles.splitBar}>
            {split.map((p) => (
              <View key={p.label} style={{ width: `${(p.value / total) * 100}%`, backgroundColor: p.color }} />
            ))}
          </View>
          <View style={[{ gap: 10 }, isDesktop && { flexDirection: 'row', gap: 28 }]}>
            {split.map((p) => (
              <View key={p.label} style={[styles.inline, { alignItems: 'flex-start' }]}>
                <View style={[styles.swatch, { backgroundColor: p.color }]} />
                <View>
                  <Text variant="bodyStrong">
                    {p.label} · {naira(p.value)}
                  </Text>
                  <Text variant="small" color="textMuted">
                    {p.note}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      </Wrap>
    </View>
  );
}

function Runners() {
  const { isDesktop } = useLayout();
  const [perDay, setPerDay] = useState(6);
  const [days, setDays] = useState<'3' | '5' | '6'>('5');
  const each = runnerPay(AVG_DELIVERY_FEE);
  const week = perDay * Number(days) * each;
  const perks: { icon: IconName; text: string }[] = [
    { icon: 'flash', text: 'Paid the second the student scans the seal — withdraw to any Nigerian bank, any time' },
    { icon: 'ribbon', text: 'Level up as you go: Trusted runners carry food, Gold keeps 88% of each fee, Campus Legends 90%' },
    { icon: 'shield-checkmark', text: 'Campus Hub pays you, not the vendor — nobody can owe you or “send it later”' },
    { icon: 'time', text: `Student not at the drop spot after 10 minutes? You still get ${naira(RUNNER_NO_SHOW_FEE)}` },
    { icon: 'map', text: 'Choose your zones and hours — switch off for exams with one tap' },
  ];
  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ overflow: 'hidden' }}>
      <View style={[styles.glow, { backgroundColor: '#22B07D', width: 420, height: 420, right: -160, top: -160, opacity: 0.25 }]} />
      <Stripes color="rgba(255,255,255,0.03)" />
      <Wrap style={[styles.section, isDesktop && { flexDirection: 'row', alignItems: 'center', gap: 48 }]}>
        <View style={{ flex: 1, gap: 22 }}>
          <SectionTitle light eyebrow="Campus Runners" title="Earn between lectures" subtitle="Pick up from campus vendors and deliver to hostels and faculties. You’re a verified student, paid by Campus Hub — never by the vendor." />
          <View style={{ gap: 12 }}>
            {perks.map((p) => (
              <View key={p.text} style={[styles.inline, { alignItems: 'flex-start' }]}>
                <View style={[styles.perkIcon, { backgroundColor: 'rgba(255,255,255,0.1)' }]}>
                  <Icon name={p.icon} size={16} tint={palette.volt} />
                </View>
                <Text style={{ color: 'rgba(255,255,255,0.88)', flex: 1 }}>{p.text}</Text>
              </View>
            ))}
          </View>
          <View style={styles.inline}>
            <Button title="Apply to be a runner" variant="accent" size="lg" iconRight="arrow-forward" onPress={() => router.push('/join/runner')} />
          </View>
        </View>
        <View style={[styles.calc, isDesktop && { width: 420 }]}>
          <Text variant="caption" style={{ color: palette.volt }}>
            Earnings estimate
          </Text>
          <View style={styles.between}>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong" style={{ color: '#fff' }}>
                Deliveries a day
              </Text>
              <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)' }}>
                Lunch and evening rushes are busiest
              </Text>
            </View>
            <Stepper removable={false} value={perDay} onIncrement={() => setPerDay((n) => Math.min(20, n + 1))} onDecrement={() => setPerDay((n) => Math.max(1, n - 1))} />
          </View>
          <View style={{ gap: 8 }}>
            <Text variant="bodyStrong" style={{ color: '#fff' }}>
              Days a week
            </Text>
            <Segmented<'3' | '5' | '6'>
              value={days}
              onChange={setDays}
              options={[
                { key: '3', label: '3 days' },
                { key: '5', label: '5 days' },
                { key: '6', label: '6 days' },
              ]}
            />
          </View>
          <View style={[styles.calcResult, { borderTopColor: 'rgba(255,255,255,0.15)' }]}>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.7)' }}>
              About
            </Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 44, lineHeight: 48, color: '#fff' }}>{naira(week)}</Text>
            <Text variant="smallStrong" style={{ color: palette.volt }}>
              a week · roughly {naira(Math.round(week * 4.3))} a month, plus tips
            </Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.6)', marginTop: 4 }}>
              Based on {naira(each)} per drop — {Math.round(RUNNER_SHARE * 100)}% of the average {naira(AVG_DELIVERY_FEE)} delivery fee, more as you level up. Tips are
              100% yours.
            </Text>
          </View>
        </View>
      </Wrap>
    </LinearGradient>
  );
}

function Vendors() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const cheapestAd = Math.min(...adPlans.map((p) => p.price));
  const features: { icon: IconName; title: string; body: string }[] = [
    { icon: 'notifications', title: 'Orders that ring', body: 'Accept, prepare, hand over — a live board built for rush hour.' },
    { icon: 'time', title: 'Your hours, every day', body: 'Set opening and closing times per day; students see “opens at 4 PM”.' },
    { icon: 'restaurant', title: 'Menu in seconds', body: 'Change prices, mark sold-out, add specials from your phone.' },
    { icon: 'megaphone', title: `Ads from ${naira(cheapestAd)}`, body: 'Sponsored spots and promoted posts that reach the right hostels.' },
  ];
  return (
    <Wrap style={[styles.section, isDesktop && { flexDirection: 'row', gap: 48, alignItems: 'flex-start' }]}>
      <View style={{ flex: 1, gap: 22 }}>
        <SectionTitle eyebrow="Vendors" title="Your shop in every student’s pocket" subtitle="Food spots, printers, laundries, salons, gadget stores — if students buy it, they can buy it from you on Campus Hub." />
        <View style={[styles.features, isDesktop && { flexDirection: 'row', flexWrap: 'wrap' }]}>
          {features.map((f) => (
            <View key={f.title} style={[styles.feature, { backgroundColor: t.surface, borderColor: t.border }, isDesktop && { width: '48%' }]}>
              <View style={[styles.perkIcon, { backgroundColor: t.primarySoft }]}>
                <Icon name={f.icon} size={18} color="primary" />
              </View>
              <Text variant="bodyStrong">{f.title}</Text>
              <Text variant="small" color="textMuted">
                {f.body}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.priceCard, isDesktop && { width: 380 }]}>
        <Stripes color="rgba(255,255,255,0.08)" />
        <Text variant="caption" style={{ color: '#fff' }}>
          Simple pricing
        </Text>
        <Text style={{ fontFamily: fonts.display, fontSize: 84, lineHeight: 86, color: '#fff' }}>{Math.round(COMMISSION_RATE * 100)}%</Text>
        <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: '#fff' }}>per completed order. That’s it.</Text>
        <View style={{ gap: 8, marginTop: 6 }}>
          {['No sign-up fee', 'No monthly fee', 'Runners are paid by Campus Hub, not you', 'Daily payouts to your bank'].map((x) => (
            <View key={x} style={styles.inline}>
              <Icon name="checkmark-circle" size={18} tint="#fff" />
              <Text variant="bodyStrong" style={{ color: '#fff' }}>
                {x}
              </Text>
            </View>
          ))}
        </View>
        <View style={{ gap: 10, marginTop: 10 }}>
          <Button title="Become a vendor" variant="inverse" full iconRight="arrow-forward" onPress={() => router.push('/join/vendor')} />
          <Button title="See the vendor dashboard" variant="secondary" full onPress={() => router.push('/business')} />
        </View>
      </LinearGradient>
    </Wrap>
  );
}

function Networks() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const items: { icon: IconName; title: string; body: string }[] = [
    { icon: 'cellular', title: 'Works on 3G', body: 'Light pages and compressed photos' },
    { icon: 'leaf', title: 'Data Saver, free', body: 'For every student, always' },
    { icon: 'cloud-offline', title: 'Offline tickets', body: 'Open at the gate with no data' },
    { icon: 'keypad', title: 'Pay by USSD', body: 'No internet needed to pay' },
    { icon: 'time', title: 'Network time', body: 'Right even when your phone isn’t' },
  ];
  return (
    <View style={{ backgroundColor: t.surfaceSunken }}>
      <Wrap style={[styles.section, { gap: 24 }]}>
        <SectionTitle center eyebrow="Built for our networks" title="Fast on a bad connection" />
        <View style={[styles.netRow, isDesktop && { flexDirection: 'row' }]}>
          {items.map((i) => (
            <View key={i.title} style={[styles.netItem, { backgroundColor: t.surface, borderColor: t.border }, isDesktop && { flex: 1 }]}>
              <Icon name={i.icon} size={24} color="primary" />
              <Text variant="bodyStrong" center>
                {i.title}
              </Text>
              <Text variant="small" color="textMuted" center>
                {i.body}
              </Text>
            </View>
          ))}
        </View>
      </Wrap>
    </View>
  );
}

const QUESTIONS: { q: string; a: string }[] = [
  { q: 'Is Campus Hub free for students?', a: 'Yes. Ordering, chats, communities, events and the library are free, with no subscriptions. You only pay a small service fee on orders and tickets.' },
  {
    q: 'How do I know nobody opened my food?',
    a: 'Every delivery leaves the kitchen in a bag closed with a numbered, tamper-evident seal. Your runner scans it at pickup and you scan it at the door. If it’s torn or the number doesn’t match, don’t accept it: you’re refunded in full and the runner is paused while we check their trip. Food and drinks only go with Trusted runners — verified students with a track record.',
  },
  {
    q: 'Can I choose my runner?',
    a: 'Yes. Pick “Let me choose” at checkout to see the nearby runners who offer, with their photo, rating and badge — or leave it on “Pick for me” and we send the best one. Favourite a runner and they get your next delivery first.',
  },
  {
    q: 'How do runners get paid?',
    a: 'By Campus Hub, not the vendor. The delivery fee is part of what the student pays upfront, and the runner’s share is released the moment the student scans the intact seal. Runners keep 85% of the fee, rising to 88% at Gold and 90% as a Campus Legend.',
  },
  { q: 'How do vendors get paid?', a: 'The same moment: the student’s scan (or pickup code) releases the order total minus 6% to the vendor’s balance, paid out to their bank daily.' },
  { q: 'Who can join?', a: `Students verified with a school email or matric number and ID. Vendors and runners are checked before they go live. Now live at ${campus.name}.` },
];

function Faq() {
  const t = useTheme();
  const [open, setOpen] = useState<number | undefined>(0);
  return (
    <Wrap style={[styles.section, { maxWidth: 860 }]}>
      <SectionTitle center eyebrow="Questions" title="Good to know" />
      <View style={[styles.faq, { backgroundColor: t.surface, borderColor: t.border }]}>
        {QUESTIONS.map((f, i) => (
          <View key={f.q} style={i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border } : undefined}>
            <Tap scaleTo={0.99} onPress={() => setOpen(open === i ? undefined : i)} style={styles.faqQ}>
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {f.q}
              </Text>
              <Icon name={open === i ? 'remove' : 'add'} size={18} color="textMuted" />
            </Tap>
            {open === i && (
              <Text color="textMuted" style={{ paddingHorizontal: 18, paddingBottom: 18 }}>
                {f.a}
              </Text>
            )}
          </View>
        ))}
      </View>
    </Wrap>
  );
}

function FinalCta() {
  const { isDesktop } = useLayout();
  return (
    <Wrap style={{ paddingBottom: 56 }}>
      <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.final, isDesktop && { flexDirection: 'row', alignItems: 'center' }]}>
        <Stripes color="rgba(255,255,255,0.08)" />
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 40 : 30, lineHeight: isDesktop ? 44 : 34, color: '#fff' }}>Your campus is already here.</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 17, color: 'rgba(255,255,255,0.9)' }}>Sign up in two minutes with your phone number and student email.</Text>
        </View>
        <View style={[styles.inline, { flexWrap: 'wrap', gap: 10 }]}>
          <Button title="Join as a student" variant="inverse" size="lg" onPress={() => router.push('/onboarding')} />
          <Button title="Log in" variant="secondary" size="lg" onPress={() => router.push('/login')} />
        </View>
      </LinearGradient>
    </Wrap>
  );
}

function Footer({ wide }: { wide: boolean }) {
  const t = useTheme();
  const cols: { title: string; links: { label: string; href?: Href; url?: string }[] }[] = [
    { title: 'Join', links: [{ label: 'Students', href: '/onboarding' }, { label: 'Lecturers & staff', href: '/join/staff' }, { label: 'Vendors', href: '/join/vendor' }, { label: 'Campus Runners', href: '/join/runner' }] },
    {
      title: 'Log in',
      links: [
        { label: 'Student portal', href: { pathname: '/login', params: { portal: 'student' } } },
        { label: 'Staff portal', href: { pathname: '/login', params: { portal: 'staff' } } },
        { label: 'Vendor portal', href: { pathname: '/login', params: { portal: 'vendor' } } },
        { label: 'Runner portal', href: { pathname: '/login', params: { portal: 'runner' } } },
      ],
    },
    { title: 'Explore', links: [{ label: 'Campus guide', href: '/guide' }, { label: 'Look around as a guest', href: '/guest' }] },
    { title: 'Company', links: [{ label: 'About CaChi Cloud', url: 'https://cachicloud.com' }, { label: 'Privacy', href: '/privacy' }, { label: 'Terms', href: '/terms' }] },
  ];
  return (
    <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }}>
      <Wrap style={[styles.footer, wide && { flexDirection: 'row' }]}>
        <View style={{ flex: 1.4, gap: 10 }}>
          <Logo />
          <Text variant="small" color="textMuted" style={{ maxWidth: 320 }}>
            Campus Hub is built in Nigeria for students, the vendors who feed them and the runners who keep campus moving.
          </Text>
          <ByCaChi size={20} />
        </View>
        {cols.map((c) => (
          <View key={c.title} style={{ flex: 1, gap: 10 }}>
            <Text variant="caption" color="textFaint">
              {c.title}
            </Text>
            {c.links.map((l) => (
              <Tap key={l.label} onPress={() => (l.href ? router.push(l.href) : l.url && Linking.openURL(l.url))}>
                <Text variant="smallStrong" color="textMuted">
                  {l.label}
                </Text>
              </Tap>
            ))}
          </View>
        ))}
      </Wrap>
      <Wrap style={{ paddingBottom: 28 }}>
        <Text variant="small" color="textFaint">
          © 2026 CaChi Cloud (C3). Prices in naira.
        </Text>
      </Wrap>
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  logo: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  nav: { borderBottomWidth: StyleSheet.hairlineWidth, zIndex: 10 },
  navInner: { flexDirection: 'row', alignItems: 'center', height: 68 },
  hero: { overflow: 'hidden' },
  heroInner: { paddingTop: 56, paddingBottom: 64, gap: 40 },
  glow: { position: 'absolute', borderRadius: 999 },
  livePill: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 12, height: 32, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.1)' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  shadow: { shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 8 },
  float: { position: 'absolute', padding: 12, borderRadius: radius.lg, gap: 10 },
  floatIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  section: { paddingTop: 72, paddingBottom: 72, gap: 32 },
  doors: { gap: 18 },
  door: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  doorTop: { flexDirection: 'row', justifyContent: 'space-between', padding: 14 },
  doorIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  doorBadge: { paddingHorizontal: 10, height: 26, borderRadius: radius.pill, justifyContent: 'center' },
  doorTitle: { position: 'absolute', left: 18, bottom: 14 },
  step: { padding: 22, gap: 12, borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth },
  stepNum: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  splitCard: { padding: 22, gap: 16, borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth },
  splitBar: { flexDirection: 'row', height: 18, borderRadius: 9, overflow: 'hidden', gap: 3 },
  swatch: { width: 12, height: 12, borderRadius: 4, marginTop: 5 },
  perkIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  calc: { padding: 22, gap: 18, borderRadius: radius.xxl, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  calcResult: { borderTopWidth: 1, paddingTop: 16, gap: 2 },
  features: { gap: 14, justifyContent: 'space-between' },
  feature: { padding: 18, gap: 8, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  priceCard: { borderRadius: radius.xxl, padding: 26, gap: 6, overflow: 'hidden' },
  netRow: { gap: 12 },
  netItem: { alignItems: 'center', gap: 6, padding: 18, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  faq: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  faqQ: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18 },
  final: { borderRadius: radius.xxl, padding: 32, gap: 20, overflow: 'hidden' },
  footer: { paddingTop: 40, paddingBottom: 24, gap: 28 },
  portalBar: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  portalIntro: { padding: 20, gap: 4, justifyContent: 'center' },
  portalCard: { padding: 18, gap: 14, justifyContent: 'space-between' },
  portalIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
