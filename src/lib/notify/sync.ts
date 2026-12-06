/**
 * Live mode: keeps the in-app inbox in step with the database, and this phone registered for each
 * signed-in portal's pushes. Started by the root layout (useNotifySync); does nothing in mock mode.
 *
 *  · The inbox is the shared app's account (`session.as`: student or staff). It refreshes when the
 *    app comes to the front, every minute while it's open, when a push arrives, and when the
 *    Notifications screen opens.
 *  · Pushes: a phone registers for every portal signed in, once the person has allowed
 *    notifications (PushPrompt asks students at a sensible moment; a deliberate sign-in to the
 *    store or runner app asks right away). Signing out of a portal forgets the phone for it.
 *  · Tapping a push opens its screen in the right account and marks it read.
 */
import { router } from 'expo-router';
import { AppState } from 'react-native';

import { isLive } from '@/lib/backend/config';
import { isPortal, PORTALS, type Portal } from '@/lib/backend/portals';
import { fromServer } from '@/lib/clock';
import { connectInbox, useNotifications } from '@/store/notifications';
import { useSession } from '@/store/session';

import { notifyApi } from './api';
import { internalHref, toNotif } from './inbox';
import type { PushApi, PushData } from './push';

const POLL_MS = 60_000;

type Session = ReturnType<typeof useSession.getState>;

/** The account whose inbox the shared app shows, if it's signed in. */
function inboxPortal(s: Session = useSession.getState()): Portal | null {
  return s[s.as] ? s.as : null;
}

const signedIn = () => PORTALS.filter((p) => useSession.getState()[p]);

let pushModule: Promise<PushApi> | null = null;
/** expo-notifications loads only in live mode, and only when first needed. */
export const loadPush = () => (pushModule ??= import('./push').then((m) => m.pushApi));

let running: Promise<void> | null = null;
let again = false;

/** Reads the inbox from the database (a no-op in mock mode). Calls during a refresh run once more after it. */
export function refreshInbox(): Promise<void> {
  if (!isLive) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      const portal = inboxPortal();
      if (!portal) {
        useNotifications.getState().setRemote([]);
        continue;
      }
      try {
        const rows = await notifyApi.inbox(portal);
        if (inboxPortal() !== portal) {
          again = true; // switched account meanwhile: read the new one
          continue;
        }
        const items = rows.map((row) => toNotif(row, fromServer));
        useNotifications.getState().setRemote(items);
        void loadPush().then((push) => push.setBadge(items.filter((n) => !n.read).length));
      } catch {
        // Offline or signed out mid-way: keep what's on screen; the next refresh catches up.
      }
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

function onSessionChange(s: Session, prev: Session) {
  if (inboxPortal(s) !== inboxPortal(prev)) {
    useNotifications.getState().setRemote([]);
    void refreshInbox();
  }
  const added = PORTALS.filter((p) => s[p] && !prev[p]);
  const removed = PORTALS.filter((p) => !s[p] && prev[p]);
  if (added.length === 0 && removed.length === 0) return;
  void loadPush().then(async (push) => {
    if (!push.supported) return;
    for (const portal of removed) await push.forget(portal);
    if (added.length === 0) return;
    // Stores and runners live on their alerts: a deliberate sign-in asks at once. Never the
    // sign-ins restored at launch (prev.ready is false then), so a first launch never prompts.
    if (prev.ready && added.some((p) => p === 'vendor' || p === 'runner') && (await push.permission()) === 'undetermined') await push.request();
    await push.register(added);
  });
}

/** A tapped push: open its screen in the account it's for, and mark it read. */
function openFromPush(data: PushData) {
  const portal = typeof data.portal === 'string' && isPortal(data.portal) ? data.portal : null;
  const id = typeof data.notificationId === 'string' ? data.notificationId : null;
  const href = typeof data.href === 'string' ? internalHref(data.href) : undefined;
  const session = useSession.getState();
  if (!portal || !session[portal]) return; // signed out of that portal since: don't open its screens
  if ((portal === 'student' || portal === 'staff') && session.as !== portal) session.shopAs(portal);
  if (id) {
    if (portal === inboxPortal()) useNotifications.getState().markRead(id);
    void notifyApi.markRead(portal, [id]).catch(() => undefined);
  }
  if (href) router.push(href);
  void refreshInbox();
}

/** Starts the live sync. Returns the function that stops it. */
export function startNotifySync(): () => void {
  if (!isLive) return () => {};
  let stopped = false;
  let stopPush = () => {};

  connectInbox({
    markRead: (ids) => {
      const portal = inboxPortal();
      if (portal) void notifyApi.markRead(portal, ids).then(() => refreshInbox(), () => undefined);
    },
  });
  void refreshInbox();

  const stopSession = useSession.subscribe(onSessionChange);
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') void refreshInbox();
  });
  const timer = setInterval(() => {
    if (AppState.currentState === 'active') void refreshInbox();
  }, POLL_MS);

  void loadPush().then((push) => {
    if (stopped || !push.supported) return;
    stopPush = push.start({ onReceive: () => void refreshInbox(), onOpen: openFromPush, signedIn });
    // Every launch: keeps this phone's registration fresh for the portals signed in.
    void push.register(signedIn());
  });

  return () => {
    stopped = true;
    stopSession();
    appState.remove();
    clearInterval(timer);
    stopPush();
    connectInbox(null);
  };
}
