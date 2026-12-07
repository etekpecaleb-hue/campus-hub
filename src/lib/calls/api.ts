/**
 * The call functions in the database (migrations 20261207600001–2) over plain HTTP (PostgREST),
 * and the call-token edge function, as one signed-in account.
 *
 * No supabase-js here; relative imports only: the unit tests run this file in plain Node.
 */
import type { CallKind, CallRow } from './types';

export class CallError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 0) {
    super(code);
    this.name = 'CallError';
    this.code = code;
    this.status = status;
  }
}

type ApiConfig = {
  url: string;
  anonKey: string;
  fetch: typeof fetch;
  token: () => Promise<string | null>;
};

export type RoomPass = { url: string; token: string; room: string; identity: string; kind: CallKind; expires_at: number };

export function createCallApi(cfg: ApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');

  async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new CallError('not_configured');
    const token = await cfg.token();
    if (!token) throw new CallError('sign_in_required', 401);
    let res: Response;
    try {
      res = await cfg.fetch(`${base}${path}`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new CallError('offline');
    }
    const text = await res.text().catch(() => '');
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const o = data && typeof data === 'object' ? (data as { message?: unknown; error?: unknown }) : {};
      const message = String(o.message ?? o.error ?? '');
      if (res.status === 401) throw new CallError('sign_in_required', 401);
      throw new CallError(/^[a-z_]+$/.test(message) ? message : `failed_${res.status}`, res.status);
    }
    return data as T;
  }

  const rpc = <T>(fn: string, body: Record<string, unknown> = {}) => post<T>(`/rest/v1/rpc/${fn}`, body);

  return {
    start: (input: { id: string; kind: CallKind; chat?: string | null; order?: string | null }) =>
      rpc<CallRow>('start_call', { p_id: input.id, p_kind: input.kind, p_chat: input.chat ?? null, p_order: input.order ?? null }),
    ringing: (call: string) => rpc<null>('call_ringing', { p_call: call }),
    answer: (call: string) => rpc<CallRow>('answer_call', { p_call: call }),
    decline: (call: string) => rpc<null>('decline_call', { p_call: call }),
    end: (call: string) => rpc<CallRow>('end_call', { p_call: call }),
    state: (call: string) => rpc<CallRow | null>('call_state', { p_call: call }),
    ringingNow: () => rpc<CallRow[]>('my_ringing_calls').then((r) => r ?? []),
    setAlerts: (on: boolean) => rpc<boolean>('set_call_alerts', { p_on: on }),
    /** A short-lived pass into the call's room at the provider. */
    roomPass: (call: string) => post<RoomPass>('/functions/v1/call-token', { call_id: call }),
  };
}

export type CallApi = ReturnType<typeof createCallApi>;
