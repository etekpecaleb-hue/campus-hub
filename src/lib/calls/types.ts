import type { MediaPeer } from './media';

/**
 * Calls: the shapes shared by the mock provider, the live engine and the call screen.
 *
 * No React Native or supabase-js here: the unit tests run this file in plain Node.
 */

export type CallKind = 'voice' | 'video';

/**
 * Where a call stands on screen. The prototype's four phases, plus `connecting` (answered, the
 * audio and video still joining up) and `ended` (live calls close themselves when this arrives).
 */
export type CallPhase = 'calling' | 'ringing' | 'connecting' | 'connected' | 'no-answer' | 'ended';

/** Why a call ended (the database's end_reason). */
export type EndReason = 'completed' | 'missed' | 'cancelled' | 'declined' | 'failed';

/** A person in a live call, as the database shows them: first name and photo, never a number. */
export type CallPerson = {
  id: string;
  name: string;
  photo?: string;
  /** In the call now. */
  here: boolean;
  /** Their app rang (the caller sees "Ringing…"). */
  rang: boolean;
  declined: boolean;
  /** Left after being in it. */
  left: boolean;
};

/** A call as call_json() returns it. */
export type CallRow = {
  id: string;
  kind: CallKind;
  status: 'ringing' | 'active' | 'ended';
  chat_id?: string;
  order_id?: string;
  started_by: string;
  started_at: string;
  ring_until: string;
  answered_at?: string;
  ended_at?: string;
  end_reason?: EndReason;
  room: string;
  title?: string;
  people?: {
    id: string;
    first_name?: string;
    avatar?: string;
    /** Which app rings them: 'runner', or the account they ordered with; absent for chat calls. */
    portal?: 'student' | 'staff' | 'runner';
    rang_at?: string;
    joined_at?: string;
    left_at?: string;
    declined_at?: string;
  }[];
};

/** What the call screen shows, whichever provider runs the call. */
export type SessionState = {
  phase: CallPhase;
  /** Seconds since it connected. */
  seconds: number;
  /** Group calls: how many of the people rung have joined. */
  joined: number;
  /** Live calls: everyone but you (empty in mock mode, which shows the sample people). */
  people: CallPerson[];
  /** Live calls: the database's id, once it exists. */
  callId?: string;
  /** Live calls that ended without being answered: why (declined, missed, couldn't connect). */
  outcome?: EndReason;
  /** A weak network turned video off; the call carries on as sound only. */
  audioOnly: boolean;
  /** Why it couldn't connect, as a code (machine.refusalText says it in words). */
  notice?: string;
  /** Live calls: everyone's camera and mic, by profile id, and your own camera track. */
  media?: { peers: Map<string, MediaPeer>; local?: unknown };
};

export const initialSession: SessionState = { phase: 'calling', seconds: 0, joined: 0, people: [], audioOnly: false };

/** A running call, as the call screen drives it. */
export interface CallSession {
  getState(): SessionState;
  subscribe(listener: (state: SessionState) => void): () => void;
  setMuted(muted: boolean): void;
  /** Turns your camera on or off (video calls). */
  setCamera(on: boolean): void;
  setFacing(facing: 'front' | 'back'): void;
  setSpeaker(on: boolean): void;
  /** Ring again after no answer. */
  retry(): void;
  /** Hang up (or close the screen after no answer). */
  hangUp(): void;
  /** Stops every timer and connection, without telling anyone (the screen went away). */
  dispose(): void;
}
