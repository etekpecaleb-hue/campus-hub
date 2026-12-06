/**
 * Trends videos, in two forms:
 *  · mock (the default, and the prototype): a recorded clip plays from the phone that made it.
 *  · stream (EXPO_PUBLIC_VIDEO=stream, live mode): the video-upload-url function asks the video
 *    provider (Mux or Cloudflare Stream, chosen on the server) for a one-time upload address with
 *    its secret key; the phone sends the file straight there, never through our servers. The
 *    provider prepares a light MP4 for Data Saver and a sharper one, and the clip is published
 *    for everyone once they're ready (the provider's webhook, or a status check, does that).
 *
 * No React Native imports: the unit tests run this in plain Node.
 */
import { typeOf } from './rules';
import { jsonOf, sendWithRetry, TransferAborted, type Transport } from './transfer';
import { MediaError, mediaMessage, type LocalFile } from './types';

export type VideoStatus = 'waiting' | 'processing' | 'ready' | 'failed';

export type VideoUpload = {
  id: string;
  status: VideoStatus;
  /** Once published. */
  clipId?: string;
  video?: { low: string; high: string };
  poster?: string;
};

export type VideoMeta = { caption: string; topics?: string[] };
export type VideoOptions = { onProgress?: (fraction: number) => void; signal?: AbortSignal };

export interface VideoProvider {
  readonly mode: 'mock' | 'stream';
  /** Send a recorded clip. Mock: nothing is sent; it plays from this phone. */
  upload(file: LocalFile, meta: VideoMeta, options?: VideoOptions): Promise<VideoUpload>;
  /** How a sent clip is getting on (asking also publishes it once the provider is done). */
  status(id: string): Promise<VideoUpload>;
  /** Checks every few seconds until the clip is published or failed, or `tries` run out. */
  waitUntilReady(id: string, options?: { tries?: number; everyMs?: number }): Promise<VideoUpload>;
}

/** The provider's simple upload takes up to 200 MB (Cloudflare's limit; Mux takes more). */
export const MAX_VIDEO_BYTES = 200 * 1_048_576;

// ── Mock ──────────────────────────────────────────────────────────────────────────────────────
export function createMockVideo(): VideoProvider {
  const local = (uri: string): VideoUpload => ({ id: uri, status: 'ready', video: { low: uri, high: uri } });
  return {
    mode: 'mock',
    upload: async (file, _meta, options) => {
      options?.onProgress?.(1);
      return local(file.uri);
    },
    status: async (id) => local(id),
    waitUntilReady: async (id) => local(id),
  };
}

// ── Stream ────────────────────────────────────────────────────────────────────────────────────
export type StreamVideoDeps = {
  url: string;
  anonKey: string;
  token: () => Promise<string | null>;
  transport: Transport;
  fetch: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

/** What video-upload-url answers to `create`. */
type Created = { id: string; provider: 'mux' | 'cloudflare'; upload: { url: string; method: 'PUT' | 'POST'; field?: string } };

/** The function's refusals, as people should read them. */
const REFUSALS: Record<string, MediaError> = {
  verified_students_and_staff_only: new MediaError('not_allowed', 'Only verified students and staff can post clips.'),
  suspended: new MediaError('not_allowed', 'Your account can’t post right now.'),
  campus_paused: new MediaError('not_allowed', 'Posting is paused on your campus for now.'),
  too_many_uploads: new MediaError('not_allowed', 'You’ve posted a lot of clips this hour. Try again later.'),
  video_not_configured: new MediaError('not_configured', 'Clip uploads aren’t switched on yet.'),
  video_unavailable: new MediaError('failed', 'The video service didn’t answer. Try again in a minute.'),
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createStreamVideo(deps: StreamVideoDeps): VideoProvider {
  const endpoint = `${deps.url.replace(/\/+$/, '')}/functions/v1/video-upload-url`;
  const sleep = deps.sleep ?? wait;

  async function call<T>(body: Record<string, unknown>): Promise<T> {
    const token = await deps.token();
    if (!token) throw new MediaError('sign_in_required', mediaMessage.sign_in_required());
    let res: Response;
    try {
      res = await deps.fetch(endpoint, {
        method: 'POST',
        headers: { apikey: deps.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new MediaError('offline', mediaMessage.offline());
    }
    const data = jsonOf(await res.text());
    if (res.ok && data) return data as T;
    const code = typeof data?.error === 'string' ? data.error : '';
    if (REFUSALS[code]) throw REFUSALS[code];
    if (res.status === 401) throw new MediaError('sign_in_required', mediaMessage.sign_in_required());
    if (res.status === 403) throw new MediaError('not_allowed', mediaMessage.not_allowed());
    throw new MediaError('failed', mediaMessage.failed());
  }

  const status = (id: string) => call<VideoUpload>({ action: 'status', id });

  return {
    mode: 'stream',

    async upload(file, meta, options = {}) {
      // Camera recordings often come without a type or a telling name: the provider checks the file itself.
      const given = typeOf(file);
      if (given && !given.startsWith('video/')) throw new MediaError('wrong_type', 'Only videos can be posted as clips.');
      const type = given ?? 'video/mp4';
      if (file.size && file.size > MAX_VIDEO_BYTES) throw new MediaError('too_big', mediaMessage.too_big(MAX_VIDEO_BYTES));

      const created = await call<Created>({ action: 'create', caption: meta.caption, topics: meta.topics ?? [] });
      const sent = { ...file, type, name: file.name ?? 'clip.mp4' };
      options.onProgress?.(0);
      let res;
      try {
        res = await sendWithRetry(
          deps.transport,
          {
            url: created.upload.url,
            method: created.upload.method,
            headers: {},
            body: created.upload.method === 'PUT' ? { kind: 'raw', file: sent } : { kind: 'form', fields: [], fileField: created.upload.field ?? 'file', file: sent },
            onProgress: (done, total) => options.onProgress?.(total > 0 ? Math.min(0.99, done / total) : 0),
            signal: options.signal,
          },
          { signal: options.signal, sleep },
        );
      } catch (e) {
        if (e instanceof TransferAborted) throw new MediaError('cancelled', mediaMessage.cancelled());
        throw e;
      }
      if (res.status === 0) throw new MediaError('offline', mediaMessage.offline());
      if (res.status === 413) throw new MediaError('too_big', mediaMessage.too_big(MAX_VIDEO_BYTES));
      if (res.status < 200 || res.status >= 300) throw new MediaError('failed', mediaMessage.failed());
      options.onProgress?.(1);
      return { id: created.id, status: 'processing' };
    },

    status,

    async waitUntilReady(id, { tries = 30, everyMs = 6000 } = {}) {
      let last: VideoUpload = { id, status: 'processing' };
      for (let i = 0; i < tries; i++) {
        await sleep(everyMs);
        try {
          last = await status(id);
        } catch (e) {
          // A dropped connection while waiting isn't the clip failing; ask again next time.
          if (!(e instanceof MediaError) || e.code !== 'offline') throw e;
        }
        if (last.status === 'ready' || last.status === 'failed') return last;
      }
      return last;
    },
  };
}
