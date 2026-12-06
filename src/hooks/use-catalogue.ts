import { useEffect } from 'react';
import { AppState } from 'react-native';

import type { CampusEvent } from '@/data/events';
import type { Vendor } from '@/data/vendors';
import { isLive } from '@/lib/backend';
import { appEventId, appVendorId } from '@/lib/catalogue/ids';
import { businessVendorIdOf, useCatalogue } from '@/store/catalogue';
import { useSession } from '@/store/session';

/**
 * The catalogue for screens. Mock mode: the sample data, as before. Live mode: what Supabase
 * returned (empty until the first load: check `useCatalogueReady()` before saying "not found").
 */
export const useVendors = (): Vendor[] => useCatalogue((s) => s.vendors);
/** A store or an event by its app id, or by its database id (links in notifications carry that). */
export const useVendor = (id: string | undefined): Vendor | undefined => useCatalogue((s) => (id ? s.vendors.find((v) => v.id === appVendorId(id)) : undefined));
export const useCatalogueEvents = (): CampusEvent[] => useCatalogue((s) => s.events);
export const useCatalogueEvent = (id: string | undefined): CampusEvent | undefined => useCatalogue((s) => (id ? s.events.find((e) => e.id === appEventId(id)) : undefined));
/** How many products the catalogue's stores list (a number, so the selector stays stable). */
export const useProductCount = (): number => useCatalogue((s) => s.vendors.reduce((n, v) => n + v.menu.reduce((m, sec) => m + sec.items.length, 0), 0));
/** False only in live mode until the first load has finished (or failed). */
export const useCatalogueReady = () => useCatalogue((s) => s.status === 'ready' || s.status === 'error');

/** The store the vendor dashboard runs (Iya Basira in the prototype; the signed-in store live). */
export function useBusinessVendorId(): string | null {
  const storeDbId = useSession((s) => s.accounts.vendor?.vendorIds[0]);
  return businessVendorIdOf(storeDbId);
}

export function useBusinessVendor(): Vendor | undefined {
  return useVendor(useBusinessVendorId() ?? undefined);
}

const REFRESH_MS = 60_000;

/**
 * Live mode: loads the catalogue at launch and keeps it fresh (every minute while the app is in
 * front, and when it comes back). Mounted once, in the root layout. Does nothing in mock mode.
 */
export function useCatalogueSync() {
  useEffect(() => {
    if (!isLive) return;
    const refresh = () => void useCatalogue.getState().refresh();
    refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refresh();
    }, REFRESH_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
}
