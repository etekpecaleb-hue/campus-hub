/**
 * The device's side of uploads (live mode): picker results as files, shrinking photos, and sending
 * bytes with progress.
 *
 * expo-image-manipulator is loaded on first use, inside `prepareImage`: mock mode never needs it, and
 * a phone build made before it was added keeps working until it uploads (live builds need a rebuild).
 */
import type { DocumentPickerAsset } from 'expo-document-picker';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Platform } from 'react-native';

import { fitWithin } from './rules';
import { TransferAborted, type Transport, type UploadBody } from './transfer';
import type { LocalFile } from './types';

/** A photo or video from expo-image-picker. */
export function fromPicker(asset: ImagePickerAsset): LocalFile {
  return {
    uri: asset.uri,
    name: asset.fileName ?? undefined,
    type: asset.mimeType ?? undefined,
    size: asset.fileSize ?? undefined,
    width: asset.width || undefined,
    height: asset.height || undefined,
    blob: asset.file,
  };
}

/** A document from expo-document-picker. */
export function fromDocument(asset: DocumentPickerAsset): LocalFile {
  return { uri: asset.uri, name: asset.name, type: asset.mimeType ?? undefined, size: asset.size ?? undefined, blob: asset.file };
}

/** The file's bytes (web, and raw uploads on phones). */
async function blobOf(file: LocalFile): Promise<Blob> {
  return file.blob ?? (await (await fetch(file.uri)).blob());
}

/**
 * Shrinks a photo so its longest side is at most `maxEdge` (never enlarges it), and saves it as
 * JPEG at `quality`. Re-encoding also leaves behind the location and camera details phones hide
 * inside photos. The size is measured on the decoded photo: camera captures don't report one.
 */
export async function prepareImage(file: LocalFile, maxEdge: number, quality: number): Promise<LocalFile> {
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const original = await ImageManipulator.manipulate(file.uri).renderAsync();
  const fit = fitWithin(original.width, original.height, maxEdge);
  const image = fit ? await ImageManipulator.manipulate(original).resize(fit).renderAsync() : original;
  const saved = await image.saveAsync({ compress: quality, format: SaveFormat.JPEG });
  const out: LocalFile = { uri: saved.uri, width: saved.width, height: saved.height, type: 'image/jpeg', name: file.name };
  if (Platform.OS !== 'web') return out;
  const blob = await blobOf(out);
  return { ...out, blob, size: blob.size };
}

/** Long enough for a 25 MB document on a slow campus connection; a stalled upload still ends. */
const TIMEOUT_MS = 10 * 60_000;

async function bodyFor(body: UploadBody): Promise<{ data: XMLHttpRequestBodyInit; contentType?: string }> {
  const { file } = body;
  if (body.kind === 'raw') {
    const blob = await blobOf(file);
    return { data: blob, contentType: file.type || blob.type || undefined };
  }
  const form = new FormData();
  for (const [key, value] of body.fields) form.append(key, value);
  if (Platform.OS === 'web') {
    form.append(body.fileField, await blobOf(file), file.name ?? 'upload');
  } else {
    // React Native reads the file from its uri while sending, without loading it into memory.
    form.append(body.fileField, { uri: file.uri, name: file.name ?? 'upload', type: file.type ?? 'application/octet-stream' } as unknown as Blob);
  }
  return { data: form };
}

/** XMLHttpRequest, because fetch can't report upload progress. Status 0 when there's no answer. */
export const xhrTransport: Transport = async (req) => {
  if (req.signal?.aborted) throw new TransferAborted();
  const { data, contentType } = await bodyFor(req.body);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const stop = () => xhr.abort();
    const finish = (settle: () => void) => {
      req.signal?.removeEventListener('abort', stop);
      settle();
    };
    xhr.open(req.method, req.url);
    for (const [key, value] of Object.entries(req.headers)) xhr.setRequestHeader(key, value);
    if (contentType) xhr.setRequestHeader('Content-Type', contentType);
    xhr.timeout = TIMEOUT_MS;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) req.onProgress?.(e.loaded, e.total);
    };
    xhr.onload = () => finish(() => resolve({ status: xhr.status, body: typeof xhr.responseText === 'string' ? xhr.responseText : '' }));
    xhr.onerror = () => finish(() => resolve({ status: 0, body: '' }));
    xhr.ontimeout = () => finish(() => resolve({ status: 0, body: '' }));
    xhr.onabort = () => finish(() => reject(new TransferAborted()));
    req.signal?.addEventListener('abort', stop);
    xhr.send(data);
  });
};
