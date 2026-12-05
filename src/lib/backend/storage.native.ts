// On phones Supabase keeps each portal's sign-in in expo-sqlite's localStorage (as Expo's Supabase
// guide recommends). Only loaded in live mode: client.ts is imported lazily.
import 'expo-sqlite/localStorage/install';

export const authStorage: Storage | undefined = globalThis.localStorage;
