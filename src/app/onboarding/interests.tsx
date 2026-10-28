import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { OnboardingFrame } from '@/components/onboarding/frame';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Text } from '@/components/ui/text';
import { INTERESTS, useOnboarding } from '@/store/onboarding';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const MIN = 3;

export default function InterestsStep() {
  const t = useTheme();
  const interests = useOnboarding((s) => s.interests);
  const toggleInterest = useOnboarding((s) => s.toggleInterest);
  const picked = interests.length;
  const left = Math.max(0, MIN - picked);

  return (
    <OnboardingFrame
      step={5}
      title="What are you into?"
      subtitle={`Pick at least ${MIN}. We’ll tune your feed and suggest communities that fit.`}
      footer={
        <Button
          title={left > 0 ? `Pick ${left} more` : 'Continue'}
          variant="brand"
          size="lg"
          full
          iconRight={left > 0 ? undefined : 'arrow-forward'}
          disabled={left > 0}
          onPress={() => router.push('/onboarding/ready')}
        />
      }>
      <View style={styles.wrap}>
        {INTERESTS.map((i) => (
          <Chip key={i.label} label={i.label} emoji={i.emoji} selected={interests.includes(i.label)} onPress={() => toggleInterest(i.label)} />
        ))}
      </View>
      <View style={[styles.meter, { backgroundColor: t.surfaceAlt }]}>
        <View style={[styles.fill, { backgroundColor: t.primary, width: `${Math.min(100, (picked / MIN) * 100)}%` }]} />
      </View>
      <Text variant="small" color="textMuted">
        {picked === 0 ? 'Nothing picked yet' : `${picked} picked`} · you can change these any time in your profile
      </Text>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  meter: { height: 6, borderRadius: radius.pill, overflow: 'hidden', marginTop: 4 },
  fill: { height: '100%', borderRadius: radius.pill },
});
