import { useEffect, useState } from 'react';

import { toTrusted, useClock } from '@/lib/clock';

/**
 * Network-corrected "now" that updates every `ms` and whenever the clock re-syncs —
 * keeps "3 min ago" and open/closed labels honest even when the phone's clock is wrong.
 */
export function useNow(ms = 30_000) {
  // Subscribing re-renders on a re-sync or zone change; toTrusted() then applies the new offset.
  useClock((s) => s.offsetMs);
  useClock((s) => s.utcOffsetMin);
  const [device, setDevice] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setDevice(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return toTrusted(device);
}
