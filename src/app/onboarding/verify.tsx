import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { CodeInput } from '@/components/onboarding/code-input';
import { OnboardingFrame } from '@/components/onboarding/frame';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { auth, isLive, TEST_CODE } from '@/lib/backend';
import { useOnboarding } from '@/store/onboarding';
import { useSession } from '@/store/session';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const RESEND_AFTER = 30;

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

  // Answers that arrive after leaving the screen are dropped.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  /** Live: the code was refused for another reason (no account, too many tries, offline). */
  const [problem, setProblem] = useState<string>();

  // The check starts as soon as the sixth digit lands (typed, pasted or autofilled).
  const enter = async (value: string) => {
    setWrong(false);
    setProblem(undefined);
    setCode(value);
    if (value.length < 6) return;
    setChecking(true);
    const result = await auth.verifyPhoneCode('student', phone, value, { signUp: !signIn, mockDelayMs: 900 });
    if (!alive.current) return;
    setChecking(false);
    if (!result.ok) {
      // Clear the boxes so they can retype straight away; the red state stays until they do.
      setCode('');
      if (result.code === 'wrong_code') setWrong(true);
      else setProblem(result.code === 'no_account' ? 'There’s no student account with this number yet. Go back and choose Get started.' : result.message);
      return;
    }
    if (signIn) {
      useSession.getState().signIn('student', result.access);
      toast(`Welcome back, ${firstName}`, '👋');
      router.replace('/');
    } else {
      router.push('/onboarding/school');
    }
  };

  const resend = async (how: string) => {
    setLeft(RESEND_AFTER);
    setCode('');
    setWrong(false);
    setProblem(undefined);
    const result = await auth.sendPhoneCode('student', phone, { channel: how === 'WhatsApp' ? 'whatsapp' : 'sms', signUp: !signIn });
    toast(result.ok ? `New code sent by ${how}` : result.message, result.ok ? '📨' : '⚠️');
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
        ) : problem ? (
          <Text variant="smallStrong" color="danger" style={{ flex: 1 }}>
            {problem}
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
            {/* Live codes go by SMS only for now (WhatsApp and voice need the SMS hook to know the choice). */}
            {!isLive && (
              <>
                <Tap onPress={() => resend(channel === 'whatsapp' ? 'SMS' : 'WhatsApp')} style={[styles.resend, { borderColor: t.border }]}>
                  <Text variant="smallStrong">Try {channel === 'whatsapp' ? 'SMS' : 'WhatsApp'}</Text>
                </Tap>
                <Tap onPress={() => resend('voice call')} style={[styles.resend, { borderColor: t.border }]}>
                  <Text variant="smallStrong">Call me</Text>
                </Tap>
              </>
            )}
          </View>
        )}
      </View>

      {!isLive && (
        <Tap onPress={() => enter(TEST_CODE)} disabled={checking} style={[styles.demo, { backgroundColor: t.primarySoft }]}>
          <Text variant="small" color="primary" style={{ flex: 1 }}>
            Prototype: no real SMS is sent. Any 6 digits work — tap to fill {TEST_CODE}.
          </Text>
        </Tap>
      )}
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  status: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 10 },
  resendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  resend: { paddingHorizontal: 14, height: 36, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center' },
  demo: { padding: 12, borderRadius: radius.lg, flexDirection: 'row' },
});
