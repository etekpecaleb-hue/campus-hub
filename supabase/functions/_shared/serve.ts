// Glue between Supabase's Deno runtime and the handlers: reads the secrets, answers CORS
// preflights, signs the caller in, builds the database and Paystack clients, and turns errors
// into JSON. The handlers themselves (charges.ts, events.ts, …) don't touch Deno, so the Node
// tests in supabase/functions/tests can run them.

import { ConfigError, loadConfig, type Config } from './config.ts';
import { getUser, paymentsDb, rpcClient, userDb, type AuthUser, type PaymentsDb, type UserDb } from './db.ts';
import { bearer, corsHeaders, errorResponse, HttpError, json, readBody } from './http.ts';
import { consoleLog, type Log } from './log.ts';
import { paystackApi, type PaystackApi } from './paystack.ts';
import { timingSafeEqual } from './signature.ts';

export type Ctx = { cfg: Config; db: PaymentsDb; paystack: PaystackApi; log: Log };
export type UserCtx = Ctx & { user: AuthUser; asUser: UserDb; body: Record<string, unknown> };

let cached: Config | null = null;
function config(): Config {
  cached ??= loadConfig((name) => Deno.env.get(name));
  return cached;
}

export function context(fn: string): Ctx {
  const cfg = config();
  return {
    cfg,
    db: paymentsDb(rpcClient({ url: cfg.supabaseUrl, apiKey: cfg.serviceKey })),
    paystack: paystackApi({ secretKey: cfg.paystackSecretKey, baseUrl: cfg.paystackBaseUrl }),
    log: consoleLog(fn),
  };
}

/** A function the signed-in app calls (POST with the user's access token). */
export function serveForUser(fn: string, handler: (ctx: UserCtx) => Promise<unknown>) {
  Deno.serve(async (req) => {
    const log = consoleLog(fn);
    let headers: Record<string, string> = corsHeaders(req.headers.get('origin'), []);
    try {
      const ctx = context(fn);
      headers = corsHeaders(req.headers.get('origin'), ctx.cfg.allowedOrigins);
      if (req.method === 'OPTIONS') return new Response('ok', { headers });
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
      const token = bearer(req);
      const user = token ? await getUser({ url: ctx.cfg.supabaseUrl, anonKey: ctx.cfg.anonKey, token }) : null;
      if (!token || !user) throw new HttpError(401, 'sign_in_required');
      const asUser = userDb(rpcClient({ url: ctx.cfg.supabaseUrl, apiKey: ctx.cfg.anonKey, token }));
      return json(200, await handler({ ...ctx, user, asUser, body: await readBody(req) }), headers);
    } catch (e) {
      if (e instanceof ConfigError) {
        log('error', 'payments are not configured', { message: e.message });
        return json(503, { error: 'payments_not_configured' }, headers);
      }
      return errorResponse(e, headers, (message, fields) => log('error', message, fields));
    }
  });
}

/** A function only Supabase Cron calls: it must send x-worker-secret. */
export function serveForWorker(fn: string, handler: (ctx: Ctx, body: Record<string, unknown>) => Promise<unknown>) {
  Deno.serve(async (req) => {
    const log = consoleLog(fn);
    try {
      const ctx = context(fn);
      const secret = req.headers.get('x-worker-secret') ?? '';
      if (!ctx.cfg.workerSecret) throw new HttpError(503, 'worker_secret_not_set');
      if (req.method !== 'POST' || !timingSafeEqual(secret, ctx.cfg.workerSecret)) throw new HttpError(401, 'unauthorized');
      const body = await req.json().catch(() => ({}));
      return json(200, await handler(ctx, body && typeof body === 'object' ? body : {}));
    } catch (e) {
      if (e instanceof ConfigError) {
        log('error', 'payments are not configured', { message: e.message });
        return json(503, { error: 'payments_not_configured' });
      }
      return errorResponse(e, {}, (message, fields) => log('error', message, fields));
    }
  });
}
