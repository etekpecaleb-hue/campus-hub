import { useCallback } from 'react';

import { BUSINESS_VENDOR_ID } from '@/data/business';
import type { Vendor } from '@/data/vendors';
import { useNow } from '@/hooks/use-now';
import { zonedDate } from '@/lib/clock';
import { DEFAULT_HOURS, FALLBACK_HOURS, openStatus, type OpenStatus, type WeeklyHours } from '@/lib/hours';
import { useBusiness } from '@/store/business';

/** A vendor's weekly hours — Iya Basira's come live from the vendor dashboard. */
export function useVendorHours(vendorId: string): WeeklyHours {
  const bizHours = useBusiness((s) => s.hours);
  return vendorId === BUSINESS_VENDOR_ID ? bizHours : (DEFAULT_HOURS[vendorId] ?? FALLBACK_HOURS);
}

/**
 * Open/closed right now for any vendor, as a function — for lists, sorting and filters.
 * Combines the weekly schedule with the vendor's own "pause orders" switch.
 */
export function useOpenNow() {
  const bizHours = useBusiness((s) => s.hours);
  const accepting = useBusiness((s) => s.storeOpen);
  const now = useNow(60_000);
  return useCallback(
    (vendor: Vendor): OpenStatus => {
      const isBiz = vendor.id === BUSINESS_VENDOR_ID;
      const status = openStatus(isBiz ? bizHours : (DEFAULT_HOURS[vendor.id] ?? FALLBACK_HOURS), zonedDate(now));
      if (isBiz && status.open && !accepting) return { open: false, text: 'Paused · back soon', opensAt: 'soon' };
      return status;
    },
    [bizHours, accepting, now],
  );
}

/** The vendor with `isOpen` / `opensAt` worked out from its real schedule. */
export function useLiveVendor(vendor: Vendor) {
  const statusOf = useOpenNow();
  const status = statusOf(vendor);
  return { vendor: { ...vendor, isOpen: status.open, opensAt: status.opensAt }, status };
}
