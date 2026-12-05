import { failure } from './errors';
import type { AuthService, SsoAdapter } from './types';

/**
 * Mock sign-in: the prototype's test flow, unchanged. No SMS or email is sent. Any Nigerian number
 * works, any 6 digits pass except WRONG_CODE (which shows the wrong-code state), and the screens
 * offer to fill TEST_CODE. A live staging project can mirror this with a Supabase test number
 * (supabase/README.md → "Test number").
 *
 * No React Native imports: the auth tests run this in plain Node.
 */
export const TEST_PHONE = '8031234567';
export const TEST_CODE = '246810';
export const WRONG_CODE = '000000';

/** The prototype's own "checking…" pause, used where a screen doesn't give its own. */
const DEFAULT_DELAY = 800;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const ssoOff: SsoAdapter = {
  enabled: false,
  label: '',
  portals: [],
  start: async () => failure('sso_off'),
  finish: async () => failure('sso_off'),
};

export function createMockAuth(): AuthService {
  return {
    mode: 'mock',
    sendPhoneCode: async () => ({ ok: true }),
    verifyPhoneCode: async (_portal, _phone, code, options) => {
      await wait(options?.mockDelayMs ?? DEFAULT_DELAY);
      if (code === WRONG_CODE) return failure('wrong_code');
      return { ok: true, access: null };
    },
    sendSchoolEmailLink: async (_email, options) => {
      await wait(options?.mockDelayMs ?? DEFAULT_DELAY);
      return { ok: true };
    },
    resendSchoolEmailLink: async () => ({ ok: true }),
    checkSchoolEmail: async (_email, options) => {
      await wait(options?.mockDelayMs ?? DEFAULT_DELAY);
      return { ok: true, confirmed: true };
    },
    // As the prototype tells students: a school email verifies at once, a matric number within a day.
    submitStudentClaim: async (claim) => ({ ok: true, status: claim.method === 'email' ? 'matched' : 'needs_review', access: null }),
    restore: async () => ({ kind: 'none' }),
    signOut: async () => undefined,
    onChange: () => () => undefined,
    sso: ssoOff,
  };
}
