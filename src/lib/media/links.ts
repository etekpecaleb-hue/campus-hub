/**
 * Signed links, kept until shortly before they expire so a feed full of photos asks once per
 * photo and size, and twenty `Photo`s showing the same picture share one request. Screens subscribe
 * (hooks.ts) and repaint when a link arrives.
 */

export type Link = { url: string; expiresAt: number };

export type LinkCache = {
  /** A usable link for this key, if there is one (never one that has expired). */
  peek(key: string): string | undefined;
  /** A link for this key: the kept one while it has more than `refreshMs` left, otherwise a new one from `sign`. */
  get(key: string, sign: () => Promise<Link>): Promise<string>;
  subscribe(listener: () => void): () => void;
  /** Forget every link (sign-out). */
  clear(): void;
};

export function createLinkCache({ now, refreshMs = 5 * 60_000, max = 400 }: { now: () => number; refreshMs?: number; max?: number }): LinkCache {
  const links = new Map<string, Link>();
  const pending = new Map<string, Promise<string>>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  return {
    peek(key) {
      const link = links.get(key);
      return link && link.expiresAt > now() ? link.url : undefined;
    },
    get(key, sign) {
      const link = links.get(key);
      if (link && link.expiresAt - refreshMs > now()) return Promise.resolve(link.url);
      const inFlight = pending.get(key);
      if (inFlight) return inFlight;
      const request = sign().then(
        (fresh) => {
          pending.delete(key);
          links.delete(key);
          links.set(key, fresh);
          // Oldest first: a Map keeps insertion order.
          while (links.size > max) links.delete(links.keys().next().value as string);
          emit();
          return fresh.url;
        },
        (error: unknown) => {
          pending.delete(key);
          throw error;
        },
      );
      pending.set(key, request);
      return request;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear() {
      links.clear();
      emit();
    },
  };
}
