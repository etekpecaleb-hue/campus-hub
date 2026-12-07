/**
 * Live mode: rings you. Follows the signed-in accounts (the shared app's `session.as`, and the
 * runner portal) and listens on each person's call inbox; a ring shows the incoming-call screen
 * (useCall().incoming), a stop or the ring time running out takes it away. Started once by the
 * root layout (useCallSync); does nothing in mock mode, where calls are the prototype's.
 *
 * Screens start and answer calls through the functions below; the call screen makes a live
 * session with liveSession().
 */
import { AppState } from 'react-native';

import { backend, isLive } from '@/lib/backend/config';
import { useCall, type Call, type IncomingCall } from '@/store/calls';
import { useSession } from '@/store/session';
import { useSettings } from '@/store/settings';

import { createChannels, type Channels } from '@/lib/chat/realtime';

import { createCallApi, type CallApi } from './api';
import { callAuth, callClient, callToken, type CallSide } from './auth';
import { createInbox, createLiveSession, type Ring } from './live';
import { createLiveKitRoom } from './livekit';
import type { CallSession } from './types';

type Inbox = { user: string; close: () => void; catchUp: () => Promise<void>; channels: Channels };

const SIDES: CallSide[] = ['app', 'runner'];
const apis = new Map<CallSide, CallApi>();
const inboxes = new Map<CallSide, Inbox>();
/** Calls you declined or that stopped, so a late ring or catch-up doesn't bring them back. */
const settled = new Set<string>();
let ringTimer: ReturnType<typeof setTimeout> | null = null;

export function callApi(side: CallSide): CallApi {
  let api = apis.get(side);
  if (!api) {
    api = createCallApi({ url: backend.url, anonKey: backend.anonKey, fetch: (input, init) => fetch(input, init), token: () => callToken(side) });
    apis.set(side, api);
  }
  return api;
}

/** The profile id signed in on this side. */
function userOn(side: CallSide): string | null {
  const fromAuth = callAuth()?.user(side);
  if (fromAuth !== undefined) return fromAuth;
  const s = useSession.getState();
  const portal = side === 'runner' ? 'runner' : s.as;
  return s[portal] ? (s.accounts[portal]?.userId ?? null) : null;
}

const initialsOf = (name: string) => name.trim().slice(0, 1).toUpperCase() || '?';

function toIncoming({ call, me }: Ring, side: CallSide): IncomingCall | null {
  const mine = call.people?.find((p) => p.id === me);
  if (!mine || call.started_by === me || mine.joined_at || mine.declined_at || call.status === 'ended') return null;
  const caller = call.people?.find((p) => p.id === call.started_by);
  const first = caller?.first_name ?? 'Someone';
  const kind = call.kind === 'video' ? 'video call' : 'voice call';
  const group = !!call.title;
  const order = !!call.order_id;
  const asRunner = mine.portal === 'runner';
  return {
    id: call.id,
    kind: call.kind,
    side: order ? (asRunner ? 'runner' : 'app') : side,
    title: group ? call.title! : first,
    subtitle: group ? `${first} is calling · ${kind}` : order ? (asRunner ? `The order you’re delivering · ${kind}` : `Your runner · ${kind}`) : `Incoming ${kind}`,
    photo: group ? undefined : caller?.avatar,
    initials: group ? '👥' : initialsOf(first),
    group,
    masked: order,
    until: Date.parse(call.ring_until),
  };
}

function onRing(side: CallSide) {
  return (ring: Ring) => {
    const incoming = toIncoming(ring, side);
    if (!incoming || settled.has(incoming.id)) return;
    const state = useCall.getState();
    // Already on a call or ringing for another: this one waits (it alerts as missed if it times out).
    if (state.call || (state.incoming && state.incoming.id !== incoming.id)) return;
    if (!Number.isFinite(incoming.until) || incoming.until <= Date.now()) return;
    if (state.incoming?.id !== incoming.id) {
      state.ring(incoming);
      void callApi(side).ringing(incoming.id).catch(() => undefined);
    }
    if (ringTimer) clearTimeout(ringTimer);
    ringTimer = setTimeout(() => onStop(incoming.id), incoming.until - Date.now() + 500);
  };
}

function onStop(callId: string) {
  settled.add(callId);
  if (useCall.getState().incoming?.id === callId) useCall.getState().ring(null);
}

/** Starts following the session; returns the stop function. */
export function startCallSync(): () => void {
  if (!isLive) return () => undefined;
  let stopped = false;

  const follow = () => {
    if (stopped) return;
    for (const side of SIDES) {
      const user = userOn(side);
      const current = inboxes.get(side);
      if (current?.user === user) continue;
      current?.close();
      inboxes.delete(side);
      // The same person signed in on both sides needs one inbox.
      if (!user || (side === 'runner' && inboxes.get('app')?.user === user)) continue;
      inboxes.set(side, { user, ...createInbox(user, { api: callApi(side), client: () => callClient(side), onRing: onRing(side), onStop }) });
    }
  };
  follow();
  const offSession = useSession.subscribe(follow);
  const appState = AppState.addEventListener('change', (s) => {
    if (s === 'active') for (const inbox of inboxes.values()) void inbox.catchUp();
  });

  return () => {
    stopped = true;
    offSession();
    appState.remove();
    for (const inbox of inboxes.values()) inbox.close();
    inboxes.clear();
  };
}

// ── For screens ──────────────────────────────────────────────────────────────────────────────

/** Answer the call that's ringing: the call screen opens and joins it. */
export function acceptCall() {
  const { incoming, ring, start } = useCall.getState();
  if (!incoming) return;
  settled.add(incoming.id);
  ring(null);
  start({
    kind: incoming.kind,
    title: incoming.title,
    photo: incoming.photo,
    initials: incoming.initials,
    willAnswer: true,
    masked: incoming.masked,
    members: incoming.group ? [] : undefined,
    live: { side: incoming.side, answer: incoming.id },
  } satisfies Call);
}

export function declineCall() {
  const { incoming, ring } = useCall.getState();
  if (!incoming) return;
  settled.add(incoming.id);
  ring(null);
  void callApi(incoming.side).decline(incoming.id).catch(() => undefined);
}

/** A live session for the call screen (call.live must be set). */
export function liveSession(call: Call, opts: { speaker: boolean; camera: boolean; facing: 'front' | 'back' }): CallSession {
  const live = call.live!;
  const side = live.side;
  const me = userOn(side) ?? '';
  const channels = inboxes.get(side)?.channels ?? (inboxes.get('app')?.user === me ? inboxes.get('app')!.channels : createChannels(() => callClient(side)));
  const deps = {
    api: callApi(side),
    me,
    channels,
    media: createLiveKitRoom,
    dataSaver: () => useSettings.getState().dataSaver,
    ...opts,
  };
  return live.answer ? createLiveSession({ answer: live.answer, kind: call.kind }, deps) : createLiveSession({ target: { kind: call.kind, chat: live.chat, order: live.order } }, deps);
}

/** Turns call pushes on or off (the Calls switch in alert settings). */
export async function setCallAlerts(on: boolean) {
  return callApi('app').setAlerts(on);
}
