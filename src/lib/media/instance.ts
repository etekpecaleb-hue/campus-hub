import { trustedNow } from '@/lib/clock';

import { mediaToken } from './auth';
import { CAMPUS_ID, IMAGE_TRANSFORMS, isLiveMedia, SUPABASE_ANON_KEY, SUPABASE_URL, VIDEO_MODE } from './config';
import { prepareImage, xhrTransport } from './device';
import { createLiveMedia, createMockMedia } from './service';
import type { MediaService } from './types';
import { createMockVideo, createStreamVideo, type VideoProvider } from './video';

/** Uploads and links: the prototype's local files in mock mode, Supabase Storage once live. */
export const media: MediaService = isLiveMedia
  ? createLiveMedia({
      url: SUPABASE_URL,
      anonKey: SUPABASE_ANON_KEY,
      campus: CAMPUS_ID,
      transforms: IMAGE_TRANSFORMS,
      token: mediaToken,
      transport: xhrTransport,
      fetch: (input, init) => fetch(input, init),
      prepareImage,
      // Signed links expire by the server's clock; network time keeps a wrong phone clock from using dead ones.
      now: trustedNow,
    })
  : createMockMedia();

/** Trends clips: played from the phone (mock), or sent to the video provider (stream). */
export const video: VideoProvider =
  VIDEO_MODE === 'stream'
    ? createStreamVideo({ url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, token: () => mediaToken('app'), transport: xhrTransport, fetch: (input, init) => fetch(input, init) })
    : createMockVideo();
