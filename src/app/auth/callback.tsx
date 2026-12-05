import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ByCaChi } from '@/components/brand/cachi';
import { ChapterLogo } from '@/components/brand/chapter-logo';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { auth } from '@/lib/backend';
import { isPortal } from '@/lib/backend/portals';
import { PORTAL_HOME, useSession } from '@/store/session';
import { useTheme } from '@/theme/use-theme';

const finishing = new Map<string, ReturnType<typeof auth.sso.finish>>();

/**
 * Where the university's single sign-on sends people back (`/auth/callback?portal=student&code=…`).
 * Hands the one-time code to that portal's sign-in, then opens the portal. Unused until SSO is
 * configured (EXPO_PUBLIC_SSO_*); in mock mode it explains and offers the normal log-in.
 */
export default function AuthCallback() {
  const t = useTheme();
  const params = useLocalSearchParams<Record<string, string>>();
  const portal = isPortal(params.portal) ? params.portal : 'student';
  const query = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => typeof e[1] === 'string')).toString();
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    // A code works once: a remount (or a development double-run) waits for the same answer.
    const key = `${portal}?${query}`;
    if (!finishing.has(key)) finishing.set(key, auth.sso.finish(portal, `https://callback.invalid/?${query}`));
    finishing.get(key)!.then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
      useSession.getState().signIn(portal, result.access);
      router.replace(PORTAL_HOME[portal]);
    });
    return () => {
      cancelled = true;
    };
  }, [portal, query]);

  return (
    <View style={[styles.fill, { backgroundColor: t.background }]}>
      <View style={styles.body}>
        <ChapterLogo size={40} title={20} />
        {problem ? (
          <>
            <Text variant="bodyStrong" style={{ textAlign: 'center' }}>
              We couldn’t finish signing you in
            </Text>
            <Text color="textMuted" style={{ textAlign: 'center' }}>
              {problem}
            </Text>
            <Button title="Back to log in" variant="brand" style={{ alignSelf: 'center' }} onPress={() => router.replace({ pathname: '/login', params: { portal } })} />
          </>
        ) : (
          <View style={styles.row}>
            <ActivityIndicator size="small" color={t.primary} />
            <Text color="textMuted">Signing you in…</Text>
          </View>
        )}
        <ByCaChi />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  body: { maxWidth: 420, width: '100%', alignItems: 'center', gap: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
