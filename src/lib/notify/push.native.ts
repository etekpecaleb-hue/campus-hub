/**
 * Push notifications on iOS and Android (expo-notifications). Loaded only in live mode
 * (lib/notify/sync), so mock builds never touch the module.
 *
 * Needs a development or store build with an EAS project id (`extra.eas.projectId`, set by
 * `eas init`) and push credentials in EAS (FCM V1 for Android, an APNs key for iOS): see
 * supabase/README.md → Notifications. Expo Go on Android can't receive pushes (SDK 53+).
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';

import type { Portal } from '../backend/portals';
import { notifyApi } from './api';
import type { PushApi, PushPermission } from './push';

const projectId = (): string | undefined => Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;

const supported = !(Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) && !!projectId();

/** This phone's Expo push token, once known. */
let token: string | null = null;
let channels: Promise<unknown> | null = null;

/** Android channels the pushes name (notify-dispatch's channelId). People can tune each in Settings. */
function ensureChannels() {
  if (Platform.OS !== 'android') return Promise.resolve();
  channels ??= Promise.all([
    Notifications.setNotificationChannelAsync('orders', { name: 'Orders and deliveries', importance: AndroidImportance.HIGH }),
    Notifications.setNotificationChannelAsync('chats', { name: 'Messages', importance: AndroidImportance.HIGH }),
    Notifications.setNotificationChannelAsync('calls', { name: 'Calls', importance: AndroidImportance.MAX, vibrationPattern: [0, 600, 400, 600] }),
    Notifications.setNotificationChannelAsync('campus', { name: 'Campus news and events', importance: AndroidImportance.DEFAULT }),
    Notifications.setNotificationChannelAsync('quiet', { name: 'During quiet hours', importance: AndroidImportance.LOW, sound: null }),
  ]).catch(() => {
    channels = null;
  });
  return channels;
}

function allowed(p: Notifications.NotificationPermissionsStatus) {
  return p.granted || p.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

async function permission(): Promise<PushPermission> {
  if (!supported) return 'denied';
  try {
    const p = await Notifications.getPermissionsAsync();
    if (allowed(p)) return 'granted';
    return p.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'denied';
  }
}

async function pushToken(): Promise<string | null> {
  if (token || !supported) return token;
  try {
    await ensureChannels();
    token = (await Notifications.getExpoPushTokenAsync({ projectId: projectId() })).data;
  } catch {
    token = null; // a simulator, no network, or no Google Play services: try again next time
  }
  return token;
}

export const pushApi: PushApi = {
  supported,
  permission,

  async request() {
    if (!supported) return false;
    try {
      await ensureChannels();
      return allowed(await Notifications.requestPermissionsAsync());
    } catch {
      return false;
    }
  },

  async register(portals: Portal[]) {
    if (portals.length === 0 || (await permission()) !== 'granted') return;
    const t = await pushToken();
    if (!t) return;
    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    const version = Constants.expoConfig?.version ?? null;
    await Promise.all(portals.map((portal) => notifyApi.registerDevice(portal, platform, t, version).catch(() => undefined)));
  },

  async forget(portal: Portal) {
    const t = token ?? ((await permission()) === 'granted' ? await pushToken() : null);
    if (t) await notifyApi.forgetDevice(portal, t).catch(() => undefined);
  },

  start({ onReceive, onOpen, signedIn }) {
    if (!supported) return () => {};
    // Open app: still show the banner, so an order step isn't missed while you're in another screen.
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
    });
    void ensureChannels();
    const received = Notifications.addNotificationReceivedListener(() => onReceive());
    // A tap can arrive both as the launch response and through the listener: open it once.
    const handled = new Set<string>();
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const id = response.notification.request.identifier;
      if (handled.has(id)) return;
      handled.add(id);
      onOpen(response.notification.request.content.data ?? {});
    };
    const opened = Notifications.addNotificationResponseReceivedListener(open);
    // The tap that opened the app.
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (!response) return;
      void Notifications.clearLastNotificationResponseAsync();
      open(response);
    });
    // The phone's token changed (rare: restored backup, new install of Play services): register again.
    const tokens = Notifications.addPushTokenListener(() => {
      token = null;
      void pushApi.register(signedIn());
    });
    return () => {
      received.remove();
      opened.remove();
      tokens.remove();
    };
  },

  async setBadge(count: number) {
    if (!supported || (await permission()) !== 'granted') return;
    await Notifications.setBadgeCountAsync(Math.max(0, count)).catch(() => false);
  },
};
