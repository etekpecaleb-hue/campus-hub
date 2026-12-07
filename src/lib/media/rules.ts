/**
 * What each kind of upload is for, where it's stored and how big it may be. The buckets and their
 * limits are created by supabase/migrations/20261206200001_media_storage.sql; keep the two the same.
 *
 * A stored file is referred to by its **media ref**, `<bucket>/<campus>/<owner>/<file>`, e.g.
 * `avatars/rsu/7f3c…/0b9e….jpg`. That's what goes in `profiles.avatar_url`, `listings.photos`,
 * `products.photos` and post media, and what `Photo` accepts as its `id`. Two columns keep the path
 * inside their own bucket instead (no bucket prefix): `library_docs.file_path` and
 * `student_claims.id_card_path`.
 *
 * No React Native imports: the unit tests run this in plain Node.
 */

export type MediaKind = 'avatar' | 'post' | 'listing' | 'product' | 'library' | 'id-card' | 'chat-photo' | 'chat-file';
export type Bucket = 'avatars' | 'posts' | 'listings' | 'products' | 'library' | 'id-cards' | 'chats';

/** How a photo is shrunk on the phone before it's sent: longest side in pixels, JPEG quality 0–1. */
export type ImageTarget = {
  maxEdge: number;
  quality: number;
  /** Smaller, when the student has Data Saver on. Missing: the same either way. */
  saver?: { maxEdge: number; quality: number };
};

export type KindRule = {
  bucket: Bucket;
  /** Public buckets are served by the CDN to anyone with the link; private ones only by signed links. */
  public: boolean;
  /** The bucket's size limit, in bytes. */
  maxBytes: number;
  /** The types the bucket accepts. Photos are always re-encoded as JPEG first. */
  types: readonly string[];
  /** Set for photos: resized and compressed before upload. Unset for documents (sent as they are). */
  image?: ImageTarget;
  /** Always shown exactly as uploaded: never resized or recompressed for the screen (ID cards must stay readable). */
  asUploaded?: boolean;
  /** Whose folder the file goes in: the uploader's own, or their store's. */
  owner: 'user' | 'store';
  /** Cache-Control max-age for the file, in seconds. Names are never reused, so long is safe. */
  cacheSeconds: number;
  /** How long a signed link lasts (private buckets), in seconds. */
  signedSeconds: number;
};

const PHOTOS = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ...PHOTOS,
] as const;
/** What a chat can carry as a file (documents, sheets, text, zips) or a voice note: 20261207100005_chat_media.sql. */
export const CHAT_FILE_TYPES = [
  ...DOCUMENT_TYPES,
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/mpeg',
  'audio/ogg',
  'audio/webm',
  'audio/3gpp',
  'audio/wav',
] as const;

const MB = 1_048_576;
const YEAR = 31_536_000;

export const MEDIA: Record<MediaKind, KindRule> = {
  // Shown small everywhere: 512 px is sharp at the largest avatar (84 pt on a 3× screen is 252 px).
  avatar: { bucket: 'avatars', public: true, maxBytes: 2 * MB, types: PHOTOS, image: { maxEdge: 512, quality: 0.8 }, owner: 'user', cacheSeconds: YEAR, signedSeconds: 0 },
  product: { bucket: 'products', public: true, maxBytes: 5 * MB, types: PHOTOS, image: { maxEdge: 1600, quality: 0.75 }, owner: 'store', cacheSeconds: YEAR, signedSeconds: 0 },
  post: {
    bucket: 'posts',
    public: false,
    maxBytes: 5 * MB,
    types: PHOTOS,
    image: { maxEdge: 1600, quality: 0.72, saver: { maxEdge: 1080, quality: 0.6 } },
    owner: 'user',
    cacheSeconds: YEAR,
    signedSeconds: 3600,
  },
  listing: {
    bucket: 'listings',
    public: false,
    maxBytes: 5 * MB,
    types: PHOTOS,
    image: { maxEdge: 1600, quality: 0.75, saver: { maxEdge: 1080, quality: 0.62 } },
    owner: 'user',
    cacheSeconds: YEAR,
    signedSeconds: 3600,
  },
  // Sent as picked (the app's limit is the one students already see on the Library tab).
  library: { bucket: 'library', public: false, maxBytes: 25 * MB, types: DOCUMENT_TYPES, owner: 'user', cacheSeconds: 86_400, signedSeconds: 600 },
  // The ICTC must be able to read it, so it's never shrunk further for Data Saver; never cached.
  'id-card': { bucket: 'id-cards', public: false, maxBytes: 5 * MB, types: PHOTOS, image: { maxEdge: 1600, quality: 0.85 }, asUploaded: true, owner: 'user', cacheSeconds: 0, signedSeconds: 300 },
  // Chats (one private bucket; readable by whoever can read the message): photos shrink like posts,
  // files and voice notes go as they are. 50 MB, the chat screen's limit
  // and Supabase Free's cap on any upload.
  'chat-photo': {
    bucket: 'chats',
    public: false,
    maxBytes: 50 * MB,
    types: PHOTOS,
    image: { maxEdge: 1600, quality: 0.72, saver: { maxEdge: 1080, quality: 0.6 } },
    owner: 'user',
    cacheSeconds: YEAR,
    signedSeconds: 3600,
  },
  'chat-file': { bucket: 'chats', public: false, maxBytes: 50 * MB, types: CHAT_FILE_TYPES, owner: 'user', cacheSeconds: 86_400, signedSeconds: 600 },
};

