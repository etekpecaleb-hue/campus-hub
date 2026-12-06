// Phones: offline copies live in the app's documents folder (kept until removed, not cleared like
// the cache), and the index in expo-sqlite's localStorage. Only loaded in live mode.
import 'expo-sqlite/localStorage/install';

import { Directory, File, Paths } from 'expo-file-system';

import type { OfflineFiles, OfflineIndexStore } from './offline';

const INDEX_KEY = 'campus-hub-library-offline-v1';

function folder() {
  const dir = new Directory(Paths.document, 'library');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export const offlineFiles: OfflineFiles = {
  supported: true,
  async save(name, url) {
    const file = await File.downloadFileAsync(url, new File(folder(), name), { idempotent: true });
    return { uri: file.uri, bytes: file.size ?? 0 };
  },
  async remove(uri) {
    const file = new File(uri);
    if (file.exists) file.delete();
  },
  exists: (uri) => new File(uri).exists,
  freeBytes: () => {
    try {
      return Paths.availableDiskSpace;
    } catch {
      return null;
    }
  },
};

export const offlineIndex: OfflineIndexStore = {
  read: () => globalThis.localStorage?.getItem(INDEX_KEY) ?? null,
  write: (value) => globalThis.localStorage?.setItem(INDEX_KEY, value),
};

/** Opens a saved copy in the phone's own viewer (Quick Look on iPhone, an app that reads PDFs on Android). */
export async function openOfflineCopy(uri: string, title: string): Promise<boolean> {
  const file = new File(uri);
  if (!file.exists || !(await File.canPreview(file))) return false;
  await File.preview(file, { title });
  return true;
}
