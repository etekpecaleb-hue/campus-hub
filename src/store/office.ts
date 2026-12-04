import { create } from 'zustand';

import { seedAudit, type AuditEntry } from '@/data/ictc';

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
  /** ICTC decisions on students the records didn't match automatically. */
  decisions: Record<string, 'approved' | 'rejected'>;
  decide: (caseId: string, d: 'approved' | 'rejected', target: string) => void;
  /** Data-protection requests the ICTC marked done. */
  requestsDone: Record<string, boolean>;
  completeRequest: (id: string, target: string) => void;
  /** Every admin action, newest first (who, what, when). */
  audit: AuditEntry[];
  log: (e: Omit<AuditEntry, 'id' | 'at'>) => void;
  invites: OfficeInvite[];
  invite: (o: Omit<OfficeInvite, 'id' | 'at'>) => void;
  drafts: EventDraft[];
  draftEvent: (e: Omit<EventDraft, 'id' | 'at'>) => void;
  removeDraft: (id: string) => void;
};

let seq = 0;
const id = (p: string) => `${p}-${Date.now().toString(36)}${(seq++).toString(36)}`;

const entry = (e: Omit<AuditEntry, 'id' | 'at'>): AuditEntry => ({ ...e, id: id('log'), at: Date.now() });

export const useOffice = create<OfficeState>((set) => ({
  decisions: {},
  decide: (caseId, d, target) =>
    set((s) => ({
      decisions: { ...s.decisions, [caseId]: d },
      audit: [entry({ who: 'ICTC administrator', action: d === 'approved' ? 'Approved a student' : 'Rejected a verification', target, icon: d === 'approved' ? 'checkmark-circle' : 'close-circle' }), ...s.audit],
    })),
  requestsDone: {},
  completeRequest: (reqId, target) =>
    set((s) => ({
      requestsDone: { ...s.requestsDone, [reqId]: true },
      audit: [entry({ who: 'ICTC administrator', action: 'Completed a data request', target, icon: 'document-text' }), ...s.audit],
    })),
  audit: seedAudit,
  log: (e) => set((s) => ({ audit: [entry(e), ...s.audit] })),
  invites: [],
  invite: (o) =>
    set((s) => ({
      invites: [{ ...o, id: id('inv'), at: Date.now() }, ...s.invites],
      audit: [entry({ who: 'ICTC administrator', action: 'Invited an office', target: o.name, icon: 'person-add' }), ...s.audit],
    })),
  drafts: [],
  draftEvent: (e) => set((s) => ({ drafts: [{ ...e, id: id('ev'), at: Date.now() }, ...s.drafts] })),
  removeDraft: (draftId) => set((s) => ({ drafts: s.drafts.filter((d) => d.id !== draftId) })),
}));
