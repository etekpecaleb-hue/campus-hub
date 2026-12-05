import type { SupabaseClient } from '@supabase/supabase-js';

import { toE164 } from '../phone';
import { authFailure, failure } from './errors';
import { canOpen, PORTAL_ACCESS, type Access, type AppRole, type ClaimStatus, type Portal } from './portals';
import type { SsoConfig } from './sso-config';
import type { AuthFailure, AuthResult, AuthService, Restored, SsoAdapter } from './types';

/**
 * Live sign-in on Supabase Auth.
 *
 *  - Phone: Supabase phone OTP. The code is texted by the auth-send-sms hook (Termii); see
 *    supabase/README.md. Log-ins never create accounts (`shouldCreateUser: false`); only student
 *    sign-up does.
 *  - Portals: after the code, my_access() returns the account's roles on its campus and store
 *    memberships, and canOpen() (portals.ts) decides whether this portal opens.
 *  - School email: the signed-in student adds their school address (updateUser), which sends the
 *    one-time confirmation link; "I've tapped the link" asks the server whether it is confirmed.
 *  - SSO: SAML (signInWithSSO) or an OIDC provider (signInWithOAuth), off until configured.
 *
 * Everything platform-specific comes in through `deps`, so this file runs in the Node tests with a
 * fake client. The import from @supabase/supabase-js is types only.
 */
export type LiveDeps = {
  /** The Supabase client that keeps this portal's sign-in (client.ts). */
  client: (portal: Portal) => Promise<SupabaseClient>;
  /** Whether a sign-in for this portal is stored on this device (checked before making a client). */
  hasStoredSession: (portal: Portal) => Promise<boolean>;
  campusId: string;
  /** An address in this app to come back to after a link or a university sign-in. */
  redirectUrl: (path: string, params?: Record<string, string>) => string;
  /** Web: go to the university's sign-in page. Phones: open it in a sheet and return the address it came back to. */
  openSignIn: (url: string, returnUrl: string) => Promise<string | null>;
  sso: SsoConfig;
};

type Listener = (portal: Portal, access: Access | null) => void;

/** my_access() → Access. */
function parseAccess(data: unknown): Access | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as { user_id?: string; campus_id?: string | null; roles?: unknown; vendor_ids?: unknown; claim?: string };
  if (!d.user_id) return null;
  return {
    userId: d.user_id,
    campusId: d.campus_id ?? null,
    roles: Array.isArray(d.roles) ? (d.roles.filter((r) => typeof r === 'string') as AppRole[]) : [],
    vendorIds: Array.isArray(d.vendor_ids) ? d.vendor_ids.map(String) : [],
    claim: (d.claim ?? 'none') as ClaimStatus,
  };
}

async function readAccess(client: SupabaseClient): Promise<AuthResult<{ access: Access }>> {
  const { data, error } = await client.rpc('my_access');
  if (error) return authFailure(error);
  const access = parseAccess(data);
  return access ? { ok: true, access } : failure('not_signed_in');
}

/** The refusal for an account that may not open this portal. */
const refusal = (portal: Portal): AuthFailure => (portal === 'student' ? failure('no_account') : failure('not_allowed'));

