import { useMemo } from 'react';

import { isForStudent } from '@/lib/announcements';
import { myProfile, useAnnouncements } from '@/store/announcements';

/** The announcements meant for the signed-in student: urgent first, then newest. */
export function useMyAnnouncements() {
  const items = useAnnouncements((s) => s.items);
  return useMemo(
    () => items.filter((a) => isForStudent(a, myProfile)).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || b.at - a.at),
    [items],
  );
}

/** How many announcements meant for the student they haven't opened yet. */
export function useUnreadAnnouncements() {
  const mine = useMyAnnouncements();
  const read = useAnnouncements((s) => s.read);
  return mine.filter((a) => !read[a.id]).length;
}
