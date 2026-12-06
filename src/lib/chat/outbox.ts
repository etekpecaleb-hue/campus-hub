/**
 * Live mode: messages waiting to be sent. A message shows at once (the clock tick); the outbox
 * uploads its files, sends it, and keeps trying while the phone is offline or the server is busy,
 * and across restarts (it's saved on the phone). Each chat's messages go in the order they were
 * written; a message the server refuses for good (blocked, not a member…) is handed back.
 *
 * Every message has its own id from the phone, so sending it twice can't make two.
 * No React Native imports: the unit tests run this in plain Node.
 */
import { ChatError, isRetryable, type NewMessage } from './types';

export type OutboxItem = {
  /** The message's id (a uuid made on the phone). */
  id: string;
  /** The chat's id in the app (`dm-<person>` for direct chats). */
  chatKey: string;
  /** What to send. Local files are swapped for media refs as their uploads finish. */
  message: NewMessage;
  /** Database ids: the message replied to and the people mentioned. */
  replyTo?: string | null;
  mentions?: string[];
  createdAt: number;
  attempts: number;
  nextAt: number;
  lastError?: string;
};

export type OutboxStorage = {
  read: () => Promise<string | null> | string | null;
  write: (value: string) => Promise<void> | void;
};

export type OutboxDeps = {
  /** Where waiting messages are kept between launches (null: memory only). */
  storage?: OutboxStorage | null;
  /**
   * Uploads the files, finds the chat and sends. Throws a ChatError when it can't; anything else
   * counts as being offline. `save` records progress (an upload's ref) so a retry doesn't repeat it.
   */
  deliver: (item: OutboxItem, save: (patch: Partial<OutboxItem>) => void) => Promise<unknown>;
  onSent?: (item: OutboxItem, result: unknown) => void;
  /** The server refused it for good (`code` from the database). */
  onFailed?: (item: OutboxItem, code: string) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
};

/** How long to wait before trying again: 2 s, 4 s, 8 s… up to a minute (a minute for the rate limit). */
export function backoffMs(attempts: number, code?: string) {
  if (code === 'slow_down') return 60_000;
  return Math.min(60_000, 2_000 * 2 ** Math.max(0, attempts - 1));
}

const isItem = (x: unknown): x is OutboxItem =>
  !!x && typeof x === 'object' && typeof (x as OutboxItem).id === 'string' && typeof (x as OutboxItem).chatKey === 'string' && !!(x as OutboxItem).message;

export function createOutbox(deps: OutboxDeps) {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let items: OutboxItem[] = [];
  let loaded: Promise<void> | null = null;
  let paused = false;
  let running: Promise<void> | null = null;
  let again = false;
  let timer: unknown = null;

  async function persist() {
    try {
      await deps.storage?.write(JSON.stringify(items));
    } catch {
      // Storage full or unavailable: the messages still go out while the app stays open.
    }
  }

  function load() {
    loaded ??= (async () => {
      try {
        const raw = await deps.storage?.read();
        const saved = raw ? (JSON.parse(raw) as unknown) : [];
        if (Array.isArray(saved)) items = [...saved.filter(isItem).filter((s) => !items.some((i) => i.id === s.id)), ...items];
      } catch {
        // Unreadable: start empty.
      }
    })();
    return loaded;
  }

  function schedule() {
    if (timer) clearTimer(timer);
    timer = null;
    if (paused || items.length === 0) return;
    const wait = Math.max(0, Math.min(...items.map((i) => i.nextAt)) - now());
    timer = setTimer(() => {
      timer = null;
      void flush();
    }, wait);
  }

  async function run() {
    await load();
    // Per chat, oldest first: a message that has to wait holds back the ones written after it.
    const held = new Set<string>();
    for (const item of [...items].sort((a, b) => a.createdAt - b.createdAt)) {
      if (paused) break;
      if (held.has(item.chatKey) || !items.includes(item)) continue;
      if (item.nextAt > now()) {
        held.add(item.chatKey);
        continue;
      }
      try {
        const result = await deps.deliver(item, (patch) => {
          Object.assign(item, patch);
          void persist();
        });
        items = items.filter((i) => i !== item);
        await persist();
        deps.onSent?.(item, result);
      } catch (e) {
        const code = e instanceof ChatError ? e.code : 'offline';
        if (isRetryable(code)) {
          item.attempts += 1;
          item.nextAt = now() + backoffMs(item.attempts, code);
          item.lastError = code;
          await persist();
          held.add(item.chatKey);
          // Offline or signed out: everything else would fail the same way.
          if (code === 'offline' || code === 'sign_in_required') for (const i of items) held.add(i.chatKey);
        } else {
          items = items.filter((i) => i !== item);
          await persist();
          deps.onFailed?.(item, code);
        }
      }
    }
  }

  /** Sends whatever is due. Calls during a run start one more run after it. */
  function flush(): Promise<void> {
    if (paused) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await run();
      } while (again && !paused);
    })().finally(() => {
      running = null;
      schedule();
    });
    return running;
  }

  return {
    /** Loads what was waiting from last time and starts sending. */
    start() {
      paused = false;
      return flush();
    },
    /** A new message to send (it's already on screen as pending). */
    enqueue(input: Omit<OutboxItem, 'attempts' | 'nextAt' | 'createdAt'> & { createdAt?: number }) {
      const item: OutboxItem = { ...input, createdAt: input.createdAt ?? now(), attempts: 0, nextAt: now() };
      items = [...items.filter((i) => i.id !== item.id), item];
      void persist();
      return flush();
    },
    /** Stops trying to send this one (it was deleted while waiting). False if it isn't waiting (any more). */
    remove(id: string) {
      const had = items.some((i) => i.id === id);
      items = items.filter((i) => i.id !== id);
      void persist();
      return had;
    },
    /** Offline: wait without trying. */
    pause() {
      paused = true;
      if (timer) clearTimer(timer);
      timer = null;
    },
    /** Back online (or asked to): try everything now. */
    resume() {
      paused = false;
      for (const i of items) i.nextAt = Math.min(i.nextAt, now());
      return flush();
    },
    /** What's waiting, oldest first. */
    pending: () => [...items].sort((a, b) => a.createdAt - b.createdAt),
    has: (id: string) => items.some((i) => i.id === id),
    /** Signing out: stop, keep what's saved for the next sign-in to this account. */
    stop() {
      paused = true;
      if (timer) clearTimer(timer);
      timer = null;
    },
    /** Waits for a run in progress (tests). */
    idle: () => running ?? Promise.resolve(),
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
