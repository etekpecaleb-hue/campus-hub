/**
 * The LiveKit adapter for lib/calls/media. livekit-client runs the room on both the web and phones
 * (on phones after the native module's registerGlobals, lib/calls/native). Loaded only when a live
 * call starts, so mock mode, Expo Go and the web bundle's first load never pay for it.
 *
 * Data-light by default: audio first (speech preset, silence not sent), video small (360p, or 180p
 * in Data Saver), adaptive stream (incoming video sized to its tile) and dynacast (nobody sends a
 * quality nobody watches). Data Saver also asks for the lowest incoming quality. When your own
 * connection turns poor, video stops on both sides and the call carries on as sound only.
 *
 * Never recorded: the token grants no recording and nothing here records or uploads.
 */
import type { LocalTrackPublication, Participant, RemoteParticipant, RemoteTrack, RemoteTrackPublication, Room } from 'livekit-client';
import { Platform } from 'react-native';

import type { RoomPass } from './api';
import { MediaError, type MediaEvent, type MediaOptions, type MediaPeer, type MediaRoom } from './media';
import { nativeLiveKit, routeAudio, startAudio, stopAudio } from './native';

type LK = typeof import('livekit-client');

export function createLiveKitRoom(): MediaRoom {
  let lk: LK | null = null;
  let room: Room | null = null;
  let opts: MediaOptions | null = null;
  let weak = false;
  const listeners = new Set<(e: MediaEvent) => void>();
  const audioEls = new Map<string, HTMLMediaElement>();
  const emit = (e: MediaEvent) => listeners.forEach((fn) => fn(e));

  const camPub = (p: Participant) => p.getTrackPublication(lkOrThrow().Track.Source.Camera);
  const micPub = (p: Participant) => p.getTrackPublication(lkOrThrow().Track.Source.Microphone);
  function lkOrThrow(): LK {
    if (!lk) throw new MediaError('calls_unavailable');
    return lk;
  }

  /** Incoming video: lowest quality in Data Saver; off entirely while the network is weak. */
  function tuneIncoming(pub: RemoteTrackPublication) {
    if (pub.kind !== lkOrThrow().Track.Kind.Video) return;
    pub.setEnabled(!weak);
    if (opts?.dataSaver) pub.setVideoQuality(lkOrThrow().VideoQuality.LOW);
  }

  function attachAudio(track: RemoteTrack, participant: RemoteParticipant) {
    if (Platform.OS !== 'web' || track.kind !== lkOrThrow().Track.Kind.Audio) return;
    const el = track.attach();
    el.setAttribute('data-call-audio', participant.identity);
    document.body.appendChild(el);
    audioEls.set(track.sid ?? participant.identity, el);
  }

  function detachAudio(track: RemoteTrack) {
    const key = track.sid ?? '';
    const el = audioEls.get(key);
    if (!el) return;
    track.detach(el);
    el.remove();
    audioEls.delete(key);
  }

  async function goWeak(next: boolean) {
    if (next === weak || !room) return;
    weak = next;
    if (weak && camPub(room.localParticipant)?.isMuted === false) await room.localParticipant.setTrackEnabled(lkOrThrow().Track.Source.Camera, false).catch(() => undefined);
    for (const p of room.remoteParticipants.values()) {
      for (const pub of p.trackPublications.values()) tuneIncoming(pub);
    }
    emit({ type: 'weak', weak });
    emit({ type: 'tracks' });
  }

  return {
    async connect(pass: RoomPass, options: MediaOptions) {
      opts = options;
      if (Platform.OS !== 'web' && !nativeLiveKit()) throw new MediaError('needs_app_build');
      lk = await import('livekit-client');
      const { Room: RoomClass, RoomEvent, VideoPresets, AudioPresets, ConnectionQuality, Track } = lk;
      const preset = options.dataSaver ? VideoPresets.h180 : VideoPresets.h360;
      room = new RoomClass({
        adaptiveStream: { pixelDensity: 'screen' },
        dynacast: true,
        videoCaptureDefaults: { resolution: preset.resolution, facingMode: options.facing === 'front' ? 'user' : 'environment' },
        audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        publishDefaults: {
          videoEncoding: preset.encoding,
          simulcast: !options.dataSaver,
          videoSimulcastLayers: [VideoPresets.h180],
          audioPreset: options.dataSaver ? AudioPresets.telephone : AudioPresets.speech,
          dtx: true,
          red: !options.dataSaver,
        },
      });
      const r = room;
      r.on(RoomEvent.Connected, () => emit({ type: 'connected' }))
        .on(RoomEvent.Reconnecting, () => emit({ type: 'reconnecting' }))
        .on(RoomEvent.Reconnected, () => emit({ type: 'connected' }))
        .on(RoomEvent.Disconnected, () => emit({ type: 'disconnected' }))
        .on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
          tuneIncoming(pub);
          attachAudio(track, participant);
          emit({ type: 'tracks' });
        })
        .on(RoomEvent.TrackUnsubscribed, (track) => {
          detachAudio(track);
          emit({ type: 'tracks' });
        })
        .on(RoomEvent.TrackPublished, (pub) => tuneIncoming(pub))
        .on(RoomEvent.TrackMuted, () => emit({ type: 'tracks' }))
        .on(RoomEvent.TrackUnmuted, () => emit({ type: 'tracks' }))
        .on(RoomEvent.LocalTrackPublished, () => emit({ type: 'tracks' }))
        .on(RoomEvent.LocalTrackUnpublished, () => emit({ type: 'tracks' }))
        .on(RoomEvent.ParticipantConnected, () => emit({ type: 'tracks' }))
        .on(RoomEvent.ParticipantDisconnected, () => emit({ type: 'tracks' }))
        .on(RoomEvent.ActiveSpeakersChanged, () => emit({ type: 'tracks' }))
        .on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
          if (participant !== r.localParticipant) return;
          if (quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost) void goWeak(true);
        });

      await startAudio(options.speaker);
      await r.connect(pass.url, pass.token, { autoSubscribe: true });
      // The microphone (and camera) are asked for only now, when the call is starting or answered.
      try {
        await r.localParticipant.setMicrophoneEnabled(true);
      } catch {
        throw new MediaError('microphone_denied');
      }
      if (options.video && options.camera) await r.localParticipant.setTrackEnabled(Track.Source.Camera, true).catch(() => undefined);
      emit({ type: 'tracks' });
    },
    async setMic(on) {
      await room?.localParticipant.setMicrophoneEnabled(on);
    },
    async setCamera(on) {
      if (!room || !opts?.video) return;
      if (on && weak) await goWeak(false);
      await room.localParticipant.setTrackEnabled(lkOrThrow().Track.Source.Camera, on);
      emit({ type: 'tracks' });
    },
    async setFacing(facing) {
      if (!room || !opts) return;
      opts = { ...opts, facing };
      const pub = camPub(room.localParticipant) as LocalTrackPublication | undefined;
      const track = pub?.videoTrack;
      if (track && 'restartTrack' in track) await (track as { restartTrack: (o: { facingMode: string }) => Promise<void> }).restartTrack({ facingMode: facing === 'front' ? 'user' : 'environment' });
    },
    async setSpeaker(on) {
      await routeAudio(on);
    },
    peers() {
      const out = new Map<string, MediaPeer>();
      if (!room || !lk) return out;
      for (const p of room.remoteParticipants.values()) {
        const cam = camPub(p);
        out.set(p.identity, { video: cam && !cam.isMuted && !weak ? cam.videoTrack : undefined, micOff: micPub(p)?.isMuted ?? true, speaking: p.isSpeaking });
      }
      return out;
    },
    localVideo() {
      if (!room || !lk) return undefined;
      const cam = camPub(room.localParticipant);
      return cam && !cam.isMuted ? cam.videoTrack : undefined;
    },
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async disconnect() {
      for (const el of audioEls.values()) el.remove();
      audioEls.clear();
      const r = room;
      room = null;
      await r?.disconnect().catch(() => undefined);
      await stopAudio();
    },
  };
}
