/**
 * How chats reach the signed-in account, registered once by lib/backend in live mode (next to
 * setPaymentsAuth, setMediaAuth and setNotifyAuth), so screens never touch the Supabase client.
 *
 *  · `token`: the access token of the account the shared app is showing (student or staff), for
 *    the chat functions over plain HTTP.
 *  · `client`: that account's Supabase client, for live channels (Realtime): new messages, typing,
 *    receipts. Private channels: the database decides who may listen (chat_topic_allowed).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type ChatAuth = {
  token: () => Promise<string | null | undefined> | string | null | undefined;
  client: () => Promise<SupabaseClient | null>;
};

let auth: ChatAuth | null = null;

export function setChatAuth(next: ChatAuth | null) {
  auth = next;
}

export const chatToken = async () => (auth ? ((await auth.token()) ?? null) : null);
export const chatClient = async () => (auth ? auth.client() : null);
