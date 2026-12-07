/**
 * How calls reach the signed-in accounts, registered once by lib/backend in live mode (next to
 * setChatAuth), so screens never touch the Supabase client.
 *
 *  · `app`: the account the shared student/staff app is showing (`session.as`).
 *  · `runner`: the runner portal's own sign-in (runner calls ring in the runner app).
 *
 * `token` is the access token for the call functions over plain HTTP; `client` the Supabase client
 * for live channels (call:<id>, call-inbox:<you>), whose rules the database keeps.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type CallSide = 'app' | 'runner';

export type CallAuth = {
  token: (side: CallSide) => Promise<string | null | undefined> | string | null | undefined;
  client: (side: CallSide) => Promise<SupabaseClient | null>;
  /** The profile id signed in on that side, or null. */
  user: (side: CallSide) => string | null;
};

let auth: CallAuth | null = null;

export function setCallAuth(next: CallAuth | null) {
  auth = next;
}

export const callAuth = () => auth;
export const callToken = async (side: CallSide) => (auth ? ((await auth.token(side)) ?? null) : null);
export const callClient = async (side: CallSide) => (auth ? auth.client(side) : null);
