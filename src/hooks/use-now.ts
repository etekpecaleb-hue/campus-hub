import { useEffect, useState } from 'react';

/** Current time that re-renders every `ms` — keeps "3 min ago" and open/closed labels honest. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}
