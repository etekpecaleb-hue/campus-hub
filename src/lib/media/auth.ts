/**
 * How media gets the signed-in user's Supabase access token. No supabase-js here: lib/backend
 * registers a getter once in live mode (`setMediaAuth`, next to payments' `setPaymentsAuth`), so
 * uploads don't depend on how sign-in is built.
 */
import type { MediaAs } from './types';

type TokenGetter = (as: MediaAs) => Promise<string | null | undefined> | string | null | undefined;
let getToken: TokenGetter | null = null;
const listeners = new Set<() => void>();

/** Tell media how to get the access token for the account an upload acts for. `null` on sign-out of everything. */
export function setMediaAuth(getter: TokenGetter | null) {
  getToken = getter;
  listeners.forEach((l) => l());
}

export async function mediaToken(as: MediaAs): Promise<string | null> {
  return getToken ? ((await getToken(as)) ?? null) : null;
}

export function onMediaAuthChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The user id inside a Supabase access token (its `sub`), without checking the signature: the server does that. */
export function userIdOf(token: string): string | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const claims = JSON.parse(atob(base64)) as { sub?: unknown };
    return typeof claims.sub === 'string' && claims.sub ? claims.sub : null;
  } catch {
    return null;
  }
}
