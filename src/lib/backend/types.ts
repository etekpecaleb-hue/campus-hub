import type { Access, ClaimStatus, Portal } from './portals';

/** Why a sign-in step failed, in words the screens can show (see errors.ts). */
export type AuthErrorCode =
  | 'wrong_code'
  | 'too_many'
  | 'send_failed'
  | 'no_account'
  | 'not_allowed'
  | 'not_school_email'
  | 'email_taken'
  | 'suspended'
  | 'offline'
  | 'not_signed_in'
  | 'sso_off'
  | 'unknown';

export type AuthFailure = { ok: false; code: AuthErrorCode; message: string };
export type AuthResult<T extends object = object> = ({ ok: true } & T) | AuthFailure;

export type CodeChannel = 'sms' | 'whatsapp';

export type PhoneOptions = {
  /** How the student asked to get the code (onboarding offers SMS or WhatsApp). */
  channel?: CodeChannel;
  /** Student sign-up: a new number may create an account. Log-ins never create accounts. */
  signUp?: boolean;
  /** Mock mode only: how long "checking" takes, matching each screen's prototype timing. */
  mockDelayMs?: number;
};

export type MockDelay = { mockDelayMs?: number };

/** "I'm a student here": what sign-up collects, sent once at the end of onboarding. */
export type StudentClaim = {
  method: 'matric' | 'email';
  matric?: string;
  /** The full school address, e.g. tobi.adeyemi@student.rsu.edu.ng */
  email?: string;
  firstName?: string;
  lastName?: string;
  level?: string;
  department?: string;
  /** Private storage path of the ID card photo (matric path). */
  idCardPath?: string;
};

/** What a portal's stored sign-in turned out to be when the app started. */
export type Restored =
  | { kind: 'none' }
  | { kind: 'signed_in'; access: Access }
  /** A sign-in is stored but the server couldn't be reached to confirm it (offline at launch). */
  | { kind: 'unconfirmed' };

export interface SsoAdapter {
  /** True once the ICTC's single sign-on is configured (EXPO_PUBLIC_SSO_*) and the app is live. */
  readonly enabled: boolean;
  /** Button text, e.g. "Sign in with your university account". */
  readonly label: string;
  /** Portals that offer the button. */
  readonly portals: readonly Portal[];
  /** Start the university sign-in: the web leaves for the school's page; phones open a browser sheet. */
  start(portal: Portal): Promise<AuthResult<{ access: Access | null }>>;
  /** Finish when the school's page sends the person back (/auth/callback?portal=…&code=…). */
  finish(portal: Portal, url: string): Promise<AuthResult<{ access: Access }>>;
}

/**
 * Every way into Campus Hub. Mock mode (mock-auth.ts) reproduces the prototype exactly; live mode
 * (live-auth.ts) talks to Supabase Auth and the database.
 */
export interface AuthService {
  readonly mode: 'mock' | 'live';
  /** Text a 6-digit code to a Nigerian number (any format: 0803…, +234 803…). */
  sendPhoneCode(portal: Portal, phone: string, options?: PhoneOptions): Promise<AuthResult>;
  /**
   * Check the code. A log-in also checks the account may open this portal (roles from the
   * database) and keeps that portal's sign-in on this device. `access` is null in mock mode.
   */
  verifyPhoneCode(portal: Portal, phone: string, code: string, options?: PhoneOptions): Promise<AuthResult<{ access: Access | null }>>;
  /** Sign-up: email a one-time confirmation link to the student's school address. */
  sendSchoolEmailLink(email: string, options?: MockDelay): Promise<AuthResult>;
  /** The "Resend link" button. */
  resendSchoolEmailLink(email: string): Promise<AuthResult>;
  /** After "I've tapped the link": is that address confirmed on this account yet? */
  checkSchoolEmail(email: string, options?: MockDelay): Promise<AuthResult<{ confirmed: boolean }>>;
  /** End of sign-up: match the student against the university's records. */
  submitStudentClaim(claim: StudentClaim): Promise<AuthResult<{ status: ClaimStatus; access: Access | null }>>;
  /** Who is signed in to this portal on this device, checked with the server. */
  restore(portal: Portal): Promise<Restored>;
  signOut(portal: Portal): Promise<void>;
  /** A portal's sign-in ended or its roles changed outside the app's own screens (expired, revoked). */
  onChange(listener: (portal: Portal, access: Access | null) => void): () => void;
  readonly sso: SsoAdapter;
}
