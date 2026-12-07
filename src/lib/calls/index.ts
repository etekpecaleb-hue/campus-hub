/**
 * Voice and video calls: one-to-one and group calls from chats, and in-app calls between a
 * student and the runner carrying their order (first name and photo only, never a phone number).
 *
 * Mock mode is the prototype: store/calls and the call screen's fake ringing and stand-in feeds
 * (lib/calls/mock). Live mode: the database decides who may call and records every call
 * (supabase/README.md → "Calls"); the audio and video go over WebRTC through a provider adapter
 * (lib/calls/media, LiveKit in lib/calls/livekit), and rings arrive on your call inbox
 * (lib/calls/sync, started by useCallSync in the root layout). Never recorded.
 */
export { setCallAuth, type CallAuth, type CallSide } from './auth';
export { CallError } from './api';
export { MAX_TILES, refusalText, statusLine } from './machine';
export { createMockSession } from './mock';
export { acceptCall, declineCall, liveSession, setCallAlerts, startCallSync } from './sync';
export type { CallPerson, CallPhase, CallSession, SessionState } from './types';
