import type { Portal } from '../backend/portals';
import type { Bucket, MediaKind, MediaRef } from './rules';

/**
 * A file picked on this device: a photo from the camera or gallery, or a document. On the web the
 * picker also hands over the File itself (`blob`); phones only have the local `uri`.
 */
export type LocalFile = {
  uri: string;
  name?: string;
  type?: string;
  /** Bytes, when the picker knows. */
  size?: number;
  width?: number;
  height?: number;
  blob?: Blob;
};

/**
 * Which signed-in account an upload acts for. `app` is whoever the shared student/staff app is
 * showing (`session.as`); stores, runners and the offices use their own portal's sign-in.
 */
export type MediaAs = 'app' | Portal;

export type UploadOptions = {
  as?: MediaAs;
  /** Product photos: the store's database id (its folder). */
  storeId?: string;
  /** Data Saver: photos are sent smaller (never ID cards). */
  saver?: boolean;
  /** 0 → 1 while the file is sent. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
};

export type Uploaded = {
  /** What to keep: the media ref (live), or the local file's uri (mock). Works as a Photo id either way. */
  ref: MediaRef;
  /** Live only: where it is stored. `path` is what library_docs.file_path and student_claims.id_card_path keep. */
  bucket?: Bucket;
  path?: string;
  /** Bytes sent and the stored type, when known. */
  bytes?: number;
  contentType?: string;
};

export type LinkOptions = {
  as?: MediaAs;
  /** Photos: the size they're shown at, in points; the link asks for that size (2× unless Data Saver). */
  width?: number;
  height?: number;
  saver?: boolean;
  /** Ask the browser to download it, under this name (library files). */
  download?: string;
};

/** A library document sent for review (the row the reviewers see). */
export type LibrarySubmission = {
  path: string;
  title: string;
  courseCode: string;
  type: string;
  level: string;
  uploaderRole: 'Student' | 'Lecturer' | 'Class Rep' | 'Library';
  sizeBytes?: number;
  pages?: number;
};

export interface MediaService {
  readonly live: boolean;
  /** Send a picked file where `kind` belongs. Mock: nothing is sent; the local file is the ref. */
  upload(kind: MediaKind, file: LocalFile, options?: UploadOptions): Promise<Uploaded>;
  /**
   * A link to show or download a stored file: a sized CDN address for public photos, a short-lived
   * signed link (cached until shortly before it expires) for private files. Anything that isn't a
   * media ref (sample photo ids, local files) comes back as it is.
   */
  link(ref: MediaRef, options?: LinkOptions): Promise<string>;
  /**
   * The same link without waiting, when it's known: public photos, anything that isn't a media ref,
   * and private files whose signed link is still cached. Undefined: call `link` (and `subscribe`).
   */
  peek(ref: MediaRef, options?: LinkOptions): string | undefined;
  /** Called whenever a signed link arrives, so screens showing private photos can repaint. */
  subscribe(listener: () => void): () => void;
  /** Remove a stored file you may remove (a replaced avatar). Never throws. */
  remove(ref: MediaRef, as?: MediaAs): Promise<void>;
  /** Live: point your profile at a new photo (`profiles.avatar_url`). Mock: nothing to do. */
  setAvatar(ref: MediaRef | null, as?: MediaAs): Promise<void>;
  /** Live: create the library document reviewers will check (status 'review'). Mock: nothing to do. */
  submitLibraryDoc(doc: LibrarySubmission, as?: MediaAs): Promise<{ id: string } | null>;
}

export type MediaErrorCode = 'sign_in_required' | 'too_big' | 'wrong_type' | 'not_allowed' | 'offline' | 'not_configured' | 'cancelled' | 'failed';

export class MediaError extends Error {
  code: MediaErrorCode;
  constructor(code: MediaErrorCode, message: string) {
    super(message);
    this.name = 'MediaError';
    this.code = code;
  }
}

const mb = (bytes: number) => `${Math.round(bytes / 1_048_576)} MB`;

/** What the app shows for each failure. */
export const mediaMessage = {
  sign_in_required: () => 'Sign in again to upload.',
  too_big: (max: number) => `That file is over ${mb(max)}. Pick a smaller one.`,
  wrong_type: (photo: boolean) => (photo ? 'That photo can’t be used. Try a JPEG or PNG.' : 'That kind of file can’t be uploaded here. Try a PDF, Word or PowerPoint file.'),
  not_allowed: () => 'You can’t upload this from this account.',
  offline: () => 'No connection. Try again when you’re back online.',
  not_configured: () => 'Uploads aren’t set up on this build.',
  cancelled: () => 'Upload cancelled.',
  failed: () => 'The upload didn’t go through. Try again.',
};

export const messageOf = (e: unknown) => (e instanceof MediaError ? e.message : mediaMessage.failed());
