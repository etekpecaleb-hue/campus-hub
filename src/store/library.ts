import { create } from 'zustand';

import { docs as sampleDocs, type DocType, type LibraryDoc } from '@/data/library';
import { isLive } from '@/lib/backend/config';
import type { DocStatus, LibraryCourse } from '@/lib/library/types';

/** Something you shared — a file or scanned pages — waiting for your class rep or department to check it. */
export type Upload = {
  id: string;
  title: string;
  course: string;
  type: DocType;
  /** Device timestamp. */
  at: number;
  source: 'file' | 'scan';
  pages?: number;
  sizeMB?: number;
  /** The prototype only has 'review' and 'live'; live uploads can also be declined or taken down. */
  status: DocStatus;
  /** Live: the reviewer's note when it wasn't approved. */
  note?: string | null;
};

type LibraryState = {
  /**
   * Documents to browse. Mock: the prototype's samples. Live: the campus shelf, plus any document
   * opened by link (hooks/use-library loads them; screens never fetch on their own).
   */
  docs: LibraryDoc[];
  /** Live: false until the shelf first loads (or fails). Always true in mock mode. */
  ready: boolean;
  /** Live: courses with documents on your campus. */
  courses: LibraryCourse[];
  /** Live: documents asked for by id that aren't available (taken down, or not on your campus). */
  missing: Record<string, true>;
  downloaded: Record<string, boolean>;
  saved: Record<string, boolean>;
  /** Reading progress 0–1 per document. */
  progress: Record<string, number>;
  downloadsThisMonth: number;
  /** Saves a document for offline reading (no limit: library access comes with the university agreement). */
  download: (docId: string) => boolean;
  remove: (docId: string) => void;
  /** Undo for remove: puts a download back without counting it against the month. */
  restore: (docId: string) => void;
  toggleSave: (docId: string) => void;
  setProgress: (docId: string, value: number) => void;
  uploads: Upload[];
  /** Student uploads wait for review; a lecturer's course material goes live straight away. */
  addUpload: (upload: Omit<Upload, 'id' | 'at' | 'status'>, status?: Upload['status']) => void;
};

let seq = 0;

/** The prototype's starting point. Live mode starts empty and fills from the server. */
const start: Pick<LibraryState, 'docs' | 'ready' | 'downloaded' | 'saved' | 'progress' | 'downloadsThisMonth'> = isLive
  ? { docs: [], ready: false, downloaded: {}, saved: {}, progress: {}, downloadsThisMonth: 0 }
  : {
      docs: sampleDocs,
      ready: true,
      downloaded: { 'csc305-notes': true, 'gst301-text': true },
      saved: { 'csc301-notes': true },
      progress: { 'csc301-notes': 0.42, 'gst301-text': 0.12, 'csc305-notes': 0.68 },
      downloadsThisMonth: 2,
    };

export const useLibrary = create<LibraryState>((set, get) => ({
  ...start,
  courses: [],
  missing: {},
  download: (docId) => {
    const { downloaded, downloadsThisMonth } = get();
    if (downloaded[docId]) return true;
    set({ downloaded: { ...downloaded, [docId]: true }, downloadsThisMonth: downloadsThisMonth + 1 });
    return true;
  },
  remove: (docId) => set((s) => ({ downloaded: { ...s.downloaded, [docId]: false } })),
  restore: (docId) => set((s) => ({ downloaded: { ...s.downloaded, [docId]: true } })),
  toggleSave: (docId) => set((s) => ({ saved: { ...s.saved, [docId]: !s.saved[docId] } })),
  setProgress: (docId, value) => set((s) => ({ progress: { ...s.progress, [docId]: Math.max(s.progress[docId] ?? 0, value) } })),
  uploads: [],
  addUpload: (upload, status = 'review') =>
    set((s) => ({ uploads: [{ ...upload, id: `up-${Date.now().toString(36)}${(seq++).toString(36)}`, at: Date.now(), status }, ...s.uploads] })),
}));