const BUCKETS = new Set<string>(Object.values(MEDIA).map((r) => r.bucket));
const PUBLIC = new Set<string>(Object.values(MEDIA).filter((r) => r.public).map((r) => r.bucket));

export const isPublicBucket = (bucket: Bucket) => PUBLIC.has(bucket);

/** The rules for whatever is stored in this bucket. */
export const ruleFor = (bucket: Bucket): KindRule => Object.values(MEDIA).find((r) => r.bucket === bucket)!;

/** The photo settings for this upload, with Data Saver's smaller size when it's on. */
export function imageTarget(kind: MediaKind, saver: boolean): { maxEdge: number; quality: number } | null {
  const image = MEDIA[kind].image;
  if (!image) return null;
  return saver && image.saver ? image.saver : { maxEdge: image.maxEdge, quality: image.quality };
}

/** The side to resize so the longest one is at most `maxEdge` (null: already small enough, or size unknown). */
export function fitWithin(width: number | undefined, height: number | undefined, maxEdge: number): { width: number } | { height: number } | null {
  if (!width || !height) return null;
  if (Math.max(width, height) <= maxEdge) return null;
  return width >= height ? { width: maxEdge } : { height: maxEdge };
}

// ── Refs and paths ────────────────────────────────────────────────────────────────────────────
export type MediaRef = string;
export type StoredFile = { bucket: Bucket; path: string };

/** `<campus>/<owner>/<id>.<ext>`: the rules in the database read the campus and owner from it. */
export function objectPath(campus: string, owner: string, id: string, ext: string): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '');
  if (!clean(campus) || !clean(owner)) throw new Error('objectPath needs a campus and an owner');
  return `${clean(campus)}/${clean(owner)}/${clean(id)}.${clean(ext) || 'bin'}`;
}

export const toRef = (bucket: Bucket, path: string): MediaRef => `${bucket}/${path}`;

/** A media ref's bucket and path, or null for anything else (sample photo ids, local files, web links). */
export function parseRef(value: string | null | undefined): StoredFile | null {
  if (!value) return null;
  const slash = value.indexOf('/');
  if (slash <= 0) return null;
  const bucket = value.slice(0, slash);
  const path = value.slice(slash + 1);
  if (!BUCKETS.has(bucket) || path.split('/').filter(Boolean).length < 3) return null;
  return { bucket: bucket as Bucket, path };
}

export const isMediaRef = (value: string | null | undefined) => parseRef(value) !== null;

/** A random, unguessable file name (no Math.random unless the platform has no crypto at all). */
export function randomId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  // Chat files and voice notes.
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/3gpp': '3gp',
  'audio/wav': 'wav',
};
const TYPES_BY_EXTENSION: Record<string, string> = {
  ...Object.fromEntries(Object.entries(EXTENSIONS).map(([type, ext]) => [ext, type])),
  jpeg: 'image/jpeg',
  zip: 'application/zip',
  m4a: 'audio/mp4',
  // Trends clips (sent to the video provider, never to Storage). Listed last, so webm and 3gp mean video.
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  webm: 'video/webm',
  '3gp': 'video/3gpp',
};

/** A file's type: what the picker said, or a guess from its name (some Android pickers say nothing). */
export function typeOf(file: { type?: string | null; name?: string | null }): string | undefined {
  const given = file.type?.toLowerCase().split(';')[0].trim();
  if (given && given !== 'application/octet-stream') return given === 'image/jpg' ? 'image/jpeg' : given;
  const ext = file.name?.split('.').pop()?.toLowerCase();
  return ext ? TYPES_BY_EXTENSION[ext] : undefined;
}

export const extensionFor = (type: string, name?: string) => EXTENSIONS[type] ?? name?.split('.').pop()?.toLowerCase() ?? 'bin';
