import { useCallback } from 'react';

import type { Vendor } from '@/data/vendors';
import { useBusinessVendor, useBusinessVendorId } from '@/hooks/use-catalogue';
import { useNow } from '@/hooks/use-now';
import { isLive } from '@/lib/backend';
import { zonedDate } from '@/lib/clock';
import { DEFAULT_HOURS, FALLBACK_HOURS, openStatus, type OpenStatus, type WeeklyHours } from '@/lib/hours';
import { useBusiness } from '@/store/business';
import { useCatalogue } from '@/store/catalogue';

/**
 * A vendor's weekly hours. Mock: Iya Basira's come live from the vendor dashboard, the others from
 * the sample schedules. Live: every store's from the database (the dashboard patches its own).
 */
export function useVendorHours(vendorId: string): WeeklyHours {
  const bizHours = useBusiness((s) => s.hours);
  const bizId = useBusinessVendorId();
  const liveHours = useCatalogue((s) => s.hours[vendorId]);
  if (isLive) return liveHours ?? FALLBACK_HOURS;
  return vendorId === bizId ? bizHours : (DEFAULT_HOURS[vendorId] ?? FALLBACK_HOURS);
}

/** The vendor dashboard's own weekly hours (mock: store/business; live: its store in the catalogue). */
export const useMyStoreHours = (): WeeklyHours => useVendorHours(useBusinessVendorId() ?? '');

/** The vendor dashboard's "taking orders" switch and busy mode (mock: store/business; live: its store's row). */
export function useMyStoreSwitches(): { open: boolean; busy: boolean } {
  const vendor = useBusinessVendor();
  const mockOpen = useBusiness((s) => s.storeOpen);
  const mockBusy = useBusiness((s) => s.busy);
  return isLive ? { open: !!vendor?.isOpen, busy: !!vendor?.busy } : { open: mockOpen, busy: mockBusy };
}

/**
 * Open/closed right now for any vendor, as a function — for lists, sorting and filters.
 * Combines the weekly schedule with the vendor's own "pause orders" switch (live: every store's
 * `is_open`; mock: the dashboard's own store).
 */
export function useOpenNow() {
  const bizHours = useBusiness((s) => s.hours);
  const accepting = useBusiness((s) => s.storeOpen);
  const bizId = useBusinessVendorId();
  const liveHours = useCatalogue((s) => s.hours);
  const now = useNow(60_000);
  return useCallback(
    (vendor: Vendor): OpenStatus => {
      const isBiz = vendor.id === bizId;
      const hours = isLive ? (liveHours[vendor.id] ?? FALLBACK_HOURS) : isBiz ? bizHours : (DEFAULT_HOURS[vendor.id] ?? FALLBACK_HOURS);
      const status = openStatus(hours, zonedDate(now));
      const paused = isLive ? !vendor.isOpen : isBiz && !accepting;
      if (status.open && paused) return { open: false, text: 'Paused · back soon', opensAt: 'soon' };
      return status;
    },
    [bizHours, accepting, bizId, liveHours, now],
  );
}

/** The vendor with `isOpen` / `opensAt` worked out from its real schedule. */
export function useLiveVendor(vendor: Vendor) {
  const statusOf = useOpenNow();
  const status = statusOf(vendor);
  return { vendor: { ...vendor, isOpen: status.open, opensAt: status.opensAt }, status };
}
