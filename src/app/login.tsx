import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChapterLogo } from '@/components/brand/chapter-logo';
import { ByCaChi } from '@/components/brand/cachi';
import { CodeInput } from '@/components/onboarding/code-input';
import { BrandPanel } from '@/components/onboarding/frame';
import { PhonePrefix } from '@/components/onboarding/phone-prefix';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { formatNgPhone, isValidNgPhone, nationalDigits } from '@/lib/phone';
import { PORTAL_HOME, useSession, type Portal } from '@/store/session';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const PORTALS: Record<Portal, { label: string; icon: IconName; title: string; detail: string; join: { label: string; href: Href } }> = {
  student: {
    label: 'Student',
    icon: 'school',
    title: 'Student portal',
    detail: 'Order food, chat, events, tickets and the library',
    join: { label: 'New here? Sign up', href: '/onboarding' },
  },
  vendor: {
    label: 'Vendor',
    icon: 'storefront',
    title: 'Vendor portal',
    detail: 'Live orders, menu, opening hours, ads and payouts',
    join: { label: 'Not selling yet? Apply as a vendor', href: '/join/vendor' },
  },
  runner: {
    label: 'Runner',
    icon: 'bicycle',
    title: 'Runner portal',
    detail: 'Delivery jobs, seal scans and your wallet',
    join: { label: 'Not running yet? Apply to be a runner', href: '/join/runner' },
  },
  staff: {
    label: 'Staff',
    icon: 'briefcase',
    title: 'Staff portal',
    detail: 'Lecturers and university staff: order to your office, post to your classes',
    join: { label: 'New staff member? Request a staff account', href: '/join/staff' },
  },
  ictc: {
    label: 'ICTC',
    icon: 'hardware-chip',
    title: 'ICTC portal',
    detail: 'The university’s IT centre: announcements to students and the Campus Hub setup',
    join: { label: 'ICTC accounts are set up with Campus Hub — back to the website', href: '/welcome' },
  },
  sug: {
    label: 'SUG',
    icon: 'people',
    title: 'Students’ Union portal',
    detail: 'Undergraduate and postgraduate SUG: announcements and union events',
    join: { label: 'Union accounts are approved by the ICTC — back to the website', href: '/welcome' },
  },
  ops: {
    label: 'Team',
    icon: 'shield-half',
    title: 'Campus Hub team',
    detail: 'The ops console: live orders, incidents, verification, reports, support and payouts',
    join: { label: 'Team accounts are created by an admin — back to the website', href: '/welcome' },
  },
  hq: {
    label: 'CaChi HQ',
    icon: 'planet',
    title: 'CaChi HQ console',
    detail: 'The company console: every campus, feature, fee and account across Campus Hub',
    join: { label: 'HQ access is granted by another HQ admin — back to the website', href: '/welcome' },
  },
};
/** Not offered to the public: they appear only when opened from their own link (?portal=ops, ?portal=hq). */
const PRIVATE: Portal[] = ['ops', 'hq'];
const ORDER: Portal[] = ['student', 'staff', 'vendor', 'runner', 'ictc', 'sug'];
/** Prototype: any six digits work except this one, which shows the wrong-code state. */
const WRONG_CODE = '000000';
const DEMO_CODE = '246810';

