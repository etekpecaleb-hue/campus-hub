import type { Href } from 'expo-router';
import { create } from 'zustand';

import type { IconName } from '@/components/ui/icon';
import { photos } from '@/data/photos';
import { isLive } from '@/lib/backend/config';

export type NotifKind = 'orders' | 'social' | 'campus' | 'account';

export type Notif = {
  id: string;
  kind: NotifKind;
  icon: IconName;
  /** Person id from `people` — shows their avatar instead of the icon. */
  actor?: string;
  /** Small photo on the right (post, event, vendor). */
  photo?: string;
  title: string;
  body?: string;
  /** Device timestamp, displayed in network time like every other stored time. */
  at: number;
  href?: Href;
  read?: boolean;
};

export type NotifPrefs = Record<NotifKind, boolean> & {
  /** No sounds or banners 11 PM – 6 AM; everything still lands in the inbox. */
  quietHours: boolean;
};

type NotificationsState = {
  items: Notif[];
  prefs: NotifPrefs;
  push: (n: Omit<Notif, 'id' | 'at' | 'read'>) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  setPref: (key: keyof NotifPrefs, value: boolean) => void;
  /** Live mode: the inbox as the database has it (lib/notify/sync). */
  setRemote: (items: Notif[]) => void;
};

/** Live mode: where marking read goes (the database), connected by lib/notify/sync. */
type InboxServer = { markRead: (ids: string[] | null) => void };
let server: InboxServer | null = null;

export function connectInbox(next: InboxServer | null) {
  server = next;
}

const min = 60_000;
const hr = 60 * min;
const now = Date.now();

const seed: Notif[] = [
  {
    id: 'n-femi',
    kind: 'campus',
    icon: 'megaphone',
    actor: 'femi',
    title: 'Femi Adebayo posted in CSC 300L Class',
    body: 'CSC 305 test moved to Friday 10am — same venue, the lecture theatre.',
    at: now - 12 * min,
    href: '/chat/grp-csc300l',
  },
  {
    id: 'n-amaka',
    kind: 'social',
    icon: 'at',
    actor: 'amaka',
    photo: photos.sunset,
    title: 'Amaka Obi mentioned you',
    body: '“@tobi.dev you need to see this sunset 🌅 photo walk on Sunday?”',
    at: now - 26 * min,
    href: '/feed',
  },
  {
    id: 'n-games',
    kind: 'campus',
    icon: 'calendar',
    photo: photos.crowd,
    title: 'Games Night is tonight at 8 PM',
    body: 'Hostel A Common Room · Dayo and Seyi are going',
    at: now - 55 * min,
    href: '/event/games-night',
  },
  {
    id: 'n-pq',
    kind: 'campus',
    icon: 'library',
    title: 'New past questions for CSC 305',
    body: '2023/24 first-semester paper added — your test is on Friday.',
    at: now - 2 * hr,
    href: '/library/csc305-pq',
  },
  {
    id: 'n-dues',
    kind: 'campus',
    icon: 'wallet',
    title: 'NACOSS dues are open',
    body: '₦3,500 for 2026/2027 · pay in-app and get an instant receipt',
    at: now - 3 * hr,
    href: '/dues/nacoss-2026',
  },
  {
    id: 'n-chidi',
    kind: 'social',
    icon: 'person-add',
    actor: 'chidi',
    title: 'Chidi Okafor started following you',
    body: 'Computer Science · 400L · 3 mutual friends',
    at: now - 5 * hr,
    href: '/chat-info/dm-chidi',
  },
  {
    id: 'n-grill',
    kind: 'orders',
    icon: 'bag-check',
    photo: photos.suya,
    title: 'Grill Masters Suya delivered your order',
    body: 'CH-2291 · rated 5★ — thanks for the love!',
    at: now - 25 * hr,
    href: '/order/CH-2291',
    read: true,
  },
  {
    id: 'n-signin',
    kind: 'account',
    icon: 'shield-checkmark',
    title: 'New sign-in on Chrome · Windows',
    body: 'Near Rivers State University. Not you? Sign out of all devices from Profile.',
    at: now - 2 * 24 * hr,
    href: '/me',
    read: true,
  },
];

let counter = 0;

/**
 * Mock mode: the prototype's sample inbox, filled by the stores' `push` calls.
 * Live mode: the inbox is the database (its triggers make every notification and queue the push),
 * so it starts empty, `push` adds nothing, and marking read is saved on the server.
 */
export const useNotifications = create<NotificationsState>((set, get) => ({
  items: isLive ? [] : seed,
  prefs: { orders: true, social: true, campus: true, account: true, quietHours: true },
  push: (n) => {
    if (isLive) return;
    set((s) => ({ items: [{ ...n, id: `n-${Date.now()}-${counter++}`, at: Date.now() }, ...s.items] }));
  },
  markRead: (id) => {
    const unread = get().items.some((n) => n.id === id && !n.read);
    set((s) => ({ items: s.items.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
    if (unread) server?.markRead([id]);
  },
  markAllRead: () => {
    set((s) => ({ items: s.items.map((n) => (n.read ? n : { ...n, read: true })) }));
    server?.markRead(null);
  },
  setPref: (key, value) => set((s) => ({ prefs: { ...s.prefs, [key]: value } })),
  setRemote: (items) => set({ items }),
}));

/** Unread count for the bell badges (a number, so the selector stays stable). Prefs only silence alerts, never the inbox. */
export const useUnreadNotifications = () => useNotifications((s) => s.items.filter((n) => !n.read).length);
