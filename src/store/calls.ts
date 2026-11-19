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
};

type CallState = {
  call: Call | null;
  start: (call: Call) => void;
  end: () => void;
};

/** One call at a time; <CallHost /> at the app root shows it full screen. */
export const useCall = create<CallState>((set) => ({
  call: null,
  start: (call) => set({ call }),
  end: () => set({ call: null }),
}));
