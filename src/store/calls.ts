import { create } from 'zustand';

export type CallKind = 'voice' | 'video';

export type Call = {
  kind: CallKind;
  /** The person's name, or the group's. */
  title: string;
  photo?: string;
  initials: string;
  /** One-to-one calls: who's on the other end (person id). */
  personId?: string;
  /** Group calls: the people being rung (person ids). */
  members?: string[];
  /** The call is logged in this chat when it ends. */
  chatId?: string;
  /** People who are online pick up after a few rings; others don't. */
  willAnswer: boolean;
  /** Runner calls go through a masked number, so neither side sees the other's. */
  masked?: boolean;
  /**
   * Live mode: a real call through lib/calls instead of the prototype's. `side` is the account it
   * belongs to (the shared app, or the runner portal); then the chat or order to call about, or
   * the id of a call that rang to answer it.
   */
  live?: { side: 'app' | 'runner'; chat?: string; order?: string; answer?: string };
};

/** A live call ringing for you (lib/calls): the incoming-call screen shows it. */
export type IncomingCall = {
  id: string;
  kind: CallKind;
  side: 'app' | 'runner';
  /** The caller's first name, or the group's name. */
  title: string;
  /** "Amara is calling", "Your runner", or "Incoming voice call". */
  subtitle: string;
  photo?: string;
  initials: string;
  group: boolean;
  /** Runner calls: no switching to video. */
  masked: boolean;
  /** Stops ringing then (device ms). */
  until: number;
};

type CallState = {
  call: Call | null;
  incoming: IncomingCall | null;
  start: (call: Call) => void;
  end: () => void;
  ring: (incoming: IncomingCall | null) => void;
};

/** One call at a time; <CallHost /> at the app root shows it full screen. */
export const useCall = create<CallState>((set) => ({
  call: null,
  incoming: null,
  start: (call) => set({ call }),
  end: () => set({ call: null }),
  ring: (incoming) => set({ incoming }),
}));
