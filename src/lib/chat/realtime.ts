/**
 * Live channels (Supabase Realtime Broadcast, private): `chat:<id>` for one chat's new messages,
 * edits, reactions, votes, receipts and typing; `chat-inbox:<you>` for chats that reach you (a new
 * direct chat, being added or removed). The database decides who may listen and send
 * (chat_topic_allowed, migration 20261207100004); the server writes everything but typing.
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

export type Handlers = Record<string, (payload: Record<string, unknown>) => void>;

type Entry = { channel: RealtimeChannel | null; client: SupabaseClient | null; closed: boolean };

export function createChannels(getClient: () => Promise<SupabaseClient | null>) {
  const open = new Map<string, Entry>();

  async function subscribe(topic: string, handlers: Handlers, onStatus?: (ok: boolean) => void) {
    if (open.has(topic)) return;
    const entry: Entry = { channel: null, client: null, closed: false };
    open.set(topic, entry);
    try {
      const client = await getClient();
      if (entry.closed) return;
      if (!client) {
        open.delete(topic);
        return;
      }
      // The signed-in account's token, so the private channel's rules see who's asking.
      await client.realtime.setAuth();
      if (entry.closed) return;
      const channel = client.channel(topic, { config: { private: true, broadcast: { self: false } } });
      for (const [event, fn] of Object.entries(handlers)) {
        channel.on('broadcast', { event }, (msg) => fn((msg.payload ?? {}) as Record<string, unknown>));
      }
      channel.subscribe((status) => onStatus?.(status === 'SUBSCRIBED'));
      entry.channel = channel;
      entry.client = client;
    } catch {
      open.delete(topic);
    }
  }

  function unsubscribe(topic: string) {
    const entry = open.get(topic);
    if (!entry) return;
    entry.closed = true;
    open.delete(topic);
    if (entry.channel && entry.client) void entry.client.removeChannel(entry.channel);
  }

  /** Typing goes from phone to phone (members only; never stored). */
  function send(topic: string, event: string, payload: Record<string, unknown>) {
    const channel = open.get(topic)?.channel;
    if (channel) void channel.send({ type: 'broadcast', event, payload }).catch(() => undefined);
  }

  return {
    subscribe,
    unsubscribe,
    send,
    has: (topic: string) => open.has(topic),
    topics: () => [...open.keys()],
    closeAll() {
      for (const topic of [...open.keys()]) unsubscribe(topic);
    },
  };
}

export type Channels = ReturnType<typeof createChannels>;
