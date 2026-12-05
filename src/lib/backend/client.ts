import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { backend } from './config';
import type { Portal } from './portals';
import { authStorage } from './storage';

/**
 * Supabase clients, one per portal. Each keeps its own sign-in under its own storage key, so the
 * portals stay independent as they are today: signing out of the runner app leaves you in the
 * student app, and a vendor can use a different phone number from their student account.
 *
 * Live mode only. Import this file lazily (`await import('./client')`) so mock builds never load
 * Supabase or, on phones, expo-sqlite.
 */
const clients = new Map<Portal, SupabaseClient>();
let watchingAppState = false;

export function clientFor(portal: Portal): SupabaseClient {
  const existing = clients.get(portal);
  if (existing) return existing;
  const client = createClient(backend.url, backend.anonKey, {
    auth: {
      storage: authStorage,
      storageKey: `campus-hub-auth-${portal}`,
      persistSession: true,
      autoRefreshToken: true,
      // Several clients share one page, so none reads the URL by itself: /auth/callback hands a
      // university sign-in to the right portal's client.
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });
  clients.set(portal, client);
  watchAppState();
  return client;
}

/** Phones: refresh tokens only while the app is in the foreground (Supabase's React Native advice). */
function watchAppState() {
  if (watchingAppState || Platform.OS === 'web') return;
  watchingAppState = true;
  AppState.addEventListener('change', (state) => {
    for (const client of clients.values()) {
      if (state === 'active') client.auth.startAutoRefresh();
      else client.auth.stopAutoRefresh();
    }
  });
}
