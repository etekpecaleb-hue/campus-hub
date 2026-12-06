/**
 * notify-dispatch: sends what's waiting in the notification queue (pushes through Expo, the SMS
 * fallback through Termii). Supabase Cron calls it every minute with the header
 * `x-worker-secret: <NOTIFY_WORKER_SECRET>`; nothing else may (deploy with --no-verify-jwt, the
 * secret is the lock). See supabase/README.md → Notifications.
 *
 * Secrets (server only, never in the app):
 *   NOTIFY_WORKER_SECRET         shared with the cron job (required)
 *   EXPO_ACCESS_TOKEN            optional; required once "Enhanced push security" is on in Expo
 *   TERMII_API_KEY, TERMII_SENDER_ID, TERMII_CHANNEL, TERMII_BASE_URL
 *                                the SMS fallback (same account as auth-send-sms); off when unset
 *   NOTIFY_SMS_FALLBACK=false    turns texts off even when Termii is set up
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
 *
 * No Deno APIs here: index.ts wires the runtime, and the Node tests pass fakes.
 */

import { rpcClient } from '../_shared/db.ts';
import { consoleLog, type Log } from '../_shared/log.ts';
import { sameSecret } from '../_shared/webhook.ts';
import { dispatch, notifyDb, type NotifyDb } from './dispatch.ts';
import { expoApi } from './expo.ts';
import { smsFromEnv } from './termii.ts';

export type HandlerDeps = {
  env: (name: string) => string | undefined;
  fetch: typeof fetch;
  now?: () => number;
  log?: Log;
  /** Tests pass a fake queue; otherwise the database's SQL functions (service role). */
  db?: NotifyDb;
  budgetMs?: number;
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function handleNotifyDispatch(req: Request, deps: HandlerDeps): Promise<Response> {
  const log = deps.log ?? consoleLog('notify-dispatch');
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const secret = deps.env('NOTIFY_WORKER_SECRET');
  if (!secret) {
    log('error', 'NOTIFY_WORKER_SECRET is not set');
    return json(503, { error: 'notifications_not_configured' });
  }
  if (!sameSecret(req.headers.get('x-worker-secret'), secret)) return json(401, { error: 'unauthorized' });

  let db = deps.db;
  if (!db) {
    const url = deps.env('SUPABASE_URL');
    const key = deps.env('SUPABASE_SERVICE_ROLE_KEY') ?? deps.env('SUPABASE_SECRET_KEY');
    if (!url || !key) {
      log('error', 'SUPABASE_URL or the service role key is missing');
      return json(503, { error: 'notifications_not_configured' });
    }
    db = notifyDb(rpcClient({ url, apiKey: key, fetch: deps.fetch }));
  }

  try {
    const summary = await dispatch({
      db,
      expo: expoApi({ fetch: deps.fetch, accessToken: deps.env('EXPO_ACCESS_TOKEN') || undefined }),
      sms: smsFromEnv(deps.env, deps.fetch),
      now: deps.now ?? Date.now,
      log,
      budgetMs: deps.budgetMs,
    });
    // Counts only: never a token, a phone number or a notification's text in the logs.
    log('info', 'dispatched', summary);
    return json(200, summary);
  } catch (e) {
    log('error', 'dispatch failed', { message: e instanceof Error ? e.message : String(e) });
    return json(500, { error: 'dispatch_failed' });
  }
}
