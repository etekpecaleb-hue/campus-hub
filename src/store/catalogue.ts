import { create } from 'zustand';

import { BUSINESS_VENDOR_ID } from '@/data/business';
import type { WeeklyHours } from '@/data/hours';
import type { Vendor } from '@/data/vendors';
import { isLive } from '@/lib/backend';
import { appVendorId, catalogue, mockCatalogue, type Catalogue } from '@/lib/catalogue';
import { useSession } from '@/store/session';

/**
 * The catalogue the app shows. Mock mode: the sample data, ready at once (the very same arrays the
 * screens always used). Live mode: empty until the first load from Supabase, then refreshed in the
 * background (hooks/use-catalogue → useCatalogueSync). The vendor dashboard patches it the moment a
 * change is made and refreshes once the database has it.
 */
type CatalogueState = Catalogue & {
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** Loads (or reloads) the catalogue. Live mode only; resolves when done. */
  refresh: () => Promise<void>;
  /** Live mode: show a change from the vendor dashboard straight away. */
  patchVendor: (vendorId: string, change: (vendor: Vendor) => Vendor) => void;
  patchHours: (vendorId: string, hours: WeeklyHours) => void;
};

/** Bumped by every local patch and every save, so a load that started before them doesn't undo them. */
let edits = 0;
/** Dashboard saves on their way: a load that lands meanwhile is dropped (the last save reloads). */
let saving = 0;
let queue: Promise<unknown> = Promise.resolve();
let inFlight: Promise<void> | null = null;

export const useCatalogue = create<CatalogueState>((set, get) => ({
  ...(isLive ? { vendors: [], events: [], hours: {} } : mockCatalogue),
  status: isLive ? 'idle' : 'ready',

  refresh: () => {
    if (!isLive) return Promise.resolve();
    if (inFlight) return inFlight;
    if (get().status !== 'ready') set({ status: 'loading' });
    const load = async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const startedAt = edits;
        const next = await catalogue.load();
        if (saving > 0 && get().status === 'ready') return;
        if (startedAt === edits) {
          set({ ...next, status: 'ready' });
          return;
        }
        // A dashboard change landed while loading: load again so it isn't undone.
      }
    };
    inFlight = load()
      .catch(() => {
        if (get().status !== 'ready') set({ status: 'error' });
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  },

  patchVendor: (vendorId, change) => {
    edits++;
    set((s) => ({ vendors: s.vendors.map((v) => (v.id === vendorId ? change(v) : v)) }));
  },
  patchHours: (vendorId, hours) => {
    edits++;
    set((s) => ({ hours: { ...s.hours, [vendorId]: hours } }));
  },
}));

/**
 * Live mode: saves a vendor dashboard change, one at a time and in order, then reloads the
 * catalogue once the last one has landed (which also puts back a change that was refused).
 */
export function writeThrough<T>(job: () => Promise<T>): Promise<T> {
  saving++;
  const run = queue.then(job).finally(() => {
    saving--;
    edits++;
    if (saving === 0) void useCatalogue.getState().refresh();
  });
  queue = run.catch(() => undefined);
  return run;
}

/** A store by its app id, outside React (cart, notifications). */
export const findVendor = (id: string): Vendor | undefined => useCatalogue.getState().vendors.find((v) => v.id === id);

/**
 * The store the vendor dashboard runs: Iya Basira in the prototype; in live mode, the first store
 * of the account signed in to the vendor portal (null until someone is).
 */
export function businessVendorIdOf(storeDbId: string | undefined): string | null {
  if (!isLive) return BUSINESS_VENDOR_ID;
  return storeDbId ? appVendorId(storeDbId) : null;
}

export const businessVendorId = () => businessVendorIdOf(useSession.getState().accounts.vendor?.vendorIds[0]);
