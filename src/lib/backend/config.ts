import { ssoConfig, type SsoConfig } from './sso-config';

/**
 * Backend settings, read once from the build's public environment (EXPO_PUBLIC_*, see .env.example).
 *
 * With no Supabase URL and key the app runs in MOCK mode, exactly as the prototype always has:
 * in-memory sample data and the test sign-in (any number, any code but 000000). Setting both
 * switches sign-in, sessions and roles to the live project. EXPO_PUBLIC_BACKEND=mock forces mock
 * mode even when keys are present (demos, screenshots).
 *
 * Only the public anon (publishable) key ever goes in the app. The service role key stays on the
 * server (edge functions, Supabase secrets).
 *
 * Expo inlines EXPO_PUBLIC_* only when read as `process.env.NAME`, so each one is spelled out.
 */
const url = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim();
const anonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
const forceMock = process.env.EXPO_PUBLIC_BACKEND === 'mock';

export type BackendMode = 'mock' | 'live';

export const backend: { mode: BackendMode; url: string; anonKey: string; campusId: string; sso: SsoConfig } = {
  mode: url && anonKey && !forceMock ? 'live' : 'mock',
  url,
  anonKey,
  /** The chapter this build serves (theme/chapter.ts). New accounts are created on this campus. */
  campusId: (process.env.EXPO_PUBLIC_CAMPUS_ID ?? '').trim() || 'rsu',
  sso: ssoConfig({
    kind: process.env.EXPO_PUBLIC_SSO_KIND,
    domain: process.env.EXPO_PUBLIC_SSO_DOMAIN,
    providerId: process.env.EXPO_PUBLIC_SSO_PROVIDER_ID,
    provider: process.env.EXPO_PUBLIC_SSO_OIDC_PROVIDER,
    scopes: process.env.EXPO_PUBLIC_SSO_SCOPES,
    label: process.env.EXPO_PUBLIC_SSO_LABEL,
    portals: process.env.EXPO_PUBLIC_SSO_PORTALS,
  }),
};

export const isLive = backend.mode === 'live';
