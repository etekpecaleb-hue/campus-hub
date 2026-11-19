import { Platform } from 'react-native';

/**
 * expo-video's web player doesn't catch play()'s promise, so a video removed (a clip scrolled away, a
 * call tile closed) before it starts logs "play() request was interrupted". That's expected in feeds
 * and calls, so keep it out of the error log. Import this module once wherever videos play.
 */
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (e) => {
    const reason: unknown = e.reason;
    if (reason instanceof DOMException && reason.name === 'AbortError' && reason.message.includes('play()')) e.preventDefault();
  });
}

export {};
