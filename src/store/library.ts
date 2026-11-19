import { create } from 'zustand';

import { FREE_DOWNLOADS_PER_MONTH, type DocType } from '@/data/library';
import { useSettings } from '@/store/settings';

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
  status: 'review' | 'live';
};

type LibraryState = {
  downloaded: Record<string, boolean>;
  saved: Record<string, boolean>;
  /** Reading progress 0–1 per document. */
  progress: Record<string, number>;
  downloadsThisMonth: number;
  /** Returns false when the Free plan's monthly quota is used up. */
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

export const useLibrary = create<LibraryState>((set, get) => ({
  downloaded: { 'csc305-notes': true, 'gst301-text': true },
  saved: { 'csc301-notes': true },
  progress: { 'csc301-notes': 0.42, 'gst301-text': 0.12, 'csc305-notes': 0.68 },
  downloadsThisMonth: 2,
  download: (docId) => {
    const { downloaded, downloadsThisMonth } = get();
    if (downloaded[docId]) return true;
    const plan = useSettings.getState().plan;
    if (plan === 'free' && downloadsThisMonth >= FREE_DOWNLOADS_PER_MONTH) return false;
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
