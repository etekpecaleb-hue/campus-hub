import { useEffect, useState, useSyncExternalStore } from 'react';

import { photoUrl } from '@/data/photos';

import { media } from './instance';
import { isPublicBucket, parseRef, type MediaKind } from './rules';
import { MediaError, mediaMessage, type LinkOptions, type LocalFile, type MediaAs, type Uploaded, type UploadOptions } from './types';

/**
 * A link to a stored file, for showing it: at once when it's known (public photos, cached signed
 * links), otherwise undefined until the signed link arrives. Anything that isn't a media ref comes
 * back as it is. A file you may not see stays undefined (show the fallback).
 */
export function useMediaLink(ref: string | undefined, options: LinkOptions = {}): string | undefined {
  const { width, height, saver, download, as } = options;
  const peek = () => (ref ? media.peek(ref, { width, height, saver, download, as }) : undefined);
  const url = useSyncExternalStore(media.subscribe, peek, peek);
  useEffect(() => {
    if (!ref || url !== undefined) return;
    media.link(ref, { width, height, saver, download, as }).catch(() => {
      // Not allowed or offline: the photo keeps its fallback.
    });
  }, [ref, url, width, height, saver, download, as]);
  return url;
}

export type PhotoSource = { uri?: string; cacheKey?: string };

/**
 * What a photo shows for `id`: sample photos and local files exactly as before (data/photos →
 * photoUrl); stored files at the size they're shown, through the CDN or a signed link. Private
 * photos get a `cacheKey`, so a renewed link doesn't download the same picture again.
 */
export function usePhotoSource(id: string | undefined, opts: { width: number; height?: number; faces?: boolean; saver?: boolean; as?: MediaAs }): PhotoSource {
  const stored = media.live ? parseRef(id) : null;
  const uri = useMediaLink(stored ? id : undefined, { width: opts.width, height: opts.height, saver: opts.saver, as: opts.as });
  if (!id) return {};
  if (!stored) return { uri: photoUrl(id, { width: opts.width, height: opts.height, faces: opts.faces, saver: opts.saver }) };
  return { uri, cacheKey: isPublicBucket(stored.bucket) ? undefined : `${id}@${opts.width}x${opts.height ?? ''}${opts.saver ? 's' : ''}` };
}

/** Uploading with progress: `progress` is 0 → 1 while a file is sent, null otherwise. */
export function useUpload() {
  const [progress, setProgress] = useState<number | null>(null);
  const upload = async (kind: MediaKind, file: LocalFile, options: Omit<UploadOptions, 'onProgress'> = {}): Promise<Uploaded> => {
    setProgress(0);
    try {
      return await media.upload(kind, file, { ...options, onProgress: setProgress });
    } finally {
      setProgress(null);
    }
  };
  return { upload, progress, uploading: progress !== null };
}

/** "Uploading 42%" for a button while a file is sent. */
export const uploadLabel = (progress: number | null, idle: string) => (progress === null ? idle : `Uploading ${Math.round(progress * 100)}%`);

/** The message to show for a failed upload or link. */
export const uploadError = (e: unknown) => (e instanceof MediaError ? e.message : mediaMessage.failed());
