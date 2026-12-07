import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import { toast } from '@/components/ui/toast';
import type { DocType, LibraryDoc } from '@/data/library';
import { isLive } from '@/lib/backend/config';
import {
  isLiveDoc,
  library,
  LibraryError,
  libraryMessage,
  offline,
  openOfflineCopy,
  searchSample,
  sizeLabel,
  type LiveDoc,
  type ReviewItem,
  type StudyAnswer,
  type StudyKind,
} from '@/lib/library';
import { media, MediaError } from '@/lib/media';
import { useLibrary, type Upload } from '@/store/library';
import { useSettings } from '@/store/settings';

/**
 * The library for screens. Mock mode: the prototype's samples and store, exactly as before. Live
 * mode: the campus shelf, your reading state, saves and uploads from Supabase (lib/library),
 * mirrored into store/library so screens read one place either way.
 */

const EMPTY: LibraryDoc[] = [];
const FRESH_MS = 60_000;
let lastLoad = 0;
let loading: Promise<void> | null = null;

const toUpload = (d: LiveDoc): Upload => ({
  id: d.id,
  title: d.title,
  course: d.course,
  type: d.type,
  at: Date.parse(d.createdAt) || 0,
  source: 'file',
  pages: d.pages || undefined,
  sizeMB: d.sizeMB || undefined,
  status: d.status,
  note: d.reviewNote,
});

/** Adds documents to the store (search results, links), keeping the ones already there. */
function remember(found: LibraryDoc[]) {
  if (!found.length) return;
  useLibrary.setState((s) => {
    const known = new Set(s.docs.map((d) => d.id));
    const added = found.filter((d) => !known.has(d.id));
    return added.length ? { docs: [...s.docs, ...added] } : {};
  });
}

/** This phone's offline copies, as the prototype's `downloaded` map. */
function mirrorOffline() {
  useLibrary.setState({ downloaded: Object.fromEntries(offline.list().map((e) => [e.id, true])) });
}

if (isLive) offline.subscribe(mirrorOffline);

/** Live: the shelf, courses, your reading state, saves and uploads, at most once a minute unless forced. */
export function refreshLibrary(force = false): Promise<void> {
  if (!isLive) return Promise.resolve();
  if (loading) return loading;
  if (!force && Date.now() - lastLoad < FRESH_MS) return Promise.resolve();
  loading = (async () => {
    offline.verify();
    mirrorOffline();
    const [shelf, courses, reading, saved, mine] = await Promise.allSettled([library.shelf(), library.courses(), library.reading(), library.saved(), library.mine()]);
    useLibrary.setState((s) => {
      const next: Partial<ReturnType<typeof useLibrary.getState>> = { ready: true };
      if (shelf.status === 'fulfilled') {
        const ids = new Set(shelf.value.map((d) => d.id));
        // Keep documents opened by link that the shelf doesn't list.
        next.docs = [...shelf.value, ...s.docs.filter((d) => !ids.has(d.id))];
      }
      if (courses.status === 'fulfilled') next.courses = courses.value;
      if (reading.status === 'fulfilled') {
        next.progress = Object.fromEntries(Object.entries(reading.value).map(([id, r]) => [id, Math.max(r.progress, s.progress[id] ?? 0)]));
      }
      if (saved.status === 'fulfilled') next.saved = Object.fromEntries(saved.value.map((id) => [id, true]));
      if (mine.status === 'fulfilled') next.uploads = mine.value.filter(isLiveDoc).map(toUpload);
      return next;
    });
    lastLoad = Date.now();
  })().finally(() => {
    loading = null;
  });
  return loading;
}

/** Live: keeps the library fresh while a library screen is open (and when the app comes back). */
export function useLibrarySync() {
  useEffect(() => {
    if (!isLive) return;
    void refreshLibrary();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshLibrary();
    });
    return () => sub.remove();
  }, []);
}

const loadingDocs = new Map<string, Promise<void>>();

/** Live: one document by id (from a link, a chat or a notification). */
function loadDoc(id: string) {
  const busy = loadingDocs.get(id);
  if (busy) return busy;
  const job = library
    .doc(id)
    .then(
      (doc) => (doc ? remember([doc]) : useLibrary.setState((s) => ({ missing: { ...s.missing, [id]: true } }))),
      () => useLibrary.setState((s) => ({ missing: { ...s.missing, [id]: true } })),
    )
    .finally(() => loadingDocs.delete(id));
  loadingDocs.set(id, job);
  return job;
}

