/**
 * Campus Hub's library: documents, search, offline copies, reviews and AI study help.
 * Screens use this module only (never supabase-js or lib/backend/client).
 *
 *   library.search({ query, course, type })   full-text search (mock: the prototype's filter)
 *   library.doc(id) / library.shelf()          documents you may see
 *   library.study(docId, 'summary')            AI study help (mock: canned results)
 *   offline.download(doc, { dataSaver })       a copy on this phone (live, phones only)
 *
 * Mock mode serves the prototype's sample documents and keeps reading state in store/library.
 * Live mode needs the token hook lib/backend registers (`setLibraryAuth`). Database rules:
 * supabase/migrations/20261207400001_library.sql; AI: supabase/functions/study-ai.
 */
import { backend, isLive } from '@/lib/backend/config';
import { media } from '@/lib/media';
import { useSession } from '@/store/session';

import { createLibraryApi } from './api';
import { libraryToken } from './auth';
import { createMockLibrary } from './mock';
import { createOfflineManager, type OfflineFiles, type OfflineIndexStore } from './offline';
import { offlineFiles, offlineIndex } from './offline-files';
import { LibraryError, type LibraryService } from './types';

export { setLibraryAuth } from './auth';
export { coverFor, courseCode, megabytes } from './map';
export { CANNED_STUDY, searchSample } from './mock';
export { OFFLINE_LIMITS, sizeLabel, type OfflineEntry, type OfflinePlan, type OfflineResult } from './offline';
export { openOfflineCopy } from './offline-files';
export * from './types';

export const library: LibraryService = isLive
  ? createLibraryApi({ url: backend.url, anonKey: backend.anonKey, fetch: (input, init) => fetch(input, init), token: libraryToken })
  : createMockLibrary();

/** Who the shared app is signed in as (the student or staff account), for offline copies. */
function owner(): string | null {
  const s = useSession.getState();
  return s.accounts[s.as]?.userId ?? null;
}

/** Mock builds touch no files: the prototype's store keeps their downloads. */
const NO_FILES: OfflineFiles = {
  supported: false,
  save: () => Promise.reject(new LibraryError('download_failed')),
  remove: async () => {},
  exists: () => false,
  freeBytes: () => null,
};
const NO_INDEX: OfflineIndexStore = { read: () => null, write: () => {} };

/** Offline copies on phones (live mode). On the web and in mock mode `supported` is false. */
export const offline = createOfflineManager({
  files: isLive ? offlineFiles : NO_FILES,
  index: isLive ? offlineIndex : NO_INDEX,
  link: (doc) => media.link(`library/${doc.filePath}`),
  owner,
  record: (id) => library.recordDownload(id, true),
  forget: (id) => library.forgetOffline(id),
  now: () => Date.now(),
});
