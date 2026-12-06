import { useMemo } from 'react';

import type { CampusEvent } from '@/data/events';
import { useCatalogueEvents } from '@/hooks/use-catalogue';
import { useNow } from '@/hooks/use-now';
import { zonedDate } from '@/lib/clock';
import { eventTiming, type EventTiming } from '@/lib/events';

export type TimedEvent = { event: CampusEvent; timing: EventTiming };

/** Every event with its next date in network time, soonest (or happening now) first. */
export function useUpcomingEvents(): TimedEvent[] {
  const now = useNow(60_000);
  const events = useCatalogueEvents();
  return useMemo(() => {
    const z = zonedDate(now);
    return events.map((event) => ({ event, timing: eventTiming(event, z) })).sort((a, b) => a.timing.minutes - b.timing.minutes);
  }, [events, now]);
}

export function useEventTiming(event: CampusEvent | undefined) {
  const now = useNow(30_000);
  return event ? eventTiming(event, zonedDate(now)) : undefined;
}
