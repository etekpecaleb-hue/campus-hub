import { create } from 'zustand';

/** An office the ICTC has invited to announce (a faculty, a department, a university office). */
export type OfficeInvite = { id: string; name: string; contact: string; reach: 'faculty' | 'department' | 'school'; at: number };

/** An event a students' union drafted. The Campus Hub team checks it before it goes on sale. */
export type EventDraft = {
  id: string;
  union: 'sug-ug' | 'sug-pg';
  title: string;
  venue: string;
  when: string;
  capacity: number;
  price: number;
  at: number;
};

type OfficeState = {
  invites: OfficeInvite[];
  invite: (o: Omit<OfficeInvite, 'id' | 'at'>) => void;
  drafts: EventDraft[];
  draftEvent: (e: Omit<EventDraft, 'id' | 'at'>) => void;
  removeDraft: (id: string) => void;
};

let seq = 0;
const id = (p: string) => `${p}-${Date.now().toString(36)}${(seq++).toString(36)}`;

export const useOffice = create<OfficeState>((set) => ({
  invites: [],
  invite: (o) => set((s) => ({ invites: [{ ...o, id: id('inv'), at: Date.now() }, ...s.invites] })),
  drafts: [],
  draftEvent: (e) => set((s) => ({ drafts: [{ ...e, id: id('ev'), at: Date.now() }, ...s.drafts] })),
  removeDraft: (draftId) => set((s) => ({ drafts: s.drafts.filter((d) => d.id !== draftId) })),
}));
