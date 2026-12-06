/**
 * One run of notify-dispatch (Supabase Cron calls it every minute):
 *
 *  1. queue event reminders (2 hours before) and expand announcements going out, in batches;
 *  2. take queued pushes (claim_notifications), send them through Expo, and record what happened
 *     (finish_notifications), until the queue is empty or the run has used its time;
 *  3. read the receipts of pushes sent 15+ minutes ago, forgetting phones that are gone;
 *  4. tidy old rows.
 *
 * Safe to run twice at once: rows being sent are locked to one run, and a push that two runs
 * might both send replaces itself on the phone (collapseId/tag) instead of stacking.
 *
 * A text (Termii) goes only when a critical order step reached no phone at all and Expo didn't fail
 * for a reason worth retrying: never instead of a push that's merely slow.
 */

import type { Rpc } from '../_shared/db.ts';
import type { Log } from '../_shared/log.ts';
import { judgeError, SEND_CHUNK, type ExpoApi } from './expo.ts';
import { buildPush, buildSms, type Claimed, type Device, type PushMessage } from './payload.ts';
import type { SendSms } from './termii.ts';

/** What finish_notifications takes for one claimed row. */
export type Finish = {
  id: number;
  outcome?: 'push' | 'sms' | 'no_device' | 'failed';
  delivered?: string[];
  dead?: string[];
  tickets?: { id: string; device: string }[];
  retry?: boolean;
  error?: string;
};

export type NotifyDb = {
  queueReminders(): Promise<number>;
  expandBroadcasts(batch: number): Promise<number>;
  claim(limit: number): Promise<Claimed[]>;
  finish(results: Finish[]): Promise<number>;
  ticketsDue(limit: number): Promise<{ ticket_id: string; device_id: string }[]>;
  ticketsChecked(ids: string[], dead: string[]): Promise<void>;
  housekeeping(): Promise<void>;
};

/** The server-only SQL functions from migration 20261206300001, called as the service role. */
export function notifyDb(rpc: Rpc): NotifyDb {
  const num = (v: unknown) => Number(v ?? 0);
  return {
    queueReminders: async () => num(await rpc('queue_event_reminders', {})),
    expandBroadcasts: async (batch) => num(await rpc('expand_broadcasts', { p_batch: batch })),
    claim: async (limit) =>
      ((await rpc<Claimed[]>('claim_notifications', { p_limit: limit })) ?? []).map((r) => ({
        ...r,
        id: num(r.id),
        attempts: num(r.attempts),
        unread: num(r.unread),
        sent_before: num(r.sent_before),
        devices: Array.isArray(r.devices) ? r.devices : [],
      })),
    finish: async (results) => num(await rpc('finish_notifications', { p_results: results })),
    ticketsDue: async (limit) => (await rpc<{ ticket_id: string; device_id: string }[]>('push_tickets_due', { p_limit: limit })) ?? [],
    ticketsChecked: async (ids, dead) => {
      await rpc('push_tickets_checked', { p_ids: ids, p_dead: dead });
    },
    housekeeping: async () => {
      await rpc('notify_housekeeping', {});
    },
  };
}

export type DispatchDeps = {
  db: NotifyDb;
  expo: ExpoApi;
  /** null when texts are off or Termii isn't set up. */
  sms: SendSms | null;
  now: () => number;
  log: Log;
  /** How long one run may keep taking pushes off the queue (ms). */
  budgetMs?: number;
};

export type Summary = {
  reminders: number;
  announced: number;
  claimed: number;
  pushed: number;
  texted: number;
  noPhone: number;
  retrying: number;
  failed: number;
  receipts: number;
  forgotten: number;
};

export const CLAIM_LIMIT = 500;
/** finish_notifications gives up after this many tries. */
export const MAX_ATTEMPTS = 6;
export const BROADCAST_BATCH = 2000;
const BROADCAST_ROUNDS = 10;
const TICKETS_PER_RUN = 3000;

type Sent = { kind: 'delivered'; ticket: string } | { kind: 'dead' } | { kind: 'retry'; error: string } | { kind: 'failed'; error: string };

