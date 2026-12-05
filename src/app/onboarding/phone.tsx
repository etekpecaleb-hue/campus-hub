import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { OnboardingFrame } from '@/components/onboarding/frame';
import { PhonePrefix } from '@/components/onboarding/phone-prefix';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Segmented } from '@/components/ui/segmented';
import { Text } from '@/components/ui/text';
import { auth, isLive } from '@/lib/backend';
import { formatNgPhone, isValidNgPhone, nationalDigits } from '@/lib/phone';
import { useOnboarding, type CodeChannel } from '@/store/onboarding';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function PhoneStep() {
  const t = useTheme();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const signIn = mode === 'signin';
  const saved = useOnboarding((s) => s.phone);
  const channel = useOnboarding((s) => s.channel);
  const set = useOnboarding((s) => s.set);
  const [value, setValue] = useState(saved ? nationalDigits(saved) : '');
  /** Live: the code couldn't be sent (no account for a log-in, too many tries, offline). */
  const [problem, setProblem] = useState<string>();
  const [sending, setSending] = useState(false);

  const valid = isValidNgPhone(value);
  // Only complain once they've typed a full-length number.
  const error = !valid && nationalDigits(value).length >= 10 ? 'That doesn’t look like a Nigerian mobile number' : undefined;

  const next = async () => {
    if (!valid || sending) return;
    setProblem(undefined);
    set({ phone: formatNgPhone(value) });
    // Live: text the code now (a new number may create an account only when signing up). Mock: nothing is sent.
    if (isLive) setSending(true);
    const result = await auth.sendPhoneCode('student', value, { channel, signUp: !signIn });
    setSending(false);
    if (!result.ok) {
      setProblem(result.code === 'no_account' ? 'There’s no account with this number yet. Go back and choose Get started.' : result.message);
      return;
    }
    router.push({ pathname: '/onboarding/verify', params: signIn ? { mode: 'signin' } : {} });
  };

  return (
    <OnboardingFrame
      step={signIn ? undefined : 1}
      title={signIn ? 'Welcome back' : 'What’s your number?'}
      subtitle={signIn ? 'Enter the number you signed up with and we’ll send a code.' : 'We’ll send a 6-digit code to confirm it’s really you.'}
      footer={<Button title="Send code" variant="brand" size="lg" full iconRight="arrow-forward" disabled={!valid} loading={sending} onPress={next} />}>
      <Field
        label="Phone number"
        value={value}
        onChangeText={setValue}
        placeholder="803 123 4567"
        keyboardType="phone-pad"
        autoFocus
        maxLength={15}
        error={error ?? problem}
        onSubmitEditing={next}
        prefix={<PhonePrefix />}
        suffix={valid ? <Icon name="checkmark-circle" size={20} color="success" /> : undefined}
      />

      {/* Live codes go by SMS on the DND route (the SMS hook can't see this choice yet; see supabase/README.md). */}
      {!isLive && (
        <View style={{ gap: 8 }}>
          <Text variant="smallStrong">Send my code by</Text>
          <Segmented<CodeChannel>
            value={channel}
            onChange={(c) => set({ channel: c })}
            options={[
              { key: 'sms', label: 'SMS', icon: 'chatbox-outline' },
              { key: 'whatsapp', label: 'WhatsApp', icon: 'logo-whatsapp' },
            ]}
          />
          <Text variant="small" color="textMuted">
            {channel === 'whatsapp' ? 'Best if your line blocks promo texts (DND).' : 'Standard SMS — no charge to you.'}
          </Text>
        </View>
      )}

      <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
        <Icon name="lock-closed" size={16} color="trust" />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          Your number stays private. Classmates only see it if they already have it saved in their phone.
        </Text>
      </View>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
});
