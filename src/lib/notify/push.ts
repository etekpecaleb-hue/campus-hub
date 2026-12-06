/**
 * Push notifications on this device. The web gets none (inbox only), so this is the web's file:
 * every call is a no-op. iOS and Android use push.native.ts, which must export the same `pushApi`.
 */
import type { Portal } from '../backend/portals';

export type PushPermission = 'granted' | 'undetermined' | 'denied';
export type PushData = Record<string, unknown>;

export type PushHandlers = {
  /** A push arrived while the app was open. */
  onReceive: () => void;
  /** The person tapped a push (now, or the one that opened the app). */
  onOpen: (data: PushData) => void;
  /** The portals signed in right now. */
  signedIn: () => Portal[];
};

export type PushApi = {
  /** False on the web, in Expo Go on Android, and in builds without an EAS project id. */
  supported: boolean;
  permission(): Promise<PushPermission>;
  /** Shows the system prompt. True when the person allowed notifications. */
  request(): Promise<boolean>;
  /** This phone gets these portals' pushes (only once notifications are allowed). */
  register(portals: Portal[]): Promise<void>;
  /** This phone stops getting a portal's pushes (signing out). */
  forget(portal: Portal): Promise<void>;
  /** Listens for pushes and taps. Returns the function that stops listening. */
  start(handlers: PushHandlers): () => void;
  /** The app icon's badge. */
  setBadge(count: number): Promise<void>;
};

export const pushApi: PushApi = {
  supported: false,
  permission: async () => 'denied',
  request: async () => false,
  register: async () => {},
  forget: async () => {},
  start: () => () => {},
  setBadge: async () => {},
};