/** Sends one claimed batch and says what to record for each row. */
export async function sendBatch(rows: Claimed[], deps: Pick<DispatchDeps, 'expo' | 'sms' | 'now'>): Promise<Finish[]> {
  const nowMs = deps.now();
  const jobs: { row: Claimed; device: Device; message: PushMessage }[] = rows.flatMap((row) =>
    row.devices.map((device) => ({ row, device, message: buildPush(row, device, nowMs) })),
  );
  const sent = new Map<string, Sent>();
  const key = (rowId: number, deviceId: string) => `${rowId}:${deviceId}`;

  for (let i = 0; i < jobs.length; i += SEND_CHUNK) {
    const chunk = jobs.slice(i, i + SEND_CHUNK);
    const res = await deps.expo.send(chunk.map((j) => j.message));
    chunk.forEach((j, n) => {
      let outcome: Sent;
      if (!res.ok) outcome = res.retry ? { kind: 'retry', error: res.error } : { kind: 'failed', error: res.error };
      else {
        const ticket = res.tickets[n];
        if (ticket.status === 'ok') outcome = { kind: 'delivered', ticket: ticket.id };
        else {
          const error = ticket.details?.error ?? 'unknown error';
          const verdict = judgeError(ticket.details?.error);
          outcome = verdict === 'dead' ? { kind: 'dead' } : { kind: verdict, error };
        }
      }
      sent.set(key(j.row.id, j.device.id), outcome);
    });
  }

  const results: Finish[] = [];
  for (const row of rows) {
    const per = row.devices.map((d) => ({ device: d.id, outcome: sent.get(key(row.id, d.id)) as Sent }));
    const delivered = per.filter((p) => p.outcome.kind === 'delivered').map((p) => p.device);
    const dead = per.filter((p) => p.outcome.kind === 'dead').map((p) => p.device);
    const tickets = per.flatMap((p) => (p.outcome.kind === 'delivered' ? [{ id: p.outcome.ticket, device: p.device }] : []));
    const retry = per.some((p) => p.outcome.kind === 'retry');
    const error = per.map((p) => ('error' in p.outcome ? p.outcome.error : '')).find(Boolean);

    if (delivered.length > 0 || row.sent_before > 0) {
      // At least one phone has it. Phones that failed for a passing reason get another try.
      results.push({ id: row.id, outcome: 'push', delivered, dead, tickets, retry: retry && row.attempts < MAX_ATTEMPTS, error });
    } else if (retry) {
      results.push({ id: row.id, retry: true, delivered: [], dead, error });
    } else if (row.sms_phone && deps.sms) {
      const text = await deps.sms(row.sms_phone, buildSms(row));
      if (text.ok) results.push({ id: row.id, outcome: 'sms', dead });
      else results.push({ id: row.id, outcome: 'failed', retry: text.retry, dead, error: text.error });
    } else {
      const failed = per.some((p) => p.outcome.kind === 'failed');
      results.push({ id: row.id, outcome: failed ? 'failed' : 'no_device', dead, error });
    }
  }
  return results;
}

export async function dispatch(deps: DispatchDeps): Promise<Summary> {
  const started = deps.now();
  const budget = deps.budgetMs ?? 40_000;
  const timeLeft = () => deps.now() - started < budget;
  const s: Summary = { reminders: 0, announced: 0, claimed: 0, pushed: 0, texted: 0, noPhone: 0, retrying: 0, failed: 0, receipts: 0, forgotten: 0 };

  s.reminders = await deps.db.queueReminders();
  for (let round = 0; round < BROADCAST_ROUNDS && timeLeft(); round++) {
    const n = await deps.db.expandBroadcasts(BROADCAST_BATCH);
    s.announced += n;
    if (n < BROADCAST_BATCH) break;
  }

  while (timeLeft()) {
    const rows = await deps.db.claim(CLAIM_LIMIT);
    if (rows.length === 0) break;
    s.claimed += rows.length;
    const results = await sendBatch(rows, deps);
    await deps.db.finish(results);
    for (const r of results) {
      if (r.retry) s.retrying++;
      else if (r.outcome === 'push') s.pushed++;
      else if (r.outcome === 'sms') s.texted++;
      else if (r.outcome === 'no_device') s.noPhone++;
      else s.failed++;
      s.forgotten += r.dead?.length ?? 0;
    }
    if (rows.length < CLAIM_LIMIT) break;
  }

  // Receipts: Expo's last word on each push, and the place DeviceNotRegistered usually shows up.
  const due = await deps.db.ticketsDue(TICKETS_PER_RUN);
  if (due.length > 0) {
    const receipts = await deps.expo.receipts(due.map((t) => t.ticket_id));
    if (receipts) {
      const checked = due.filter((t) => receipts[t.ticket_id]);
      const dead: string[] = [];
      const problems: Record<string, number> = {};
      for (const t of checked) {
        const r = receipts[t.ticket_id];
        if (r.status !== 'error') continue;
        const error = r.details?.error ?? 'unknown error';
        if (judgeError(r.details?.error) === 'dead') dead.push(t.device_id);
        else problems[error] = (problems[error] ?? 0) + 1;
      }
      if (Object.keys(problems).length > 0) deps.log('warn', 'push receipts with errors', problems);
      if (checked.length > 0) await deps.db.ticketsChecked(checked.map((t) => t.ticket_id), [...new Set(dead)]);
      s.receipts = checked.length;
      s.forgotten += new Set(dead).size;
    }
  }

  await deps.db.housekeeping();
  return s;
}
