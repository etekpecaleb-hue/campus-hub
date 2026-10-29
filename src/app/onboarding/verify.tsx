import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { CodeInput } from '@/components/onboarding/code-input';
import { OnboardingFrame } from '@/components/onboarding/frame';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { useOnboarding } from '@/store/onboarding';
import { useSession } from '@/store/session';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const RESEND_AFTER = 30;
/** Prototype: any six digits pass, except this one, which shows the wrong-code state. */
const WRONG_CODE = '000000';
const DEMO_CODE = '246810';

export default function VerifyStep() {
  const t = useTheme();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const signIn = mode === 'signin';
  const phone = useOnboarding((s) => s.phone) || '+234 803 123 4567';
  const channel = useOnboarding((s) => s.channel);
  const firstName = useOnboarding((s) => s.firstName);
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [left, setLeft] = useState(RESEND_AFTER);

  // A countdown only needs elapsed seconds, so the device clock is fine here.
  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  // The check starts as soon as the sixth digit lands (typed, pasted or autofilled).
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const enter = (value: string) => {
    setWrong(false);
    setCode(value);
    if (value.length < 6) return;
    setChecking(true);
    timer.current = setTimeout(() => {
      setChecking(false);
      if (value === WRONG_CODE) {
        // Clear the boxes so they can retype straight away; the red state stays until they do.
        setWrong(true);
        setCode('');
        return;
      }
      if (signIn) {
        useSession.getState().signIn('student');
        toast(`Welcome back, ${firstName}`, '👋');
        router.replace('/');
      } else {
        router.push('/onboarding/school');
      }
    }, 900);
  };

  const resend = (how: string) => {
    setLeft(RESEND_AFTER);
    setCode('');
    setWrong(false);
    toast(`New code sent by ${how}`, '📨');
  };

  return (
    <OnboardingFrame
      step={signIn ? undefined : 2}
      title="Enter the code"
      subtitle={
        <Text color="textMuted">
          Sent by {channel === 'whatsapp' ? 'WhatsApp' : 'SMS'} to{' '}
          <Text variant="bodyStrong" color="text">
            {phone}
          </Text>
          .{' '}
          <Text variant="bodyStrong" color="primary" onPress={() => router.back()}>
            Wrong number?
          </Text>
        </Text>
      }>
      <CodeInput
        value={code}
        disabled={checking}
        error={wrong}
        onChange={enter}
      />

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
        ) : left > 0 ? (
          <Text variant="small" color="textMuted">
            Didn’t get it? You can resend in 0:{String(left).padStart(2, '0')}
          </Text>
        ) : (
          <View style={styles.resendRow}>
            <Tap onPress={() => resend(channel === 'whatsapp' ? 'WhatsApp' : 'SMS')} style={[styles.resend, { borderColor: t.border }]}>
              <Text variant="smallStrong">Resend code</Text>
            </Tap>
            <Tap onPress={() => resend(channel === 'whatsapp' ? 'SMS' : 'WhatsApp')} style={[styles.resend, { borderColor: t.border }]}>
              <Text variant="smallStrong">Try {channel === 'whatsapp' ? 'SMS' : 'WhatsApp'}</Text>
            </Tap>
            <Tap onPress={() => resend('voice call')} style={[styles.resend, { borderColor: t.border }]}>
              <Text variant="smallStrong">Call me</Text>
            </Tap>
          </View>
        )}
      </View>

      <Tap onPress={() => enter(DEMO_CODE)} disabled={checking} style={[styles.demo, { backgroundColor: t.primarySoft }]}>
        <Text variant="small" color="primary" style={{ flex: 1 }}>
          Prototype: no real SMS is sent. Any 6 digits work — tap to fill {DEMO_CODE}.
        </Text>
      </Tap>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  status: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 10 },
  resendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  resend: { paddingHorizontal: 14, height: 36, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center' },
  demo: { padding: 12, borderRadius: radius.lg, flexDirection: 'row' },
});
