/**
 * Which campus map to draw. The GL map (MapLibre: maplibre-gl on the web, MapLibre Native in a
 * development or store build) needs WebGL or the native module; Expo Go has no MapLibre, so it keeps
 * the drawn map, as do thumbnails (chat cards) and any map whose GL start failed.
 */
export type MapRenderer = 'gl' | 'drawn';

export type RendererEnv = {
  platform: 'web' | 'ios' | 'android' | (string & {});
  /** Running inside Expo Go (expo-constants' executionEnvironment is `storeClient`). */
  expoGo: boolean;
  /** The browser can make a WebGL context. */
  webgl: boolean;
  /** Pan and zoom; thumbnails aren't. */
  interactive: boolean;
  /** The GL map tried and failed (no context left, files missing): don't try again. */
  failed: boolean;
};

export function chooseRenderer({ platform, expoGo, webgl, interactive, failed }: RendererEnv): MapRenderer {
  if (!interactive || failed) return 'drawn';
  if (platform === 'web') return webgl ? 'gl' : 'drawn';
  if (platform !== 'ios' && platform !== 'android') return 'drawn';
  return expoGo ? 'drawn' : 'gl';
}
