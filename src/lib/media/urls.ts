/**
 * Addresses for stored files. Photos follow the same sizing rules as the sample photos
 * (data/photos.ts → photoUrl): ask for the size it's shown at, twice that for sharp screens unless
 * Data Saver is on, and a lower quality in Data Saver.
 */
import type { StoredFile } from './rules';

export type Transform = { width: number; height?: number; resize: 'cover'; quality: number };

/** Supabase's limits for image transformations: up to 2500 px a side, quality 20–100. */
const MAX_SIDE = 2500;
const clampSide = (n: number) => Math.min(MAX_SIDE, Math.max(1, Math.round(n)));

export function sizeFor(opts: { width?: number; height?: number; saver?: boolean }): Transform | undefined {
  if (!opts.width) return undefined;
  const scale = opts.saver ? 1 : 2;
  return {
    width: clampSide(opts.width * scale),
    height: opts.height ? clampSide(opts.height * scale) : undefined,
    resize: 'cover',
    quality: opts.saver ? 35 : 65,
  };
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/** A public bucket's file: through the image service at the size asked for, or as stored. */
export function publicUrl(base: string, file: StoredFile, size?: Transform, transforms = true): string {
  const path = `${file.bucket}/${encodePath(file.path)}`;
  if (!size || !transforms) return `${base}/storage/v1/object/public/${path}`;
  const q = new URLSearchParams({ width: String(size.width), resize: size.resize, quality: String(size.quality) });
  if (size.height) q.set('height', String(size.height));
  return `${base}/storage/v1/render/image/public/${path}?${q.toString()}`;
}

/** Where to ask for a signed link (POST). */
export const signEndpoint = (base: string, file: StoredFile) => `${base}/storage/v1/object/sign/${file.bucket}/${encodePath(file.path)}`;

/** Where a file is uploaded (POST) or deleted (DELETE). */
export const objectEndpoint = (base: string, file: StoredFile) => `${base}/storage/v1/object/${file.bucket}/${encodePath(file.path)}`;

/** One signed link per file, size and download name. */
export function linkKey(file: StoredFile, size?: Transform, download?: string) {
  return `${file.bucket}/${file.path}|${size ? `${size.width}x${size.height ?? ''}q${size.quality}` : 'original'}${download ? `|${download}` : ''}`;
}
