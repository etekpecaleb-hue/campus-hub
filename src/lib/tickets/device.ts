import { Platform } from 'react-native';

/**
 * Where this phone keeps passes and the door's queue so they work with no signal: the browser's
 * localStorage on the web, expo-sqlite's localStorage on phones (the same store Supabase keeps
 * sign-ins in; loaded only when asked for, so mock builds never start expo-sqlite).
 */
export async function deviceStorage(): Promise<Storage | undefined> {
  if (Platform.OS === 'web') return typeof window !== 'undefined' ? window.localStorage : undefined;
  return (await import('@/lib/backend/storage')).authStorage;
}

export async function readSaved<T>(key: string): Promise<T | null> {
  try {
    const raw = (await deviceStorage())?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function writeSaved(key: string, value: unknown) {
  try {
    (await deviceStorage())?.setItem(key, JSON.stringify(value));
  } catch {
    // Full or private storage: it lasts for this visit only.
  }
}
