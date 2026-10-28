import { useEffect, useState } from 'react';

import { trustedNow, useClock } from '@/lib/clock';

/**
 * Network-corrected "now" that updates every `ms` and whenever the clock re-syncs —
 * keeps "3 min ago" and open/closed labels honest even when the phone's clock is wrong.
 */
export function useNow(ms = 30_000) {
  const offset = useClock((s) => s.offsetMs);
  const zone = useClock((s) => s.utcOffsetMin);
  const [now, setNow] = useState(trustedNow);
  useEffect(() => {
    setNow(trustedNow());
    const timer = setInterval(() => setNow(trustedNow()), ms);
    return () => clearInterval(timer);
  }, [ms, offset, zone]);
  return now;
}
