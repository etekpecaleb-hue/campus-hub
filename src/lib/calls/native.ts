/**
 * Phones: LiveKit's native WebRTC (@livekit/react-native). It only exists in a development or
 * store build of the app (the config plugins in app.json add it); Expo Go has no such native code,
 * so it's loaded here, lazily, the first time a live call needs it, and a missing module is
 * reported instead of crashing. Mock mode never loads it.
 */
import { Platform } from 'react-native';

type NativeLiveKit = typeof import('@livekit/react-native');

let loaded: NativeLiveKit | null | undefined;

/** The native module with WebRTC set up (registerGlobals), or null when this build has none. */
export function nativeLiveKit(): NativeLiveKit | null {
  if (loaded !== undefined) return loaded;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const lk = require('@livekit/react-native') as NativeLiveKit;
    lk.registerGlobals();
    loaded = lk;
  } catch {
    loaded = null;
  }
  return loaded;
}

export async function startAudio(speaker: boolean) {
  const lk = nativeLiveKit();
  if (!lk) return;
  await lk.AudioSession.startAudioSession();
  await routeAudio(speaker);
}

export async function stopAudio() {
  await nativeLiveKit()?.AudioSession.stopAudioSession().catch(() => undefined);
}

/** Loudspeaker or the earpiece. */
export async function routeAudio(speaker: boolean) {
  const lk = nativeLiveKit();
  if (!lk) return;
  const output = Platform.OS === 'ios' ? (speaker ? 'force_speaker' : 'default') : speaker ? 'speaker' : 'earpiece';
  await lk.AudioSession.selectAudioOutput(output).catch(() => undefined);
}
