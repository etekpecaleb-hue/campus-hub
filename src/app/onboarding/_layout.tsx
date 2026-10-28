import { Stack } from 'expo-router';

import { useTheme } from '@/theme/use-theme';

/** Sign-up flow: full screen, no app navigation around it. */
export default function OnboardingLayout() {
  const t = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.background }, animation: 'slide_from_right' }} />;
}
