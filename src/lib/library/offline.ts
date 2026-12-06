/**
 * Offline copies of library documents on phones (live mode). Decides whether a download may go
 * ahead — a cap on what the library keeps on the phone, room left on the phone, and Data Saver —
 * then saves the file, remembers it in a small index, and tells the server (download count and
 * "on this phone" flag). Mock mode keeps the prototype's store instead.
 *
 * Platform pieces are passed in (files, index storage, signed links), so this file has no React
 * Native imports and the unit tests run it in plain Node.
 */
import { LibraryError } from './types';

const MB = 1_048_576;

export type OfflineLimits = {
  /** Most the library keeps on one phone. */
  capBytes: number;
  /** Space always left free on the phone. */
  keepFreeBytes: number;
  /** In Data Saver mode, files this big (or of unknown size) ask first. */
  dataSaverAskBytes: number;
  /** Assumed size when the database doesn't know it: the library bucket's own limit. */
  unknownSizeBytes: number;
};

export const OFFLINE_LIMITS: OfflineLimits = { capBytes: 500 * MB, keepFreeBytes: 200 * MB, dataSaverAskBytes: 5 * MB, unknownSizeBytes: 25 * MB };

/** What the manager needs to know about a document. */
export type OfflineDoc = { id: string; title: string; course: string; filePath: string; sizeBytes: number | null };

export type OfflineEntry = {
  id: string;
  /** The account that downloaded it: another account on the same phone doesn't see it. */
  owner: string;
  title: string;
  course: string;
  bytes: number;
  uri: string;
  /** Device time (ms). */
  savedAt: number;
};

/** The phone's files (expo-file-system), or nothing on the web. */
export type OfflineFiles = {
  supported: boolean;
  save(name: string, url: string): Promise<{ uri: string; bytes: number }>;
  remove(uri: string): Promise<void>;
  exists(uri: string): boolean;
  /** Free space on the phone in bytes, or null if unknown. */
  freeBytes(): number | null;
};

/** Where the index of saved files is kept (a key-value store). */
export type OfflineIndexStore = { read(): string | null; write(value: string): void };

export type OfflinePlan =
  | { kind: 'saved' }
  | { kind: 'unsupported' }
  | { kind: 'signed_out' }
  | { kind: 'over_cap'; needBytes: number; usedBytes: number; capBytes: number }
  | { kind: 'low_space'; freeBytes: number }
  | { kind: 'confirm'; bytes: number | null }
  | { kind: 'go'; bytes: number };

export type OfflineResult = OfflinePlan | { kind: 'done'; entry: OfflineEntry };

type Deps = {
  files: OfflineFiles;
  index: OfflineIndexStore;
  /** A short-lived link to the document's file. */
  link: (doc: OfflineDoc) => Promise<string>;
  /** Who is signed in (user id), or null. */
  owner: () => string | null;
  /** Server: count the download and mark it "on this phone". Failures are ignored: the file is saved. */
  record?: (docId: string) => Promise<unknown>;
  /** Server: no longer on this phone. */
  forget?: (docId: string) => Promise<unknown>;
  now: () => number;
  limits?: Partial<OfflineLimits>;
};

function parse(raw: string | null): OfflineEntry[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (e): e is OfflineEntry =>
        !!e && typeof e === 'object' && typeof e.id === 'string' && typeof e.owner === 'string' && typeof e.uri === 'string' && typeof e.bytes === 'number',
    );
  } catch {
    return [];
  }
}

const extensionOf = (path: string) => {
  const m = path.match(/\.([A-Za-z0-9]{1,5})$/);
  return m ? m[1].toLowerCase() : 'pdf';
};

