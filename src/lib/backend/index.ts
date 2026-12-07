import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { backend, isLive } from './config';
import { createLiveAuth } from './live-auth';
import { createMockAuth } from './mock-auth';
import type { Portal } from './portals';
import type { AuthService } from './types';

/**
 * The app's way into the backend. `auth` is the mock prototype flow until EXPO_PUBLIC_SUPABASE_URL
 * and EXPO_PUBLIC_SUPABASE_ANON_KEY are set (see config.ts and .env.example), then Supabase.
 */
export { backend, isLive } from './config';
export { TEST_CODE, TEST_PHONE, WRONG_CODE } from './mock-auth';
export { canOpen, PORTAL_ACCESS, PORTALS, portalsFor, type Access, type AppRole, type ClaimStatus, type Portal } from './portals';
export type { AuthErrorCode, AuthResult, AuthService, StudentClaim } from './types';

/**
 * The live database, as the account signed in to this portal (row-level security applies).
 * Live mode only: screens check `isLive` and use their sample data otherwise.
 */
export async function database(portal: Portal) {
  if (!isLive) throw new Error('database() is only available in live mode');
  return (await import('./client')).clientFor(portal);
}

function redirectUrl(path: string, params?: Record<string, string>) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const url = new URL(path, window.location.origin);
    for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, v);
    return url.toString();
  }
  return Linking.createURL(path, { queryParams: params });
}

/**
 * Live mode: payments ask for the access token of the account they act for. The buyer is whoever the
 * shared app is showing (student or staff, `session.as`); stores and runners use their own portal.
 */
if (isLive) {
  void import('@/lib/payments/api').then(({ setPaymentsAuth }) =>
    setPaymentsAuth(async (as) => {
      const portal: Portal = as === 'buyer' ? (await import('@/store/session')).useSession.getState().as : as;
      const { data } = await (await import('./client')).clientFor(portal).auth.getSession();
      return data.session?.access_token ?? null;
    }),
  );
  // Uploads and signed links (lib/media), the same way: `app` is the shared student/staff app.
  void import('@/lib/media/auth').then(({ setMediaAuth }) =>
    setMediaAuth(async (as) => {
      const portal: Portal = as === 'app' ? (await import('@/store/session')).useSession.getState().as : as;
      const { data } = await (await import('./client')).clientFor(portal).auth.getSession();
      return data.session?.access_token ?? null;
    }),
  );
}

/** Live mode: notifications (inbox, alert settings, this phone's push registration) use each portal's own token. */
if (isLive) {
  void import('@/lib/notify/api').then(({ setNotifyAuth }) =>
    setNotifyAuth(async (portal) => {
      const { data } = await (await import('./client')).clientFor(portal).auth.getSession();
      return data.session?.access_token ?? null;
    }),
  );
}

/** Live mode: chats (lib/chat) act as the account the shared app shows: its token, and its client for live channels. */
if (isLive) {
  const chatClient = async () => (await import('./client')).clientFor((await import('@/store/session')).useSession.getState().as);
  void import('@/lib/chat/auth').then(({ setChatAuth }) =>
    setChatAuth({
      token: async () => (await (await chatClient()).auth.getSession()).data.session?.access_token ?? null,
      client: chatClient,
    }),
  );
}

/** Live mode: delivery dispatch (lib/dispatch) acts as the runner, the store, or the buyer the shared app is showing. */
if (isLive) {
  void import('@/lib/dispatch/api').then(({ setDispatchAuth }) =>
    setDispatchAuth(async (as) => {
      const portal: Portal = as === 'buyer' ? (await import('@/store/session')).useSession.getState().as : as;
      const { data } = await (await import('./client')).clientFor(portal).auth.getSession();
      return data.session?.access_token ?? null;
    }),
  );
}

/** Live mode: events and tickets (organising, the door, passes, dues) use each portal's own token too. */
if (isLive) {
  void import('@/lib/tickets/api').then(({ setTicketsAuth }) =>
    setTicketsAuth(async (portal) => {
      const { data } = await (await import('./client')).clientFor(portal).auth.getSession();
      return data.session?.access_token ?? null;
    }),
  );
}

/** Live mode: the feed and Trends act as whoever the shared student/staff app is showing (`session.as`). */
if (isLive) {
  void import('@/lib/feed/api').then(({ setFeedAuth }) =>
    setFeedAuth(async () => {
      const portal: Portal = (await import('@/store/session')).useSession.getState().as;
      const { data } = await (await import('./client')).clientFor(portal).auth.getSession();
      return data.session?.access_token ?? null;
    }),
  );
}

/** Live mode: the library and AI study help act for the shared app's account (`app`), or the staff and ops portals when reviewing. */
if (isLive) {
  void import('@/lib/library/auth').then(({ setLibraryAuth }) =>
    setLibraryAuth(async (as) => {
      const portal: Portal = as === 'app' ? (await import('@/store/session')).useSession.getState().as : as;
      const { data } = await (await import('./client')).clientFor(portal).auth.getSession();
      return data.session?.access_token ?? null;
    }),
  );
}

/** Live mode: calls (lib/calls) ring and act for the shared app's account (`app`) or the runner portal (`runner`). */
if (isLive) {
  const callPortal = async (side: 'app' | 'runner'): Promise<Portal> => (side === 'runner' ? 'runner' : (await import('@/store/session')).useSession.getState().as);
  void Promise.all([import('@/lib/calls/auth'), import('@/store/session')]).then(([{ setCallAuth }, { useSession }]) =>
    setCallAuth({
      token: async (side) => (await (await import('./client')).clientFor(await callPortal(side)).auth.getSession()).data.session?.access_token ?? null,
      client: async (side) => (await import('./client')).clientFor(await callPortal(side)),
      user: (side) => {
        const s = useSession.getState();
        const portal: Portal = side === 'runner' ? 'runner' : s.as;
        return s[portal] ? (s.accounts[portal]?.userId ?? null) : null;
      },
    }),
  );
}

export const auth: AuthService = isLive
  ? createLiveAuth({
      // Loaded on first use, so mock builds never bundle-execute Supabase or expo-sqlite.
      client: async (portal) => (await import('./client')).clientFor(portal),
      hasStoredSession: async (portal) => {
        const { authStorage } = await import('./storage');
        return authStorage?.getItem(`campus-hub-auth-${portal}`) != null;
      },
      campusId: backend.campusId,
      redirectUrl,
      openSignIn: async (url, returnUrl) => {
        if (Platform.OS === 'web') {
          window.location.assign(url);
          return null;
        }
        const result = await WebBrowser.openAuthSessionAsync(url, returnUrl);
        return result.type === 'success' ? result.url : null;
      },
      sso: backend.sso,
    })
  : createMockAuth();
