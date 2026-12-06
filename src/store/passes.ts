import { create } from 'zustand';

import type { CampusEvent } from '@/data/events';
import type { Portal } from '@/lib/backend';
import { tickets, TicketsError } from '@/lib/tickets';
import { readSaved, writeSaved } from '@/lib/tickets/device';
import { useCatalogue } from '@/store/catalogue';
import type { Ticket } from '@/store/events';

/**
 * Live mode: each ticket's signed pass (the QR the door checks offline), kept on this phone with the
 * ticket itself, so a ticket opens at the gate with no data even after the app restarts. Refreshed
 * whenever the ticket opens with signal: a transfer or a cancellation replaces or removes it.
 * The pass is never logged, toasted or put in a notification.
 */
export type SavedPass = { pass: string; serial: number; eventId: string; fetchedAt: number; ticket: Ticket; event?: CampusEvent };

/** Why a ticket has no pass: it moved to someone else, can't be shown any more, or passes are off. */
export type PassGone = 'not_yours' | 'not_valid' | 'event_cancelled' | 'passes_not_configured';

type Saved = { v: 1; owner: string; passes: Record<string, SavedPass> };

type PassesState = {
  owner: string | null;
  passes: Record<string, SavedPass>;
  /** The latest reason a ticket's pass was taken away, by ticket id. */
  gone: Record<string, PassGone>;
  /** Loads this account's saved passes (once per account). */
  load: (owner: string) => Promise<void>;
  /** Fetches the ticket's pass from the server and saves it. Offline, the saved one stays. */
  refresh: (portal: Portal, owner: string, ticket: Ticket) => Promise<SavedPass | null>;
};

const key = (owner: string) => `campus-hub-passes:${owner}`;
const GONE = new Set<string>(['not_yours', 'not_valid', 'event_cancelled', 'passes_not_configured']);

export const usePasses = create<PassesState>((set, get) => ({
  owner: null,
  passes: {},
  gone: {},

  load: async (owner) => {
    if (get().owner === owner) return;
    const saved = await readSaved<Saved>(key(owner));
    set({ owner, passes: saved?.v === 1 && saved.owner === owner ? saved.passes : {}, gone: {} });
  },

  refresh: async (portal, owner, ticket) => {
    if (!ticket.dbId) return null;
    await get().load(owner);
    const persist = () => void writeSaved(key(owner), { v: 1, owner, passes: get().passes } satisfies Saved);
    try {
      const p = await tickets.pass(portal, ticket.dbId);
      // The event too: with no signal after a restart, the catalogue can't load, and the ticket still has to open.
      const event = useCatalogue.getState().events.find((e) => e.id === ticket.eventId) ?? get().passes[ticket.dbId]?.event;
      const saved: SavedPass = { pass: p.pass, serial: p.serial, eventId: p.eventId, fetchedAt: Date.now(), ticket, ...(event ? { event } : {}) };
      set((s) => ({ passes: { ...s.passes, [ticket.dbId!]: saved }, gone: Object.fromEntries(Object.entries(s.gone).filter(([k]) => k !== ticket.dbId)) }));
      persist();
      return saved;
    } catch (e) {
      if (e instanceof TicketsError && GONE.has(e.code)) {
        const { [ticket.dbId]: _dropped, ...rest } = get().passes;
        set((s) => ({ passes: rest, gone: { ...s.gone, [ticket.dbId!]: e.code as PassGone } }));
        persist();
        return null;
      }
      // Offline or a hiccup: the pass already on the phone keeps working.
      return get().passes[ticket.dbId] ?? null;
    }
  },
}));
