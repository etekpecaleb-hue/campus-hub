/**
 * Sending a file somewhere with progress, and trying again when the network drops — campus data
 * comes and goes. The actual sending is a `Transport` (XMLHttpRequest in the app, a fake in the
 * tests), so this file has no platform code.
 */
import type { LocalFile } from './types';

export type UploadBody =
  /** multipart/form-data: text fields first (Supabase reads cacheControl before the file), then the file. */
  | { kind: 'form'; fields: [string, string][]; fileField: string; file: LocalFile }
  /** The file itself as the body (Mux's direct-upload address takes a PUT). */
  | { kind: 'raw'; file: LocalFile };

export type TransportRequest = {
  url: string;
  method: 'POST' | 'PUT';
  headers: Record<string, string>;
  body: UploadBody;
  onProgress?: (sent: number, total: number) => void;
  signal?: AbortSignal;
};

/** status 0 = the request never got an answer (offline, dropped, timed out). */
export type TransportResponse = { status: number; body: string };
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export class TransferAborted extends Error {
  constructor() {
    super('aborted');
    this.name = 'TransferAborted';
  }
}

/** Worth another go: no answer, the server struggling, or told to slow down. */
export const retryable = (status: number) => status === 0 || status === 408 || status === 429 || status >= 500;

export type RetryOptions = { attempts?: number; baseDelayMs?: number; sleep?: (ms: number) => Promise<void>; signal?: AbortSignal };

/**
 * Sends with up to `attempts` tries (1 s, 2 s, 4 s apart by default). Progress restarts from 0 on a
 * retry. The caller decides whether an answer is final (4xx) or worth retrying.
 */
export async function sendWithRetry(transport: Transport, req: TransportRequest, options: RetryOptions = {}): Promise<TransportResponse> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const baseDelay = options.baseDelayMs ?? 1000;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let last: TransportResponse = { status: 0, body: '' };
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (options.signal?.aborted) throw new TransferAborted();
    try {
      last = await transport(req);
    } catch (e) {
      if (e instanceof TransferAborted || options.signal?.aborted) throw new TransferAborted();
      last = { status: 0, body: '' };
    }
    if (!retryable(last.status) || attempt === attempts) return last;
    await sleep(baseDelay * 2 ** (attempt - 1));
  }
  return last;
}

/** Parses a JSON answer, or null. */
export function jsonOf(body: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(body) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
