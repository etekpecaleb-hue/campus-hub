import type { AuthErrorCode, AuthFailure } from './types';

/** What each failure says on screen. */
export const AUTH_MESSAGES: Record<AuthErrorCode, string> = {
  wrong_code: 'That code didn’t match. Check the latest message and try again.',
  too_many: 'Too many tries. Wait a minute, then ask for a new code.',
  send_failed: 'We couldn’t send the code just now. Try again in a moment.',
  no_account: 'There’s no Campus Hub account with this number yet.',
  not_allowed: 'This number isn’t set up for this portal.',
  not_school_email: 'Use your school email address.',
  email_taken: 'That school email is already on another account.',
  suspended: 'This account is suspended. Contact Campus Hub support.',
  offline: 'Couldn’t reach Campus Hub. Check your connection and try again.',
  not_signed_in: 'Your session ended. Start again with your phone number.',
  sso_off: 'University sign-in isn’t switched on yet.',
  unknown: 'Something went wrong. Try again in a moment.',
};

export const failure = (code: AuthErrorCode, message = AUTH_MESSAGES[code]): AuthFailure => ({ ok: false, code, message });

/** The parts of a Supabase AuthError / PostgrestError we read. */
export type ErrorLike = { code?: string | number; status?: number; message?: string; name?: string } | null | undefined;

/** Supabase Auth's error codes (https://supabase.com/docs/guides/auth/debugging/error-codes) → ours. */
const BY_CODE: Record<string, AuthErrorCode> = {
  otp_expired: 'wrong_code', // Supabase uses this for wrong and expired codes alike
  invalid_credentials: 'wrong_code',
  over_sms_send_rate_limit: 'too_many',
  over_request_rate_limit: 'too_many',
  over_email_send_rate_limit: 'too_many',
  sms_send_failed: 'send_failed',
  otp_disabled: 'no_account', // "Signups not allowed for otp": the number has no account
  signup_disabled: 'no_account',
  user_not_found: 'no_account',
  user_banned: 'suspended',
  email_exists: 'email_taken',
  email_address_invalid: 'not_school_email',
  session_not_found: 'not_signed_in',
  session_expired: 'not_signed_in',
  refresh_token_not_found: 'not_signed_in',
  refresh_token_already_used: 'not_signed_in',
  bad_jwt: 'not_signed_in',
  no_authorization: 'not_signed_in',
  sso_provider_not_found: 'sso_off',
  saml_provider_disabled: 'sso_off',
  provider_disabled: 'sso_off',
  // Raised by our own database functions (supabase/migrations).
  not_school_email: 'not_school_email',
  not_signed_in: 'not_signed_in',
};

/** Turn whatever Supabase returned into a failure the screens can show. */
export function authFailure(error: ErrorLike, fallback: AuthErrorCode = 'unknown'): AuthFailure {
  if (!error) return failure(fallback);
  const code = typeof error.code === 'string' ? error.code : '';
  if (BY_CODE[code]) return failure(BY_CODE[code]);
  const message = error.message ?? '';
  // Database exceptions arrive as the message ("not_school_email"), with Postgres' own code.
  const raised = message.match(/^[a-z_]+$/)?.[0];
  if (raised && BY_CODE[raised]) return failure(BY_CODE[raised]);
  if (error.name === 'AuthRetryableFetchError' || error.status === 0 || /network|fetch|timed? ?out|Failed to fetch/i.test(message)) return failure('offline');
  if (/token has expired or is invalid|invalid otp|otp.*(expired|invalid)/i.test(message)) return failure('wrong_code');
  if (/signups? not allowed/i.test(message)) return failure('no_account');
  if (error.status === 429) return failure('too_many');
  if (error.status === 401 || error.status === 403) return failure('not_signed_in');
  return failure(fallback);
}
