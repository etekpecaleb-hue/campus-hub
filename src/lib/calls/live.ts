/**
 * Live calls: one call's session (starting or answering it, the server's events, the audio and
 * video) and the inbox that rings you. Every change goes through the database's call functions
 * (lib/calls/api); the provider's room is entered with a short-lived pass from call-token.
 *
 *  · Starting: start_call rings the others (push and their call inbox), then you join the room
 *    and wait. Nobody answering by the ring time ends it as a missed call (the server logs it in
 *    the chat and alerts them).
 *  · Answering: answer_call, then the room. Declining: decline_call.
 *  · Events on the private channel `call:<id>` (ringing, answered, joined, left, declined, ended)
 *    move the screen along; a slow poll of call_state covers a channel that drops.
 *
 * Kept free of screens and stores: lib/calls/sync wires it to the session and the call store.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import { createChannels, type Channels } from '@/lib/chat/realtime';
import { uuid } from '@/lib/chat/rows';

import { CallError, type CallApi } from './api';
import { reduce, type LiveEvent } from './machine';
import { MediaError, type MediaRoom } from './media';
import { initialSession, type CallKind, type CallRow, type CallSession, type EndReason, type SessionState } from './types';

export type LiveCallTarget = { kind: CallKind; chat?: string; order?: string };

export type LiveSessionDeps = {
  api: CallApi;
  me: string;
  /** Live channels for this account. */
  channels: Channels;
  media: () => MediaRoom;
  dataSaver: () => boolean;
  speaker: boolean;
  camera: boolean;
  facing: 'front' | 'back';
  now?: () => number;
};

const ENDINGS = new Set<EndReason>(['completed', 'missed', 'cancelled', 'declined', 'failed']);

