import { create } from 'zustand';

const MAX_RECENT = 8;

type SearchState = {
  recent: string[];
  remember: (query: string) => void;
  forget: (query: string) => void;
  clear: () => void;
};

/** Recent searches, newest first, case-insensitively de-duplicated. */
export const useSearchHistory = create<SearchState>((set) => ({
  recent: ['jollof', 'CSC 305 past questions', 'hackathon'],
  remember: (query) => {
    const q = query.trim();
    if (q.length < 2) return;
    set((s) => ({ recent: [q, ...s.recent.filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, MAX_RECENT) }));
  },
  forget: (query) => set((s) => ({ recent: s.recent.filter((r) => r !== query) })),
  clear: () => set({ recent: [] }),
}));
