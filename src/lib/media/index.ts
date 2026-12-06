/**
 * Campus Hub's media: photos, documents and ID cards in Supabase Storage, Trends videos at the
 * video provider. Screens use this module only (never supabase-js or lib/backend/client).
 *
 *   media.upload(kind, file)   send a picked file (mock: keeps the local file, as the prototype does)
 *   media.link(ref)            a sized CDN address or a short-lived signed link
 *   usePhotoSource / Photo     what `Photo` shows for a sample id, a local file or a media ref
 *   video.upload(file, meta)   a Trends clip (mock: plays from this phone)
 *
 * Buckets, size limits and who may read what: rules.ts and
 * supabase/migrations/20261206200001_media_storage.sql (see supabase/README.md → Media and storage).
 */
export { setMediaAuth } from './auth';
export { IMAGE_TRANSFORMS, isLiveMedia, VIDEO_MODE } from './config';
export { fromDocument, fromPicker } from './device';
export { uploadError, uploadLabel, usePhotoSource, useMediaLink, useUpload, type PhotoSource } from './hooks';
export { media, video } from './instance';
export { isMediaRef, MEDIA, parseRef, toRef, type Bucket, type MediaKind, type MediaRef } from './rules';
export { MediaError, mediaMessage, messageOf, type LibrarySubmission, type LocalFile, type MediaAs, type MediaService, type Uploaded } from './types';
export { MAX_VIDEO_BYTES, type VideoProvider, type VideoUpload } from './video';
