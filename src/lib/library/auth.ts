/**
 * How the library gets the signed-in account's Supabase access token. No supabase-js here:
 * lib/backend registers a getter once in live mode (`setLibraryAuth`, next to `setMediaAuth`), so
 * screens never touch the Supabase client.
 */
import type { LibraryAs } from './types';

export type LibraryTokenGetter = (as: LibraryAs) => Promise<string | null | undefined> | string | null | undefined;

let getToken: LibraryTokenGetter | null = null;

/** Tell the library how to get the access token for the account a call acts for. */
export function setLibraryAuth(getter: LibraryTokenGetter | null) {
  getToken = getter;
}

export async function libraryToken(as: LibraryAs): Promise<string | null> {
  return getToken ? ((await getToken(as)) ?? null) : null;
}