export function createLiveAuth(deps: LiveDeps): AuthService {
  const listeners = new Set<Listener>();
  const watched = new Set<Portal>();
  const emit = (portal: Portal, access: Access | null) => listeners.forEach((l) => l(portal, access));

  /** The portal's client, watching for sign-outs and token refreshes the screens didn't start. */
  async function client(portal: Portal) {
    const c = await deps.client(portal);
    if (!watched.has(portal)) {
      watched.add(portal);
      c.auth.onAuthStateChange((event) => {
        // Supabase advises against calling it back from inside this callback, so step out first.
        if (event === 'SIGNED_OUT') setTimeout(() => emit(portal, null), 0);
        if (event === 'TOKEN_REFRESHED') {
          setTimeout(async () => {
            const result = await readAccess(c);
            // Roles can be removed (a student who left); offline refreshes change nothing.
            if (result.ok) emit(portal, result.access);
            else if (result.code === 'not_signed_in') emit(portal, null);
          }, 0);
        }
      });
    }
    return c;
  }

  /** Signed in with a session: may it open this portal? Signs back out if not. */
  async function admit(portal: Portal, c: SupabaseClient, signUp: boolean): Promise<AuthResult<{ access: Access }>> {
    const result = await readAccess(c);
    if (!result.ok) {
      await c.auth.signOut({ scope: 'local' });
      return result;
    }
    if (!signUp && !canOpen(portal, result.access)) {
      await c.auth.signOut({ scope: 'local' });
      return refusal(portal);
    }
    return result;
  }

  const sso: SsoAdapter = {
    enabled: deps.sso.kind !== 'off',
    label: deps.sso.kind === 'off' ? '' : deps.sso.label,
    portals: deps.sso.kind === 'off' ? [] : deps.sso.portals,
    async start(portal) {
      const config = deps.sso;
      if (config.kind === 'off' || !config.portals.includes(portal)) return failure('sso_off');
      const c = await client(portal);
      const returnUrl = deps.redirectUrl('/auth/callback', { portal });
      let url: string | null | undefined;
      if (config.kind === 'saml') {
        const { data, error } = await c.auth.signInWithSSO(
          config.domain ? { domain: config.domain, options: { redirectTo: returnUrl } } : { providerId: config.providerId ?? '', options: { redirectTo: returnUrl } },
        );
        if (error) return authFailure(error);
        url = data?.url;
      } else {
        const { data, error } = await c.auth.signInWithOAuth({
          // Any OIDC-capable provider Supabase supports (azure, keycloak, google, …), set in the dashboard.
          provider: config.provider as Parameters<SupabaseClient['auth']['signInWithOAuth']>[0]['provider'],
          options: { redirectTo: returnUrl, scopes: config.scopes, skipBrowserRedirect: true },
        });
        if (error) return authFailure(error);
        url = data?.url;
      }
      if (!url) return failure('unknown');
      const back = await deps.openSignIn(url, returnUrl);
      // The web has left the page by now; phones come back with the address to finish on.
      if (back) {
        const done = await sso.finish(portal, back);
        return done.ok ? { ok: true, access: done.access } : done;
      }
      return { ok: true, access: null };
    },
    async finish(portal, url) {
      let params: URLSearchParams;
      try {
        const u = new URL(url);
        params = new URLSearchParams(u.search || u.hash.replace(/^#/, ''));
      } catch {
        return failure('unknown');
      }
      if (params.get('error')) return failure('not_allowed', params.get('error_description') ?? undefined);
      const code = params.get('code');
      if (!code) return failure('unknown');
      const c = await client(portal);
      const { data, error } = await c.auth.exchangeCodeForSession(code);
      if (error || !data.session) return authFailure(error);
      // A student arriving through the university's sign-in: their school email (vouched for by the
      // university) is their claim, matched against the records like any other.
      const first = await readAccess(c);
      const email = data.session.user.email;
      if (portal === 'student' && first.ok && !first.access.roles.includes('student') && first.access.claim === 'none' && email) {
        await c.rpc('submit_student_claim', { p_method: 'email', p_email: email });
      }
      return admit(portal, c, false);
    },
  };

  return {
    mode: 'live',

    async sendPhoneCode(portal, phone, options = {}) {
      const c = await client(portal);
      const signUp = !!options.signUp && (PORTAL_ACCESS[portal] as { signUp?: boolean }).signUp === true;
      const { error } = await c.auth.signInWithOtp({
        phone: toE164(phone),
        // The SMS hook decides the route (Termii DND); Supabase's own WhatsApp option needs Twilio.
        options: { shouldCreateUser: signUp, channel: 'sms', data: signUp ? { campus_id: deps.campusId } : undefined },
      });
      return error ? authFailure(error, 'send_failed') : { ok: true };
    },

    async verifyPhoneCode(portal, phone, code, options = {}) {
      const c = await client(portal);
      const { data, error } = await c.auth.verifyOtp({ phone: toE164(phone), token: code, type: 'sms' });
      if (error || !data.session) return authFailure(error, 'wrong_code');
      return admit(portal, c, !!options.signUp);
    },

    async sendSchoolEmailLink(email) {
      const c = await client('student');
      const { data } = await c.auth.getUser();
      const user = data.user;
      if (!user) return failure('not_signed_in');
      // Already confirmed on this account (tapped earlier): nothing to send.
      if (user.email?.toLowerCase() === email.toLowerCase() && user.email_confirmed_at) return { ok: true };
      const { error } = await c.auth.updateUser({ email }, { emailRedirectTo: deps.redirectUrl('/onboarding/school') });
      return error ? authFailure(error, 'send_failed') : { ok: true };
    },

    async resendSchoolEmailLink(email) {
      const c = await client('student');
      const { error } = await c.auth.resend({ type: 'email_change', email, options: { emailRedirectTo: deps.redirectUrl('/onboarding/school') } });
      return error ? authFailure(error, 'send_failed') : { ok: true };
    },

    async checkSchoolEmail(email) {
      const c = await client('student');
      const { data, error } = await c.auth.getUser();
      if (error || !data.user) return authFailure(error, 'not_signed_in');
      const confirmed = data.user.email?.toLowerCase() === email.toLowerCase() && !!data.user.email_confirmed_at;
      return { ok: true, confirmed };
    },

    async submitStudentClaim(claim) {
      const c = await client('student');
      const { data, error } = await c.rpc('submit_student_claim', {
        p_method: claim.method,
        p_matric: claim.matric ?? null,
        p_email: claim.email ?? null,
        p_first_name: claim.firstName ?? null,
        p_last_name: claim.lastName ?? null,
        p_level: claim.level ?? null,
        p_department: claim.department ?? null,
        p_id_card_path: claim.idCardPath ?? null,
      });
      if (error) return authFailure(error);
      const access = await readAccess(c);
      return { ok: true, status: String(data) as ClaimStatus, access: access.ok ? access.access : null };
    },

    async restore(portal): Promise<Restored> {
      if (!(await deps.hasStoredSession(portal))) return { kind: 'none' };
      const c = await client(portal);
      const { data } = await c.auth.getSession();
      if (!data.session) return { kind: 'none' };
      const result = await readAccess(c);
      if (result.ok) {
        if (canOpen(portal, result.access)) return { kind: 'signed_in', access: result.access };
        // The role was taken away since (a student who left, a runner who stopped): end the sign-in.
        await c.auth.signOut({ scope: 'local' });
        return { kind: 'none' };
      }
      return result.code === 'not_signed_in' ? { kind: 'none' } : { kind: 'unconfirmed' };
    },

    async signOut(portal) {
      if (!(await deps.hasStoredSession(portal))) return;
      const c = await client(portal);
      await c.auth.signOut({ scope: 'local' });
    },

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    sso,
  };
}
