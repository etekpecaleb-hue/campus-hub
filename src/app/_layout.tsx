import { BricolageGrotesque_700Bold } from '@expo-google-fonts/bricolage-grotesque/700Bold';
import { BricolageGrotesque_800ExtraBold } from '@expo-google-fonts/bricolage-grotesque/800ExtraBold';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { CallHost } from '@/components/call/call-host';
import { toast, ToastHost } from '@/components/ui/toast';
import { AppShell } from '@/components/web/app-shell';
import { useCallSync } from '@/hooks/use-call-sync';
import { useChatSync } from '@/hooks/use-chat-sync';
import { useNotifySync } from '@/hooks/use-notify-sync';
import { useCatalogueSync } from '@/hooks/use-catalogue';
import { useLiveOrdersSync } from '@/hooks/use-live-orders';
import { describeDrift, useClockSync } from '@/lib/clock';
import { initMonitoring } from '@/lib/monitoring';
import { installWebStyles } from '@/lib/web-styles';
import { useSession } from '@/store/session';
import { themes } from '@/theme/tokens';
import { useScheme } from '@/theme/use-theme';

initMonitoring(); // Sentry, only when EXPO_PUBLIC_SENTRY_DSN is set
SplashScreen.preventAutoHideAsync();
installWebStyles();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    BricolageGrotesque_700Bold,
    BricolageGrotesque_800ExtraBold,
    // Body text: Medium doubles as "regular" so we ship one weight fewer.
    PlusJakartaSans_400Regular: PlusJakartaSans_500Medium,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const scheme = useScheme();
  const t = themes[scheme];
  useClockSync((clock) => {
    // Phones with the wrong time are common — tell the student we're not using it.
    if (clock.source !== 'device' && Math.abs(clock.offsetMs) > 2 * 60_000) {
      toast(`Your device clock is ${describeDrift(clock.offsetMs)} — Campus Hub is using network time`, '🕰️');
    }
  });

  // Live mode: the catalogue, and the buyer's orders and tickets, from the database (no-ops in mock mode).
  useCatalogueSync();
  useLiveOrdersSync();

  // Live mode checks stored sign-ins with the server at launch (a few hundred ms); mock is ready at once.
  const ready = useSession((s) => s.ready);

  useEffect(() => {
    if ((loaded || error) && ready) SplashScreen.hideAsync();
  }, [loaded, error, ready]);

  // Live mode: the inbox follows the database and this phone stays registered for pushes. Mock: nothing.
  useNotifySync((loaded || !!error) && ready);
  // Live mode: chats follow the database and Realtime for the account on screen. Mock: nothing.
  useChatSync();
  useCallSync();

  if ((!loaded && !error) || !ready) return null;

  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, background: t.background, card: t.surface, text: t.text, border: t.border, primary: t.primary },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.background }}>
      <ThemeProvider value={navTheme}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <AppShell>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.background } }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="vendor/[id]" />
            <Stack.Screen name="checkout" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="order/[id]" options={{ gestureEnabled: false }} />
            <Stack.Screen name="orders" />
          </Stack>
          <CallHost />
          <ToastHost />
        </AppShell>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
