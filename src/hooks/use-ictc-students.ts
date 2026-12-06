import { useEffect } from 'react';
import { create } from 'zustand';

import { verificationQueue, type VerificationCase } from '@/data/ictc';
import { database, isLive } from '@/lib/backend';
import { fromServer, trustedNow } from '@/lib/clock';
import { toRef } from '@/lib/media';
import { useOffice } from '@/store/office';

/**
 * The ICTC console's Students section: the verification queue, decisions and the records sync.
 *
 * Mock mode: the sample queue (data/ictc.ts) and decisions kept in the office store, exactly as the
 * prototype shows. Live mode: the `verification_queue` view, `decide_student_claim` and
 * `records_overview()` (supabase/migrations/20261205000001_records.sql), as the signed-in ICTC account.
 */
export type Decision = 'approved' | 'rejected';

export type RecordsSync = {
  /** True once at least one import has arrived from the ICTC. */
  connected: boolean;
  lastSyncAt: number | null;
  lastStatus: 'running' | 'done' | 'failed' | null;
  /** Students in the university's records, and how many are linked to a Campus Hub account. */
  roster: number | null;
  linked: number | null;
};

export type IctcStudents = {
  source: 'sample' | 'live';
  cases: VerificationCase[];
  decisions: Record<string, Decision>;
  /** Students still waiting for a decision. */
  pending: number;
  decide: (c: VerificationCase, d: Decision) => Promise<{ ok: true } | { ok: false; message: string }>;
  sync: RecordsSync;
  loading: boolean;
  error?: string;
};

const NOT_CONNECTED: RecordsSync = { connected: false, lastSyncAt: null, lastStatus: null, roster: null, linked: null };

// ── Mock: the prototype's sample queue ────────────────────────────────────────────────────────
function useSampleStudents(): IctcStudents {
  const decisions = useOffice((s) => s.decisions);
  const decide = useOffice((s) => s.decide);
  return {
    source: 'sample',
    cases: verificationQueue,
    decisions,
    pending: verificationQueue.filter((v) => !decisions[v.id]).length,
    decide: async (v, d) => {
      decide(v.id, d, v.matric);
      return { ok: true };
    },
    sync: NOT_CONNECTED,
    loading: false,
  };
}

// ── Live: the database ────────────────────────────────────────────────────────────────────────
type QueueRow = {
  id: string;
  name: string | null;
  matric_no: string | null;
  email: string | null;
  level: string | null;
  department: string | null;
  status: 'pending' | 'needs_review' | Decision;
  reason: string | null;
  created_at: string;
  decided_at: string | null;
  /** The ID card photo's path in the id-cards bucket (matric sign-ups). */
  id_card_path: string | null;
};

type Overview = { roster: number; linked: number; waiting: number; last_run: { status: RecordsSync['lastStatus']; finished_at: string | null; started_at: string } | null };

type LiveState = {
  rows: QueueRow[];
  overview: Overview | null;
  loading: boolean;
  loaded: boolean;
  error?: string;
  load: () => Promise<void>;
};

const DECIDED_SHOWN_FOR = 7 * 24 * 3_600_000;

const useLiveRecords = create<LiveState>((set) => ({
  rows: [],
  overview: null,
  loading: false,
  loaded: false,
  load: async () => {
    set({ loading: true, error: undefined });
    try {
      const db = await database('ictc');
      const since = new Date(trustedNow() - DECIDED_SHOWN_FOR).toISOString();
      const [queue, overview] = await Promise.all([
        db
          .from('verification_queue')
          .select('id, name, matric_no, email, level, department, status, reason, created_at, decided_at, id_card_path')
          .or(`status.in.(pending,needs_review),decided_at.gte.${since}`)
          .order('created_at', { ascending: true })
          .limit(500),
        db.rpc('records_overview'),
      ]);
      if (queue.error || overview.error) throw new Error((queue.error ?? overview.error)?.message);
      set({ rows: (queue.data ?? []) as QueueRow[], overview: overview.data as Overview, loading: false, loaded: true });
    } catch (e) {
      set({ loading: false, loaded: true, error: e instanceof Error ? e.message : 'Couldn’t load the records' });
    }
  },
}));

const DECIDE_ERRORS: Record<string, string> = {
  record_details_required: 'Not in the university’s records yet. Approve once their record arrives in the nightly sync.',
  matric_taken: 'That matric number is already linked to another account.',
  already_decided: 'Someone already decided this one.',
  not_allowed: 'Only the ICTC and the Campus Hub team can decide verifications.',
};

function toCase(r: QueueRow): VerificationCase {
  return {
    id: r.id,
    name: r.name || 'New student',
    matric: r.matric_no ?? r.email ?? '—',
    department: r.department ?? '—',
    level: r.level ?? '—',
    reason: r.reason ?? (r.status === 'pending' ? 'Waiting for the link in the school email to be tapped' : ''),
    at: fromServer(Date.parse(r.created_at)),
    idCard: r.id_card_path ? toRef('id-cards', r.id_card_path) : undefined,
  };
}

function useLiveStudents(): IctcStudents {
  const rows = useLiveRecords((s) => s.rows);
  const overview = useLiveRecords((s) => s.overview);
  const loading = useLiveRecords((s) => s.loading);
  const loaded = useLiveRecords((s) => s.loaded);
  const error = useLiveRecords((s) => s.error);
  const log = useOffice((s) => s.log);

  useEffect(() => {
    if (!loaded && !useLiveRecords.getState().loading) void useLiveRecords.getState().load();
  }, [loaded]);

  const decisions: Record<string, Decision> = {};
  for (const r of rows) if (r.status === 'approved' || r.status === 'rejected') decisions[r.id] = r.status;
  const run = overview?.last_run;

  return {
    source: 'live',
    cases: rows.map(toCase),
    decisions,
    pending: rows.filter((r) => r.status === 'pending' || r.status === 'needs_review').length,
    decide: async (v, d) => {
      const db = await database('ictc');
      const { error: failed } = await db.rpc('decide_student_claim', { p_claim: v.id, p_decision: d });
      if (failed) return { ok: false, message: DECIDE_ERRORS[failed.message] ?? failed.message };
      log({ who: 'ICTC administrator', action: d === 'approved' ? 'Approved a student' : 'Rejected a verification', target: v.matric, icon: d === 'approved' ? 'checkmark-circle' : 'close-circle' });
      await useLiveRecords.getState().load();
      return { ok: true };
    },
    sync: run
      ? {
          connected: true,
          lastSyncAt: fromServer(Date.parse(run.finished_at ?? run.started_at)),
          lastStatus: run.status,
          roster: overview?.roster ?? null,
          linked: overview?.linked ?? null,
        }
      : { ...NOT_CONNECTED, roster: overview?.roster ?? null, linked: overview?.linked ?? null },
    loading,
    error,
  };
}

/** The Students section's data: sample in mock mode, the database in live mode. */
export const useIctcStudents: () => IctcStudents = isLive ? useLiveStudents : useSampleStudents;
