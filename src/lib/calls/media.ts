/**
 * The audio and video of a live call, behind one small interface so the provider can change
 * (LiveKit today, lib/calls/livekit.ts; Agora is the documented alternative, supabase/README.md →
 * Calls). The call engine (lib/calls/live.ts) drives it; the call screen only renders its tracks.
 *
 * Nothing here records, stores or uploads what's said or shown.
 */
import type { RoomPass } from './api';

/** One person's media in the room: their camera track (a provider object the call screen renders), and whether their mic is off. */
export type MediaPeer = { video?: unknown; micOff: boolean; speaking: boolean };

export type MediaEvent =
  | { type: 'connected' }
  | { type: 'reconnecting' }
  | { type: 'disconnected' }
  /** Someone's tracks changed: read them again with peers()/localVideo(). */
  | { type: 'tracks' }
  /** Your connection got too weak for video (or recovered). */
  | { type: 'weak'; weak: boolean };

export type MediaOptions = {
  /** Video call (camera allowed). Voice calls never open the camera. */
  video: boolean;
  /** Start with the camera on. */
  camera: boolean;
  facing: 'front' | 'back';
  /** Data Saver: smaller video, lower-quality incoming video, lighter audio. */
  dataSaver: boolean;
  speaker: boolean;
};

export interface MediaRoom {
  /** Joins the room; asks for the microphone (and camera, for video) only now. */
  connect(pass: RoomPass, opts: MediaOptions): Promise<void>;
  setMic(on: boolean): Promise<void>;
  setCamera(on: boolean): Promise<void>;
  setFacing(facing: 'front' | 'back'): Promise<void>;
  setSpeaker(on: boolean): Promise<void>;
  /** People in the room by profile id (their identity). */
  peers(): Map<string, MediaPeer>;
  localVideo(): unknown;
  on(listener: (event: MediaEvent) => void): () => void;
  disconnect(): Promise<void>;
}

/** Why the media couldn't start, in codes the call screen turns into words (machine.refusalText). */
export class MediaError extends Error {
  code: 'needs_app_build' | 'microphone_denied' | 'calls_unavailable';
  constructor(code: MediaError['code']) {
    super(code);
    this.name = 'MediaError';
    this.code = code;
  }
}
