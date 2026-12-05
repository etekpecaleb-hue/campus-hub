/**
 * The media service, in its two forms:
 *  · mock (the prototype): nothing leaves the phone. A picked photo's local uri is its ref.
 *  · live: photos are shrunk and re-encoded as JPEG on the phone (which also drops the location
 *    data cameras hide in photos), then sent to Supabase Storage with progress and retries; private
 *    files are read through signed links, cached until shortly before they expire.
 *
 * Everything platform-specific comes in through `deps` (the uploader, the image shrinker, fetch),
 * so the unit tests run this file in plain Node.
 */
import { userIdOf } from './auth';
import { createLinkCache, type LinkCache } from './links';
import { extensionFor, imageTarget, MEDIA, objectPath, parseRef, randomId, ruleFor, toRef, typeOf, type KindRule, type MediaKind, type MediaRef, type StoredFile } from './rules';
import { jsonOf, sendWithRetry, TransferAborted, type Transport, type TransportResponse } from './transfer';
import { MediaError, mediaMessage, type LibrarySubmission, type LinkOptions, type LocalFile, type MediaAs, type MediaService, type Uploaded, type UploadOptions } from './types';
import { linkKey, objectEndpoint, publicUrl, signEndpoint, sizeFor, type Transform } from './urls';

// ── Mock ──────────────────────────────────────────────────────────────────────────────────────
export function createMockMedia(): MediaService {
  return {
    live: false,
    upload: async (_kind, file, options) => {
      options?.onProgress?.(1);
      return { ref: file.uri, bytes: file.size, contentType: file.type };
    },
    link: async (ref) => ref,
    peek: (ref) => ref,
    subscribe: () => () => {},
    remove: async () => {},
    setAvatar: async () => {},
    submitLibraryDoc: async () => null,
  };
}

// ── Live ──────────────────────────────────────────────────────────────────────────────────────
export type LiveMediaDeps = {
  url: string;
  anonKey: string;
  /** The campus folder uploads go in. */
  campus: string;
  /** Supabase image transformations are on (Pro plan). */
  transforms: boolean;
  token: (as: MediaAs) => Promise<string | null>;
  transport: Transport;
  fetch: typeof fetch;
  /** Shrink so the longest side is at most `maxEdge` (never enlarge) and save as JPEG at `quality`. */
  prepareImage: (file: LocalFile, maxEdge: number, quality: number) => Promise<LocalFile>;
  now: () => number;
  sleep?: (ms: number) => Promise<void>;
  links?: LinkCache;
};

/** Storage answers errors as `{ statusCode: '403', error, message }`, sometimes with HTTP 400. */
function failureOf(res: TransportResponse, kind: MediaKind): MediaError {
  const body = jsonOf(res.body);
  const code = String(body?.statusCode ?? res.status);
  const text = `${String(body?.error ?? '')} ${String(body?.message ?? '')}`.toLowerCase();
  const rule = MEDIA[kind];
  if (res.status === 0) return new MediaError('offline', mediaMessage.offline());
  if (code === '401' || res.status === 401 || text.includes('jwt')) return new MediaError('sign_in_required', mediaMessage.sign_in_required());
  if (code === '413' || res.status === 413 || text.includes('too large') || text.includes('maximum allowed size')) return new MediaError('too_big', mediaMessage.too_big(rule.maxBytes));
  if (code === '415' || res.status === 415 || text.includes('mime')) return new MediaError('wrong_type', mediaMessage.wrong_type(!!rule.image));
  if (code === '403' || res.status === 403 || text.includes('row-level security') || text.includes('unauthorized')) return new MediaError('not_allowed', mediaMessage.not_allowed());
  return new MediaError('failed', mediaMessage.failed());
}

const ok = (status: number) => status >= 200 && status < 300;
/** A retry whose first try had in fact landed: the name is this upload's own, so it's the same file. */
const alreadyThere = (res: TransportResponse) => res.status === 409 || String(jsonOf(res.body)?.statusCode ?? '') === '409';

