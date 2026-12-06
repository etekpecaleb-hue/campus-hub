// The web keeps no offline library: a download there saves a copy through the browser instead
// (useDownload in hooks/use-library). Phones use offline-files.native.ts.
import type { OfflineFiles, OfflineIndexStore } from './offline';
import { LibraryError } from './types';

export const offlineFiles: OfflineFiles = {
  supported: false,
  save: async () => {
    throw new LibraryError('unsupported');
  },
  remove: async () => {},
  exists: () => false,
  freeBytes: () => null,
};

export const offlineIndex: OfflineIndexStore = { read: () => null, write: () => {} };

export async function openOfflineCopy(_uri: string, _title: string): Promise<boolean> {
  return false;
}
