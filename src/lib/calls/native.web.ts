/**
 * The web: the browser has WebRTC itself (livekit-client), so there's no native module to load.
 * Remote sound plays through <audio> elements the LiveKit adapter attaches.
 */

export function nativeLiveKit(): null {
  return null;
}

export async function startAudio(_speaker: boolean) {}

export async function stopAudio() {}

/** Browsers choose the output device themselves. */
export async function routeAudio(_speaker: boolean) {}