/** Where a ref is shown from: a public address, or a signed link (cached under `key`). */
type Location = { kind: 'public'; url: string } | { kind: 'signed'; stored: StoredFile; rule: KindRule; transform?: Transform; key: string };

export function createLiveMedia(deps: LiveMediaDeps): MediaService {
  const links = deps.links ?? createLinkCache({ now: deps.now });
  const base = deps.url.replace(/\/+$/, '');

  function locate(ref: MediaRef, options: LinkOptions): Location | null {
    const stored = parseRef(ref);
    if (!stored) return null;
    const rule = ruleFor(stored.bucket);
    const size = rule.image && !rule.asUploaded ? sizeFor(options) : undefined;
    if (rule.public) return { kind: 'public', url: publicUrl(base, stored, size, deps.transforms) };
    const transform = deps.transforms ? size : undefined;
    return { kind: 'signed', stored, rule, transform, key: linkKey(stored, transform, options.download) };
  }

  async function tokenFor(as: MediaAs) {
    const token = await deps.token(as);
    if (!token) throw new MediaError('sign_in_required', mediaMessage.sign_in_required());
    return token;
  }
  const headers = (token: string) => ({ apikey: deps.anonKey, Authorization: `Bearer ${token}` });

  /** A JSON call to Supabase (signed links, deletes, the two rows media writes). One retry when offline. */
  async function call(url: string, init: { method: string; token: string; body?: unknown; prefer?: string }): Promise<{ status: number; data: unknown }> {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await deps.fetch(url, {
          method: init.method,
          headers: {
            ...headers(init.token),
            ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(init.prefer ? { Prefer: init.prefer } : {}),
          },
          body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        });
        const text = await res.text();
        let data: unknown = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = text;
        }
        return { status: res.status, data };
      } catch {
        if (attempt >= 2) return { status: 0, data: null };
        await (deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(800);
      }
    }
  }

  return {
    live: true,

    async upload(kind, file, options: UploadOptions = {}): Promise<Uploaded> {
      const rule = MEDIA[kind];
      const as = options.as ?? (rule.owner === 'store' ? 'vendor' : 'app');
      const token = await tokenFor(as);
      const owner = rule.owner === 'store' ? options.storeId : userIdOf(token);
      if (!owner) throw new MediaError(rule.owner === 'store' ? 'not_allowed' : 'sign_in_required', rule.owner === 'store' ? 'Sign in to your store again to add photos.' : mediaMessage.sign_in_required());

      // Photos: shrink and re-encode as JPEG. Documents: as picked, if the bucket takes the type.
      let ready: LocalFile;
      let type: string;
      const target = imageTarget(kind, !!options.saver);
      if (target) {
        try {
          ready = await deps.prepareImage(file, target.maxEdge, target.quality);
        } catch {
          throw new MediaError('wrong_type', mediaMessage.wrong_type(true));
        }
        type = 'image/jpeg';
      } else {
        const picked = typeOf(file);
        if (!picked || !rule.types.includes(picked)) throw new MediaError('wrong_type', mediaMessage.wrong_type(false));
        ready = file;
        type = picked;
      }
      const bytes = ready.size ?? (target ? undefined : file.size);
      if (bytes !== undefined && bytes > rule.maxBytes) throw new MediaError('too_big', mediaMessage.too_big(rule.maxBytes));

      const id = randomId();
      const ext = extensionFor(type, file.name);
      const stored = { bucket: rule.bucket, path: objectPath(deps.campus, owner, id, ext) };
      options.onProgress?.(0);
      let res: TransportResponse;
      try {
        res = await sendWithRetry(
          deps.transport,
          {
            url: objectEndpoint(base, stored),
            method: 'POST',
            headers: { ...headers(token), 'x-upsert': 'false' },
            body: { kind: 'form', fields: [['cacheControl', String(rule.cacheSeconds)]], fileField: 'file', file: { ...ready, type, name: `${id}.${ext}` } },
            onProgress: (sent, total) => options.onProgress?.(total > 0 ? Math.min(0.99, sent / total) : 0),
            signal: options.signal,
          },
          { signal: options.signal, sleep: deps.sleep },
        );
      } catch (e) {
        if (e instanceof TransferAborted) throw new MediaError('cancelled', mediaMessage.cancelled());
        throw e;
      }
      if (!ok(res.status) && !alreadyThere(res)) throw failureOf(res, kind);
      options.onProgress?.(1);
      return { ref: toRef(stored.bucket, stored.path), bucket: stored.bucket, path: stored.path, bytes, contentType: type };
    },

    async link(ref, options: LinkOptions = {}) {
      const where = locate(ref, options);
      if (!where) return ref;
      if (where.kind === 'public') return where.url;
      const { stored, rule, transform } = where;
      return links.get(where.key, async () => {
        const token = await tokenFor(options.as ?? 'app');
        const expiresIn = rule.signedSeconds;
        const res = await call(signEndpoint(base, stored), { method: 'POST', token, body: transform ? { expiresIn, transform } : { expiresIn } });
        const data = res.data as { signedURL?: string; signedUrl?: string } | null;
        const signed = data?.signedURL ?? data?.signedUrl;
        if (!ok(res.status) || !signed) {
          if (res.status === 0) throw new MediaError('offline', mediaMessage.offline());
          if (res.status === 401) throw new MediaError('sign_in_required', mediaMessage.sign_in_required());
          throw new MediaError('not_allowed', 'That file isn’t available to you.');
        }
        // Storage answers with a path under /storage/v1 (/object/sign/… or /render/image/sign/…).
        const url = `${base}/storage/v1${signed.startsWith('/') ? '' : '/'}${signed}`;
        const download = options.download ? `${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(options.download)}` : '';
        return { url: url + download, expiresAt: deps.now() + expiresIn * 1000 };
      });
    },

    peek(ref, options: LinkOptions = {}) {
      const where = locate(ref, options);
      if (!where) return ref;
      return where.kind === 'public' ? where.url : links.peek(where.key);
    },

    subscribe: (listener) => links.subscribe(listener),

    async remove(ref, as = 'app') {
      const stored = parseRef(ref);
      if (!stored) return;
      try {
        const token = await deps.token(as);
        if (token) await call(objectEndpoint(base, stored), { method: 'DELETE', token });
      } catch {
        // Best effort: a file left behind costs a few kilobytes; the team can clean up.
      }
    },

    async setAvatar(ref, as = 'app') {
      const token = await tokenFor(as);
      const me = userIdOf(token);
      if (!me) throw new MediaError('sign_in_required', mediaMessage.sign_in_required());
      const res = await call(`${base}/rest/v1/profiles?id=eq.${encodeURIComponent(me)}`, { method: 'PATCH', token, body: { avatar_url: ref }, prefer: 'return=minimal' });
      if (res.status === 0) throw new MediaError('offline', mediaMessage.offline());
      if (!ok(res.status)) throw new MediaError('failed', 'Your new photo was uploaded but couldn’t be saved to your profile. Try again.');
    },

    async submitLibraryDoc(doc: LibrarySubmission, as = 'app') {
      const token = await tokenFor(as);
      const me = userIdOf(token);
      if (!me) throw new MediaError('sign_in_required', mediaMessage.sign_in_required());
      const res = await call(`${base}/rest/v1/library_docs?select=id`, {
        method: 'POST',
        token,
        prefer: 'return=representation',
        body: {
          campus_id: deps.campus,
          title: doc.title,
          course_code: doc.courseCode,
          type: doc.type,
          level: doc.level,
          uploader_id: me,
          uploader_role: doc.uploaderRole,
          file_path: doc.path,
          size_bytes: doc.sizeBytes ?? null,
          pages: doc.pages ?? null,
        },
      });
      if (res.status === 0) throw new MediaError('offline', mediaMessage.offline());
      const row = Array.isArray(res.data) ? (res.data[0] as { id?: string } | undefined) : undefined;
      if (!ok(res.status) || !row?.id) throw new MediaError('failed', 'Your file was uploaded but couldn’t be sent for review. Try again.');
      return { id: row.id };
    },
  };
}
