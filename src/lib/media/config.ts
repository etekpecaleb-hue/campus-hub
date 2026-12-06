/**
 * Media settings, from EXPO_PUBLIC_* variables baked in at build time (see .env.example). All public.
 *
 * Uploads go live with the rest of the backend: when lib/backend is live (Supabase URL and anon key
 * set), files go to Supabase Storage. In mock mode nothing leaves the phone: a picked photo stays a
 * local file and the sample photos stay as they are.
 */
import { backend, isLive } from '../backend/config';

export const isLiveMedia = isLive;

/** The Supabase project (no trailing slash) and its public key. */
export const SUPABASE_URL = backend.url.replace(/\/+$/, '');
export const SUPABASE_ANON_KEY = backend.anonKey;

/** The campus folder this build's uploads go in (the database checks it is the uploader's campus). */
export const CAMPUS_ID = backend.campusId;

/**
 * Supabase image transformations (Pro plan and up): photos are fetched at the size they're shown,
 * and smaller still in Data Saver mode. Set EXPO_PUBLIC_MEDIA_TRANSFORMS=off on the Free plan; photos
 * are then fetched as uploaded (already shrunk on the phone, about 100–400 KB each).
 */
export const IMAGE_TRANSFORMS = (process.env.EXPO_PUBLIC_MEDIA_TRANSFORMS ?? '').trim().toLowerCase() !== 'off';

/**
 * Trends uploads. `mock` (default): a recorded clip plays from the phone that made it, as in the
 * prototype. `stream`: clips go to the video provider through the video-upload-url function (needs
 * live mode, and Mux or Cloudflare Stream set up on the server; see supabase/README.md → Media).
 */
export const VIDEO_MODE: 'mock' | 'stream' = isLive && (process.env.EXPO_PUBLIC_VIDEO ?? '').trim() === 'stream' ? 'stream' : 'mock';
