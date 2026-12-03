import { create } from 'zustand';

import { seedAnnouncements, type Announcement } from '@/data/announcements';
import { me } from '@/data/user';
import { isForStudent } from '@/lib/announcements';
import { useNotifications } from '@/store/notifications';

type AnnouncementsState = {
  items: Announcement[];
  /** Ids this student has opened. */
  read: Record<string, boolean>;
  /** Sent from the ICTC or SUG portal. Ones meant for the signed-in student also land in their notifications. */
  send: (a: Omit<Announcement, 'id' | 'at'>) => void;
  markRead: (id: string) => void;
};

let seq = 0;

export const useAnnouncements = create<AnnouncementsState>((set) => ({
  items: seedAnnouncements,
  read: { 'a-pg': true, 'a-wifi': true },
  send: (a) => {
    const item: Announcement = { ...a, id: `a-${Date.now().toString(36)}${(seq++).toString(36)}`, at: Date.now() };
    set((s) => ({ items: [item, ...s.items] }));
    if (isForStudent(item, myProfile)) {
      useNotifications.getState().push({ kind: 'campus', icon: 'megaphone', title: item.title, body: item.body, href: '/announcements' });
    }
  },
  markRead: (id) => set((s) => ({ read: { ...s.read, [id]: true } })),
}));

/** The signed-in student's details used for audience matching. */
export const myProfile = { level: me.level, faculty: me.faculty, department: me.department, programme: 'undergraduate' as const };