/** A live call: starting one (`target`) or answering one that rang (`answer`). */
export function createLiveSession(how: { target: LiveCallTarget } | { answer: string; kind: CallKind }, deps: LiveSessionDeps): CallSession {
  const kind = 'target' in how ? how.target.kind : how.kind;
  let state: SessionState = { ...initialSession };
  const listeners = new Set<(s: SessionState) => void>();
  let callId: string | null = null;
  let media: MediaRoom | null = null;
  let mediaUp = false;
  let stopped = false;
  let timers: ReturnType<typeof setTimeout>[] = [];
  let tick: ReturnType<typeof setInterval> | null = null;
  let poll: ReturnType<typeof setTimeout> | null = null;
  let unlisten: (() => void) | null = null;
  let muted = false;
  let camera = deps.camera && kind === 'video';
  let attempt = 0;

  const emit = () => listeners.forEach((fn) => fn(state));
  /** A new snapshot with everyone's tracks, so the call screen redraws its tiles. */
  const refreshMedia = () => {
    if (stopped) return;
    state = { ...state, media: media ? { peers: media.peers(), local: media.localVideo() } : undefined };
    emit();
  };
  const apply = (event: LiveEvent) => {
    if (stopped) return;
    const before = state.phase;
    state = reduce(state, event);
    if (state.phase === 'connecting' && mediaUp) state = reduce(state, { type: 'media', connected: true });
    if (state.phase !== before) onPhase(before);
    emit();
  };

  function onPhase(before: SessionState['phase']) {
    if (state.phase === 'connected' && !tick) tick = setInterval(() => apply({ type: 'tick' }), 1000);
    if ((state.phase === 'ended' || state.phase === 'no-answer') && before !== 'ended' && before !== 'no-answer') void teardown(false);
  }

  function schedulePoll() {
    if (poll) clearTimeout(poll);
    if (stopped || !callId || state.phase === 'ended' || state.phase === 'no-answer') return;
    const id = callId;
    poll = setTimeout(async () => {
      try {
        const row = await deps.api.state(id);
        if (row && id === callId) apply({ type: 'row', row, me: deps.me });
      } catch {
        // offline: try again next round
      }
      schedulePoll();
    }, state.phase === 'connected' ? 15000 : 4000);
  }

  function listen(id: string) {
    const topic = `call:${id}`;
    const user = (p: Record<string, unknown>) => String(p.user_id ?? '');
    void deps.channels.subscribe(topic, {
      ringing: (p) => apply({ type: 'ringing', user: user(p) }),
      answered: (p) => apply({ type: 'answered', user: user(p) }),
      joined: (p) => apply({ type: 'joined', user: user(p) }),
      left: (p) => apply({ type: 'left', user: user(p) }),
      declined: (p) => apply({ type: 'declined', user: user(p) }),
      ended: (p) => apply({ type: 'ended', reason: ENDINGS.has(p.reason as EndReason) ? (p.reason as EndReason) : 'completed' }),
    });
    unlisten = () => deps.channels.unsubscribe(topic);
  }

  async function joinRoom(id: string) {
    const pass = await deps.api.roomPass(id);
    if (stopped || id !== callId) return;
    media = deps.media();
    media.on((e) => {
      if (e.type === 'connected') {
        mediaUp = true;
        apply({ type: 'media', connected: true });
      } else if (e.type === 'reconnecting') {
        mediaUp = false;
        apply({ type: 'media', connected: false });
      } else if (e.type === 'weak') {
        if (e.weak) camera = false;
        apply({ type: 'audio-only', on: e.weak });
      } else if (e.type === 'tracks') {
        refreshMedia();
      }
    });
    await media.connect(pass, { video: kind === 'video', camera, facing: deps.facing, dataSaver: deps.dataSaver(), speaker: deps.speaker });
    if (muted) await media.setMic(false);
  }

  function fail(e: unknown) {
    const code = e instanceof CallError || e instanceof MediaError ? e.code : 'failed';
    apply({ type: 'failed', notice: code });
    // A call we started but couldn't join: hang it up so it doesn't ring on.
    if (callId) void deps.api.end(callId).catch(() => undefined);
  }

  async function begin() {
    const run = ++attempt;
    try {
      let row: CallRow;
      if ('target' in how) {
        callId = uuid();
        row = await deps.api.start({ id: callId, kind, chat: how.target.chat, order: how.target.order });
      } else {
        callId = how.answer;
        row = await deps.api.answer(callId);
      }
      if (stopped || run !== attempt) return;
      listen(callId);
      apply({ type: 'row', row, me: deps.me });
      schedulePoll();
      // Unanswered by the ring time: hang up, and the server records a missed call.
      const left = Date.parse(row.ring_until) - (deps.now?.() ?? Date.now());
      if ('target' in how && Number.isFinite(left)) {
        const id = callId;
        timers.push(
          setTimeout(() => {
            if (id === callId && (state.phase === 'calling' || state.phase === 'ringing')) void deps.api.end(id).then((r) => r && apply({ type: 'row', row: r, me: deps.me })).catch(() => undefined);
          }, Math.max(0, left) + 1000),
        );
      }
      await joinRoom(callId);
    } catch (e) {
      if (!stopped && run === attempt) fail(e);
    }
  }

  async function teardown(hangUp: boolean) {
    for (const t of timers) clearTimeout(t);
    timers = [];
    if (tick) clearInterval(tick);
    tick = null;
    if (poll) clearTimeout(poll);
    poll = null;
    unlisten?.();
    unlisten = null;
    const id = callId;
    if (hangUp && id) void deps.api.end(id).catch(() => undefined);
    const m = media;
    media = null;
    mediaUp = false;
    await m?.disconnect();
  }

  void begin();

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setMuted(on) {
      muted = on;
      void media?.setMic(!on).catch(() => undefined);
    },
    setCamera(on) {
      camera = on;
      if (on && state.audioOnly) apply({ type: 'audio-only', on: false });
      void media?.setCamera(on).then(refreshMedia).catch(() => undefined);
    },
    setFacing(facing) {
      void media?.setFacing(facing).catch(() => undefined);
    },
    setSpeaker(on) {
      void media?.setSpeaker(on).catch(() => undefined);
    },
    retry() {
      if (!('target' in how)) return;
      void teardown(false).then(() => {
        stopped = false;
        callId = null;
        state = reduce(state, { type: 'retry' });
        emit();
        void begin();
      });
    },
    hangUp() {
      const answered = state.phase === 'connected' || state.phase === 'connecting';
      void teardown(state.phase !== 'ended' && state.phase !== 'no-answer');
      state = { ...state, phase: answered || state.phase === 'ended' ? 'ended' : state.phase };
      stopped = true;
    },
    dispose() {
      stopped = true;
      void teardown(false);
    },
  };
}

// ── The inbox: calls ringing for you ─────────────────────────────────────────────────────────

export type Ring = { call: CallRow; me: string };

export type InboxDeps = {
  api: CallApi;
  client: () => Promise<SupabaseClient | null>;
  onRing: (ring: Ring) => void;
  onStop: (callId: string) => void;
};

/** Listens on `call-inbox:<me>` and asks what's ringing when it starts (a push tapped, the app reopened). */
export function createInbox(me: string, deps: InboxDeps) {
  const channels = createChannels(deps.client);
  const topic = `call-inbox:${me}`;
  void channels.subscribe(topic, {
    ring: (p) => {
      const call = p.call as CallRow | undefined;
      if (call?.id) deps.onRing({ call, me });
    },
    stop: (p) => {
      if (typeof p.call_id === 'string') deps.onStop(p.call_id);
    },
  });
  const catchUp = async () => {
    try {
      for (const call of await deps.api.ringingNow()) deps.onRing({ call, me });
    } catch {
      // offline: the next push or catch-up brings it
    }
  };
  void catchUp();
  return {
    channels,
    catchUp,
    close: () => channels.closeAll(),
  };
}
