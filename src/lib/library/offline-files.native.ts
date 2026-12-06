// Phones: offline copies live in the app's documents folder (kept until removed, not cleared like
// the cache), with a small JSON index beside them. Nothing here runs until live mode uses it: mock
// builds hand the offline manager no files and no index (lib/library/index.ts).
import { Directory, File, Paths } from 'expo-file-system';

import type { OfflineFiles, OfflineIndexStore } from './offline';

const INDEX_FILE = 'index-v1.json';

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
  read: () => {
    const file = new File(Paths.document, 'library', INDEX_FILE);
    return file.exists ? file.textSync() : null;
  },
  write: (value) => new File(folder(), INDEX_FILE).writeSync(value),
};

/** Opens a saved copy in the phone's own viewer (Quick Look on iPhone, an app that reads PDFs on Android). */
export async function openOfflineCopy(uri: string, title: string): Promise<boolean> {
  const file = new File(uri);
  if (!file.exists || !(await File.canPreview(file))) return false;
  await File.preview(file, { title });
  return true;
}
