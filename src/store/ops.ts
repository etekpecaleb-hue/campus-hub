import { create } from 'zustand';

import {
  seedApplications,
  seedIncidents,
  seedReports,
  seedThreads,
  type Application,
  type ApplicationKind,
  type Incident,
  type Report,
  type ReportKind,
  type SupportThread,
} from '@/data/ops';

let seq = 0;
const id = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(seq++).toString(36)}`;

type OpsState = {
  incidents: Incident[];
  /** From the app: a refused seal, a problem report. */
  addIncident: (incident: Omit<Incident, 'id' | 'at' | 'status'>) => void;
  resolveIncident: (id: string, outcome: string) => void;

  applications: Application[];
  /** From the join pages: vendors, runners and staff asking to join. */
  apply: (application: { kind: ApplicationKind; name: string; detail: string }) => void;
  toggleCheck: (id: string, check: string) => void;
  decide: (id: string, status: 'approved' | 'rejected') => void;

  reports: Report[];
  /** From the app's Report buttons. The same thing reported again adds to its count. */
  report: (report: { kind: ReportKind; targetId?: string; who: string; excerpt: string; reason: string }) => void;
  resolveReport: (id: string, status: 'removed' | 'suspended' | 'dismissed') => void;
  /** People suspended by the team: their chats and requests disappear from the app. */
  suspended: Record<string, true>;
  /** Posts, clips and comments the team took down: gone from every feed. */
  removed: Record<string, true>;

  /** Runners paused while an incident is reviewed. */
  pausedRunners: Record<string, true>;
  pauseRunner: (runnerId: string, paused: boolean) => void;
  /** Campus orders whose runner the team swapped. */
  reassigned: Record<string, string>;
  reassign: (orderId: string, runnerId: string) => void;
  /** Campus orders (other students') refunded by the team. */
  refunded: Record<string, true>;
  refundCampusOrder: (orderId: string) => void;

  threads: SupportThread[];
  replyTo: (threadId: string, text: string) => void;
  solve: (threadId: string) => void;

  /** Campus-wide switch: no new deliveries (pickup still works), with the reason students see. */
  deliveriesPaused: boolean;
  pauseReason: string;
  setDeliveriesPaused: (paused: boolean, reason?: string) => void;
  /** A notice at the top of every student's home ("" = none). */
  notice: string;
  setNotice: (notice: string) => void;

  /** When today's payouts went out (device ms), or null. */
  payoutsAt: number | null;
  runPayouts: () => void;
  failedRetried: boolean;
  retryFailed: () => void;
};

export const useOps = create<OpsState>((set) => ({
  incidents: seedIncidents,
  addIncident: (incident) => set((s) => ({ incidents: [{ ...incident, id: id('inc'), at: Date.now(), status: 'open' }, ...s.incidents] })),
  resolveIncident: (incidentId, outcome) => set((s) => ({ incidents: s.incidents.map((i) => (i.id === incidentId ? { ...i, status: 'resolved', outcome } : i)) })),

  applications: seedApplications,
  apply: (application) => set((s) => ({ applications: [{ ...application, id: id('app'), at: Date.now(), done: [], status: 'new' }, ...s.applications] })),
  toggleCheck: (appId, check) =>
    set((s) => ({
      applications: s.applications.map((a) => (a.id === appId ? { ...a, done: a.done.includes(check) ? a.done.filter((c) => c !== check) : [...a.done, check] } : a)),
    })),
  decide: (appId, status) => set((s) => ({ applications: s.applications.map((a) => (a.id === appId ? { ...a, status } : a)) })),

  reports: seedReports,
  report: (report) =>
    set((s) => {
      const same = report.targetId ? s.reports.find((r) => r.status === 'open' && r.kind === report.kind && r.targetId === report.targetId) : undefined;
      if (same) return { reports: s.reports.map((r) => (r === same ? { ...r, count: r.count + 1, at: Date.now() } : r)) };
      return { reports: [{ ...report, id: id('rep'), count: 1, at: Date.now(), status: 'open' }, ...s.reports] };
    }),
  resolveReport: (reportId, status) =>
    set((s) => {
      const target = s.reports.find((r) => r.id === reportId);
      return {
        reports: s.reports.map((r) => (r.id === reportId ? { ...r, status } : r)),
        suspended: status === 'suspended' && target?.targetId ? { ...s.suspended, [target.targetId]: true } : s.suspended,
        removed: status === 'removed' && target?.targetId ? { ...s.removed, [target.targetId]: true } : s.removed,
      };
    }),
  suspended: {},
  removed: {},

  pausedRunners: {},
  pauseRunner: (runnerId, paused) =>
    set((s) => {
      const next = { ...s.pausedRunners };
      if (paused) next[runnerId] = true;
      else delete next[runnerId];
      return { pausedRunners: next };
    }),
  reassigned: {},
  reassign: (orderId, runnerId) => set((s) => ({ reassigned: { ...s.reassigned, [orderId]: runnerId } })),
  refunded: {},
  refundCampusOrder: (orderId) => set((s) => ({ refunded: { ...s.refunded, [orderId]: true } })),

  threads: seedThreads,
  replyTo: (threadId, text) =>
    set((s) => ({ threads: s.threads.map((t) => (t.id === threadId ? { ...t, messages: [...t.messages, { from: 'agent', text, at: Date.now() }] } : t)) })),
  solve: (threadId) => set((s) => ({ threads: s.threads.map((t) => (t.id === threadId ? { ...t, status: 'solved' } : t)) })),

  deliveriesPaused: false,
  pauseReason: 'Heavy rain',
  setDeliveriesPaused: (deliveriesPaused, reason) => set((s) => ({ deliveriesPaused, pauseReason: reason ?? s.pauseReason })),
  notice: '',
  setNotice: (notice) => set({ notice }),

  payoutsAt: null,
  runPayouts: () => set({ payoutsAt: Date.now() }),
  failedRetried: false,
  retryFailed: () => set({ failedRetried: true }),
}));