/** One login page for every portal: pick a portal, confirm your phone, land in the right place. */
export default function LoginScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const params = useLocalSearchParams<{ portal?: Portal }>();
  const [portal, setPortal] = useState<Portal>(params.portal && PORTALS[params.portal] ? params.portal : 'student');
  const [stage, setStage] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [wrong, setWrong] = useState(false);
  const signedIn = useSession((s) => s[portal]);
  const signIn = useSession((s) => s.signIn);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  useOnChange(params.portal, (next) => {
    if (next && PORTALS[next]) setPortal(next);
  });

  const p = PORTALS[portal];
  // Campus Hub's own team and CaChi HQ log in here too, but only from their own links: they aren't offered to the public.
  const order = PRIVATE.includes(portal) ? [...ORDER, portal] : ORDER;
  const valid = isValidNgPhone(phone);
  const phoneError = !valid && nationalDigits(phone).length >= 10 ? 'That doesn’t look like a Nigerian mobile number' : undefined;

  const choose = (next: Portal) => {
    setPortal(next);
    router.setParams({ portal: next });
  };

  const sendCode = () => {
    if (!valid) return;
    setStage('code');
    toast(`Code sent to ${formatNgPhone(phone)}`, '📨');
  };

  const enter = (value: string) => {
    setWrong(false);
    setCode(value);
    if (value.length < 6) return;
    setChecking(true);
    timer.current = setTimeout(() => {
      setChecking(false);
      if (value === WRONG_CODE) {
        setWrong(true);
        setCode('');
        return;
      }
      signIn(portal);
      toast(`Welcome back to the ${p.title.toLowerCase()}`, '👋');
      router.replace(PORTAL_HOME[portal]);
    }, 800);
  };

  const form = (
    <View style={{ gap: 20 }}>
      <Tap onPress={() => router.push('/welcome')} style={styles.inline}>
        <Icon name="arrow-back" size={16} color="textMuted" />
        <Text variant="smallStrong" color="textMuted">
          Back to the website
        </Text>
      </Tap>
      <View style={{ gap: 6 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 32, lineHeight: 36, color: t.text }}>Log in</Text>
        <Text color="textMuted">Choose your portal — one phone number can have more than one.</Text>
      </View>

      {/* Two by two on desktop, so four portal names never get cut off. */}
      <View style={[styles.portals, isDesktop && styles.portalGrid]}>
        {order.map((key) => {
          const item = PORTALS[key];
          const on = key === portal;
          return (
            <Tap
              key={key}
              scaleTo={0.98}
              onPress={() => choose(key)}
              accessibilityRole="radio"
              aria-checked={on}
              style={[styles.portal, isDesktop && styles.portalCell, { backgroundColor: on ? t.primarySoft : t.surface, borderColor: on ? t.primary : t.border }]}>
              {on ? (
                <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.portalIcon}>
                  <Icon name={item.icon} size={20} tint="#fff" />
                </LinearGradient>
              ) : (
                <View style={[styles.portalIcon, { backgroundColor: t.surfaceAlt }]}>
                  <Icon name={item.icon} size={20} color="textMuted" />
                </View>
              )}
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {item.label}
              </Text>
            </Tap>
          );
        })}
      </View>

      <Animated.View key={portal} entering={FadeIn.duration(200)} style={[styles.portalNote, { backgroundColor: t.surfaceAlt }]}>
        <Icon name={p.icon} size={18} color="primary" />
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">{p.title}</Text>
          <Text variant="small" color="textMuted">
            {p.detail}
          </Text>
        </View>
      </Animated.View>

      {signedIn ? (
        <View style={{ gap: 10 }}>
          <Text color="textMuted">You’re already logged in to the {p.title.toLowerCase()} on this browser.</Text>
          <Button title={`Continue to the ${p.label.toLowerCase()} portal`} variant="brand" size="lg" full iconRight="arrow-forward" onPress={() => router.replace(PORTAL_HOME[portal])} />
        </View>
      ) : stage === 'phone' ? (
        <View style={{ gap: 14 }}>
          <Field
            label="Phone number"
            value={phone}
            onChangeText={setPhone}
            placeholder="803 123 4567"
            keyboardType="phone-pad"
            maxLength={15}
            error={phoneError}
            onSubmitEditing={sendCode}
            prefix={<PhonePrefix />}
            suffix={valid ? <Icon name="checkmark-circle" size={20} color="success" /> : undefined}
          />
          <Button title="Send code" variant="brand" size="lg" full iconRight="arrow-forward" disabled={!valid} onPress={sendCode} />
        </View>
      ) : (
        <Animated.View entering={FadeIn.duration(200)} style={{ gap: 14 }}>
          <Text color="textMuted">
            Enter the 6-digit code sent to{' '}
            <Text variant="bodyStrong" color="text">
              {formatNgPhone(phone)}
            </Text>
            .{' '}
            <Text
              variant="bodyStrong"
              color="primary"
              onPress={() => {
                setStage('phone');
                setCode('');
                setWrong(false);
              }}>
              Change number
            </Text>
          </Text>
          <CodeInput value={code} onChange={enter} error={wrong} disabled={checking} />
          <View style={styles.status}>
            {checking ? (
              <>
                <ActivityIndicator size="small" color={t.primary} />
                <Text variant="smallStrong" color="textMuted">
                  Checking…
                </Text>
              </>
            ) : wrong ? (
              <Text variant="smallStrong" color="danger">
                That code didn’t match. Check the latest message and try again.
              </Text>
            ) : null}
          </View>
          <Tap onPress={() => enter(DEMO_CODE)} disabled={checking} style={[styles.demo, { backgroundColor: t.primarySoft }]}>
            <Text variant="small" color="primary">
              Prototype: no real SMS is sent. Any 6 digits work — tap to fill {DEMO_CODE}.
            </Text>
          </Tap>
        </Animated.View>
      )}

      <Tap onPress={() => router.push(p.join.href)}>
        <Text variant="smallStrong" color="primary">
          {p.join.label} →
        </Text>
      </Tap>
      {!PRIVATE.includes(portal) && (
        <Tap onPress={() => router.push('/guest')}>
          <Text variant="smallStrong" color="textMuted">
            Just visiting? Explore as a guest →
          </Text>
        </Tap>
      )}
      <ByCaChi />
    </View>
  );

  if (isDesktop) {
    return (
      <View style={[styles.desk, { backgroundColor: t.background }]}>
        <BrandPanel />
        <ScrollView style={{ width: 560, flexGrow: 0 }} contentContainerStyle={styles.deskRight} keyboardShouldPersistTaps="handled">
          {form}
        </ScrollView>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.background }}
      contentContainerStyle={{ padding: 20, paddingTop: insets.top + 16, paddingBottom: Math.max(insets.bottom, 24), gap: 20 }}
      keyboardShouldPersistTaps="handled">
      <View style={styles.inline}>
        <ChapterLogo size={34} title={19} />
      </View>
      {form}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  desk: { flex: 1, flexDirection: 'row' },
  deskRight: { padding: 44, justifyContent: 'center', flexGrow: 1 },
  logo: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  portals: { gap: 10 },
  portalGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  portalCell: { flexBasis: '46%', flexGrow: 1 },
  portal: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.xl, borderWidth: 1.5 },
  portalIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  portalNote: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg },
  status: { minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 10 },
  demo: { padding: 12, borderRadius: radius.lg },
});
