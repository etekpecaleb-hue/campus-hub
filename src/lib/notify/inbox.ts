/**
 * Turns inbox rows from the database into the notifications the screens already show. Pure (no
 * React Native), so the unit tests run it in plain Node: relative imports only.
 */
import type { Href } from 'expo-router';

import { ICONS, type IconName } from '../../components/ui/icons.generated';
import type { Notif, NotifKind } from '../../store/notifications';
import type { InboxRow } from './api';

const KINDS: readonly NotifKind[] = ['orders', 'social', 'campus', 'account'];

/** The icon a row falls back to when the database names one this build doesn't ship. */
const KIND_ICON: Record<NotifKind, IconName> = {
  orders: 'bag-handle-outline',
  social: 'heart-outline',
  campus: 'school-outline',
  account: 'shield-checkmark-outline',
};

const isIcon = (name: string | null): name is IconName => !!name && Object.hasOwn(ICONS, name);

/** A link inside the app ("/order/…"), never another site. */
export function internalHref(href: string | null): Href | undefined {
  if (!href || href.length > 300 || !href.startsWith('/') || href.startsWith('//') || /[\s\\]/.test(href)) return undefined;
  return href as Href;
}

/**
 * One database row as a notification. `toDeviceMs` turns the server's timestamp into the device
 * time every stored time uses (lib/clock `fromServer`), so `timeAgo()` shows it in network time.
 */
export function toNotif(row: InboxRow, toDeviceMs: (serverMs: number) => number): Notif {
  const kind: NotifKind = (KINDS as readonly string[]).includes(row.kind) ? (row.kind as NotifKind) : 'campus';
  const created = Date.parse(row.created_at);
  return {
    id: row.id,
    kind,
    icon: isIcon(row.icon) ? row.icon : KIND_ICON[kind],
    ...(row.photo_url && /^https:\/\//.test(row.photo_url) ? { photo: row.photo_url } : {}),
    title: row.title,
    ...(row.body ? { body: row.body } : {}),
    at: toDeviceMs(Number.isFinite(created) ? created : 0),
    ...(internalHref(row.href) ? { href: internalHref(row.href) } : {}),
    read: row.read_at != null,
  };
}
