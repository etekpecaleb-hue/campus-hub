import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useBusinessVendor, useCatalogueReady } from '@/hooks/use-catalogue';
import { isLive } from '@/lib/backend';
import { useCatalogue } from '@/store/catalogue';
import { useSession } from '@/store/session';
import { useTheme } from '@/theme/use-theme';

/**
 * Live mode: the dashboard shows the signed-in store, so it waits for that store to load from the
 * catalogue (and says so if the account has no store on this campus). Mock mode: straight through.
 */
export function StoreGate({ children }: { children: ReactNode }) {
  const t = useTheme();
  const store = useBusinessVendor();
  const ready = useCatalogueReady();
  const failed = useCatalogue((s) => s.status === 'error');
  if (!isLive || store) return children;

  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={t.primary} />
        <Text color="textMuted">Loading your store…</Text>
      </View>
    );
  }
  return (
    <View style={styles.center}>
      <Text variant="h3" center>
        {failed ? 'Couldn’t load your store' : 'No store on this account yet'}
      </Text>
      <Text color="textMuted" center style={{ maxWidth: 380 }}>
        {failed
          ? 'Check your connection and try again.'
          : 'This vendor account isn’t linked to a store on this campus. Ask the store’s owner to add you, or sign in with the store’s account.'}
      </Text>
      {failed ? (
        <Button title="Try again" icon="refresh" variant="secondary" onPress={() => void useCatalogue.getState().refresh()} />
      ) : (
        <Button
          title="Log out"
          icon="log-out-outline"
          variant="secondary"
          onPress={() => {
            useSession.getState().signOut('vendor');
            router.replace('/welcome');
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
});
