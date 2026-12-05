import { isPortal, type Portal } from './portals';

/**
 * University single sign-on, ready for when the ICTC chooses one. Off until configured.
 *
 *  - SAML 2.0: the ICTC's identity provider is registered with Supabase (`supabase sso add`), and the
 *    app starts sign-in by the school's email domain or by the provider's id.
 *  - OpenID Connect: one of Supabase's OAuth providers that speaks OIDC (for example `azure` for
 *    Microsoft 365 / Entra ID, `keycloak`, or `google` for Google Workspace school accounts).
 *
 * No React Native imports: the auth tests run this in plain Node.
 */
export type SsoConfig =
  | { kind: 'off' }
  | { kind: 'saml'; domain?: string; providerId?: string; label: string; portals: Portal[] }
  | { kind: 'oidc'; provider: string; scopes?: string; label: string; portals: Portal[] };

export type SsoEnv = {
  kind?: string;
  domain?: string;
  providerId?: string;
  provider?: string;
  scopes?: string;
  label?: string;
  /** Comma-separated portals that offer the button. Default: student, staff. */
  portals?: string;
};

const DEFAULT_LABEL = 'Sign in with your university account';

export function ssoConfig(env: SsoEnv): SsoConfig {
  const kind = env.kind?.trim().toLowerCase();
  const label = env.label?.trim() || DEFAULT_LABEL;
  const listed = (env.portals ?? 'student,staff')
    .split(',')
    .map((p) => p.trim())
    .filter(isPortal);
  const portals = listed.length ? listed : (['student', 'staff'] as Portal[]);
  if (kind === 'saml') {
    const domain = env.domain?.trim() || undefined;
    const providerId = env.providerId?.trim() || undefined;
    if (!domain && !providerId) return { kind: 'off' };
    return { kind: 'saml', domain, providerId, label, portals };
  }
  if (kind === 'oidc') {
    const provider = env.provider?.trim();
    if (!provider) return { kind: 'off' };
    return { kind: 'oidc', provider, scopes: env.scopes?.trim() || undefined, label, portals };
  }
  return { kind: 'off' };
}