export function createOfflineManager(deps: Deps) {
  const limits: OfflineLimits = { ...OFFLINE_LIMITS, ...deps.limits };
  let all: OfflineEntry[] = parse(deps.index.read());
  let version = 0;
  let cache: { version: number; owner: string | null; list: OfflineEntry[] } | null = null;
  const listeners = new Set<() => void>();
  const running = new Map<string, Promise<OfflineResult>>();

  function commit(next: OfflineEntry[]) {
    all = next;
    version++;
    try {
      deps.index.write(JSON.stringify(all));
    } catch {
      // A full key-value store only loses the index; the files themselves are fine.
    }
    listeners.forEach((l) => l());
  }

  /** The signed-in account's offline copies, newest first. Same array until something changes. */
  function list(): OfflineEntry[] {
    const owner = deps.owner();
    if (!cache || cache.version !== version || cache.owner !== owner) {
      cache = { version, owner, list: owner ? all.filter((e) => e.owner === owner).sort((a, b) => b.savedAt - a.savedAt) : [] };
    }
    return cache.list;
  }

  const usedBytes = () => all.reduce((n, e) => n + e.bytes, 0);

  function has(id: string) {
    return list().some((e) => e.id === id);
  }

  function plan(doc: OfflineDoc, opts: { dataSaver: boolean; confirmed?: boolean }): OfflinePlan {
    if (!deps.files.supported) return { kind: 'unsupported' };
    if (!deps.owner()) return { kind: 'signed_out' };
    if (has(doc.id)) return { kind: 'saved' };
    const known = doc.sizeBytes && doc.sizeBytes > 0 ? doc.sizeBytes : null;
    const bytes = known ?? limits.unknownSizeBytes;
    const used = usedBytes();
    if (used + bytes > limits.capBytes) return { kind: 'over_cap', needBytes: used + bytes - limits.capBytes, usedBytes: used, capBytes: limits.capBytes };
    const free = deps.files.freeBytes();
    if (free !== null && free - bytes < limits.keepFreeBytes) return { kind: 'low_space', freeBytes: free };
    if (opts.dataSaver && !opts.confirmed && (known === null || known >= limits.dataSaverAskBytes)) return { kind: 'confirm', bytes: known };
    return { kind: 'go', bytes };
  }

  async function run(doc: OfflineDoc, opts: { dataSaver: boolean; confirmed?: boolean }): Promise<OfflineResult> {
    const p = plan(doc, opts);
    if (p.kind !== 'go') return p;
    const owner = deps.owner()!;
    let saved: { uri: string; bytes: number };
    try {
      const url = await deps.link(doc);
      // Each account keeps its own copy, so removing one never deletes another's.
      saved = await deps.files.save(`${owner}-${doc.id}.${extensionOf(doc.filePath)}`, url);
    } catch (e) {
      if (e instanceof LibraryError) throw e;
      throw new LibraryError('download_failed');
    }
    const entry: OfflineEntry = { id: doc.id, owner, title: doc.title, course: doc.course, bytes: saved.bytes || p.bytes, uri: saved.uri, savedAt: deps.now() };
    commit([...all.filter((e) => !(e.id === doc.id && e.owner === owner)), entry]);
    await deps.record?.(doc.id).catch(() => {});
    return { kind: 'done', entry };
  }

  return {
    limits,
    list,
    has,
    plan,

    /** Saves a document for reading without data. Asking twice while it runs returns the same download. */
    download(doc: OfflineDoc, opts: { dataSaver: boolean; confirmed?: boolean }): Promise<OfflineResult> {
      const key = `${deps.owner() ?? ''}:${doc.id}`;
      const busy = running.get(key);
      if (busy) return busy;
      const job = run(doc, opts).finally(() => running.delete(key));
      running.set(key, job);
      return job;
    },

    /** Removes the signed-in account's copy from this phone. */
    async remove(id: string): Promise<void> {
      const owner = deps.owner();
      const entry = all.find((e) => e.id === id && e.owner === owner);
      if (!entry) return;
      await deps.files.remove(entry.uri).catch(() => {});
      commit(all.filter((e) => e !== entry));
      await deps.forget?.(id).catch(() => {});
    },

    /** The file on this phone for a document, if it's still there. */
    fileFor(id: string): string | null {
      const entry = list().find((e) => e.id === id);
      return entry && deps.files.exists(entry.uri) ? entry.uri : null;
    },

    /** Space used by the signed-in account's copies, and by the library on this phone overall. */
    usage() {
      const mine = list();
      return { count: mine.length, bytes: mine.reduce((n, e) => n + e.bytes, 0), deviceBytes: usedBytes(), capBytes: limits.capBytes };
    },

    /** Forgets copies whose files are gone (storage cleared by the phone or the person). */
    verify() {
      const keep = all.filter((e) => deps.files.exists(e.uri));
      if (keep.length !== all.length) commit(keep);
    },

    /**
     * Deletes the signed-in account's copies of documents that are no longer available (taken
     * down, or no longer on the campus). `available` is every id the account may still read.
     */
    async prune(available: ReadonlySet<string>) {
      const owner = deps.owner();
      const gone = all.filter((e) => e.owner === owner && !available.has(e.id));
      if (!gone.length) return 0;
      await Promise.all(gone.map((e) => deps.files.remove(e.uri).catch(() => {})));
      commit(all.filter((e) => !gone.includes(e)));
      return gone.length;
    },

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type OfflineManager = ReturnType<typeof createOfflineManager>;

/** "12.4 MB" */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * MB) return `${(bytes / (1024 * MB)).toFixed(1)} GB`;
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