/** A document by id. `ready` is false while live mode is still looking for it. */
export function useLibraryDoc(id: string | undefined): { doc: LibraryDoc | undefined; ready: boolean } {
  const doc = useLibrary((s) => (id ? s.docs.find((d) => d.id === id) : undefined));
  const missing = useLibrary((s) => (id ? !!s.missing[id] : false));
  useEffect(() => {
    if (isLive && id && !doc && !missing) void loadDoc(id);
  }, [id, doc, missing]);
  return { doc, ready: !isLive || !!doc || missing || !id };
}

/** Documents anyone on campus may browse (live: approved ones; your own uploads in review stay in Your uploads). */
export function useShelf(): LibraryDoc[] {
  const docs = useLibrary((s) => s.docs);
  return useMemo(() => (isLive ? docs.filter((d) => !isLiveDoc(d) || d.status === 'live') : docs), [docs]);
}

/**
 * Search by words, course and type. Mock: the prototype's own filter over the samples, as you type.
 * Live: full-text search in the database (library_query), a moment after typing stops.
 */
export function useLibrarySearch({ query, type, course }: { query: string; type: DocType | 'All'; course: string | null }) {
  const docs = useLibrary((s) => s.docs);
  const active = !!query.trim() || type !== 'All' || !!course;
  const key = `${query.trim().toLowerCase()}|${type}|${course ?? ''}`;
  const sample = useMemo(() => (isLive ? EMPTY : searchSample({ query, type: type === 'All' ? null : type, course }, docs)), [docs, query, type, course]);
  const [live, setLive] = useState<{ key: string; results: LibraryDoc[]; failed: boolean } | null>(null);

  useEffect(() => {
    if (!isLive || !active) return;
    let stale = false;
    const timer = setTimeout(() => {
      library.search({ query, type: type === 'All' ? null : type, course, limit: 60 }).then(
        (results) => {
          if (stale) return;
          remember(results);
          setLive({ key, results, failed: false });
        },
        () => !stale && setLive({ key, results: [], failed: true }),
      );
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [active, key, query, type, course]);

  if (!isLive) return { results: sample, searching: false, failed: false };
  const fresh = live?.key === key;
  return { results: live?.results ?? EMPTY, searching: active && !fresh, failed: fresh && !!live?.failed };
}

/** Bookmarks. Live: written through to library_saves (undone if that fails). */
export function useToggleSave(): (docId: string) => void {
  const toggle = useLibrary((s) => s.toggleSave);
  if (!isLive) return toggle;
  return (docId) => {
    const on = !useLibrary.getState().saved[docId];
    toggle(docId);
    library.setSaved(docId, on).catch((e) => {
      useLibrary.getState().toggleSave(docId);
      toast(libraryMessage(e), '⚠️');
    });
  };
}

const progressTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Reading progress. Live: written through to library_progress, at most every second and a half per document. */
export function useSetProgress(): (docId: string, value: number) => void {
  const setProgress = useLibrary((s) => s.setProgress);
  if (!isLive) return setProgress;
  return (docId, value) => {
    setProgress(docId, value);
    clearTimeout(progressTimers.get(docId));
    progressTimers.set(
      docId,
      setTimeout(() => {
        progressTimers.delete(docId);
        library.setProgress(docId, useLibrary.getState().progress[docId] ?? value).catch(() => {});
      }, 1500),
    );
  };
}

/** Words for a failed library or file call. Never server text. */
const failure = (e: unknown) => (e instanceof MediaError ? e.message : libraryMessage(e));

/**
 * Web: opens the tab while the tap is still being handled. Browsers block tabs opened after waiting
 * on the network, so the signed link is filled in once it arrives.
 */
function openTab(): { go: (url: string) => void; close: () => void } | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const tab = window.open('about:blank', '_blank');
  if (!tab) return null;
  tab.opener = null;
  return { go: (url) => tab.location.replace(url), close: () => tab.close() };
}

const offlineDoc = (doc: LiveDoc) => ({ id: doc.id, title: doc.title, course: doc.course, filePath: doc.filePath, sizeBytes: doc.sizeBytes });
const fileName = (doc: LiveDoc) => `${doc.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || doc.course}.${doc.filePath.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] ?? 'pdf'}`;

/**
 * Live: Download on the document screen. Phones keep a copy for reading without data (the offline
 * manager: a 500 MB cap, room left on the phone, and a question first in Data Saver for big files);
 * the web saves the file through the browser.
 */
export function useDownload() {
  const dataSaver = useSettings((s) => s.dataSaver);
  const [busy, setBusy] = useState(false);

  async function download(doc: LiveDoc, confirmed = false): Promise<void> {
    if (busy) return;
    try {
      if (Platform.OS === 'web') {
        setBusy(true);
        // An attachment link: the browser saves the file and the page stays where it is.
        const url = await media.link(`library/${doc.filePath}`, { download: fileName(doc) });
        if (typeof window !== 'undefined') window.location.assign(url);
        else await Linking.openURL(url);
        void library.recordDownload(doc.id, false).catch(() => {});
        return;
      }
      const plan = offline.plan(offlineDoc(doc), { dataSaver, confirmed });
      switch (plan.kind) {
        case 'saved':
          return toast('Already on your phone — read it anytime, no data needed', '✅');
        case 'signed_out':
          return toast(libraryMessage(new LibraryError('sign_in_required')), '⚠️');
        case 'over_cap':
          return toast(libraryMessage(new LibraryError('over_cap')), '📦');
        case 'low_space':
          return toast(libraryMessage(new LibraryError('low_space')), '📦');
        case 'confirm':
          return toast(`Data Saver is on — this file is ${plan.bytes ? sizeLabel(plan.bytes) : 'large'}`, '🌿', { label: 'Download', onPress: () => void download(doc, true) });
        case 'unsupported':
          return;
      }
      setBusy(true);
      const result = await offline.download(offlineDoc(doc), { dataSaver, confirmed: true });
      if (result.kind === 'done') toast(`Downloaded ${sizeLabel(result.entry.bytes)} — available offline`, '📥');
    } catch (e) {
      toast(failure(e), '⚠️');
    } finally {
      setBusy(false);
    }
  }

  return { download, busy };
}

/**
 * Live: opens a document to read — the copy on this phone if there is one, otherwise a short-lived
 * link (a new tab on the web, the in-app browser on phones). Counts as a download for the shelf.
 */
export async function openLiveDoc(doc: LiveDoc): Promise<void> {
  // First, before anything waits: see openTab.
  const tab = openTab();
  try {
    const saved = offline.fileFor(doc.id);
    if (saved && (await openOfflineCopy(saved, doc.title))) return;
    const url = await media.link(`library/${doc.filePath}`);
    if (tab) tab.go(url);
    else if (Platform.OS === 'web') await Linking.openURL(url);
    else await WebBrowser.openBrowserAsync(url);
    void library.recordDownload(doc.id, false).catch(() => {});
  } catch (e) {
    tab?.close();
    toast(failure(e), '⚠️');
  }
}

export type StudyState =
  | { kind: StudyKind; status: 'loading' }
  | { kind: StudyKind; status: 'done'; answer: StudyAnswer }
  | { kind: StudyKind; status: 'error'; message: string };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** AI study help for one document (lib/library → study-ai). Waits politely while someone else's request for the same result runs. */
export function useStudyHelp(docId: string) {
  const [state, setState] = useState<StudyState | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  async function ask(kind: StudyKind) {
    const ticket = `${kind}:${Math.random()}`;
    setAsking(ticket);
    setState({ kind, status: 'loading' });
    try {
      let answer = await library.study(docId, kind);
      for (let i = 0; answer.state === 'pending' && i < 10; i++) {
        await wait(4000);
        answer = await library.study(docId, kind);
      }
      setState((s) => (s?.kind === kind ? { kind, status: 'done', answer } : s));
    } catch (e) {
      const message = e instanceof LibraryError && (e.code === 'ai_busy' || e.code === 'ai_unavailable' || e.code === 'ai_not_configured') ? studyMessage(e.code) : libraryMessage(e);
      setState((s) => (s?.kind === kind ? { kind, status: 'error', message } : s));
    } finally {
      setAsking((t) => (t === ticket ? null : t));
    }
  }

  return { state, ask, asking: asking !== null };
}

function studyMessage(code: string) {
  if (code === 'ai_busy') return 'The study assistant is busy right now. Try again in a minute.';
  if (code === 'ai_not_configured') return 'The study assistant isn’t switched on yet.';
  return 'The study assistant couldn’t answer this time. Try again.';
}

/** Live: uploads waiting for review (and reported documents), for lecturers in the staff portal. */
export function useReviewQueue(enabled: boolean) {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [decided, setDecided] = useState<Record<string, 'live' | 'declined' | 'removed'>>({});

  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    library.queue('staff').then(
      (list) => !stale && setItems(list),
      () => !stale && setItems([]),
    );
    return () => {
      stale = true;
    };
  }, [enabled]);

  async function review(id: string, approve: boolean) {
    try {
      const status = await library.review(id, approve, null, 'staff');
      setDecided((d) => ({ ...d, [id]: status === 'live' ? 'live' : 'declined' }));
      return true;
    } catch (e) {
      toast(libraryMessage(e), '⚠️');
      return false;
    }
  }

  async function takeDown(id: string, reason: string) {
    try {
      await library.takeDown(id, reason, 'staff');
      setDecided((d) => ({ ...d, [id]: 'removed' }));
      return true;
    } catch (e) {
      toast(libraryMessage(e), '⚠️');
      return false;
    }
  }

  return { items, decided, review, takeDown };
}
