import { create } from 'zustand';

import { FREE_DOWNLOADS_PER_MONTH } from '@/data/library';
import { useSettings } from '@/store/settings';

type LibraryState = {
  downloaded: Record<string, boolean>;
  saved: Record<string, boolean>;
  /** Reading progress 0–1 per document. */
  progress: Record<string, number>;
  downloadsThisMonth: number;
  /** Returns false when the Free plan's monthly quota is used up. */
  download: (docId: string) => boolean;
  remove: (docId: string) => void;
  toggleSave: (docId: string) => void;
  setProgress: (docId: string, value: number) => void;
};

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
  toggleSave: (docId) => set((s) => ({ saved: { ...s.saved, [docId]: !s.saved[docId] } })),
  setProgress: (docId, value) => set((s) => ({ progress: { ...s.progress, [docId]: Math.max(s.progress[docId] ?? 0, value) } })),
}));
