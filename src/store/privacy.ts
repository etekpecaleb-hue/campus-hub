import { create } from 'zustand';

export type Audience = 'everyone' | 'contacts' | 'nobody';
/** Who can start a chat with you when they aren't in your contacts. */
export type RequestsFrom = 'everyone' | 'verified' | 'nobody';

type PrivacyState = {
  lastSeen: Audience;
  /** Show "online" to everyone, or only to the people who can see your last seen. */
  online: 'everyone' | 'same';
  /** Blue ticks. Off: nobody sees when you've read their messages, and you don't see theirs (groups always show). */
  readReceipts: boolean;
  profilePhoto: Audience;
  /** Who can add you to a group without asking. */
  addToGroups: 'everyone' | 'contacts';
  requests: RequestsFrom;
  set: (patch: Partial<Omit<PrivacyState, 'set'>>) => void;
};

/** WhatsApp-style privacy. What you hide from others, you don't see of theirs either. */
export const usePrivacy = create<PrivacyState>((set) => ({
  lastSeen: 'everyone',
  online: 'everyone',
  readReceipts: true,
  profilePhoto: 'everyone',
  addToGroups: 'everyone',
  requests: 'everyone',
  set: (patch) => set(patch),
}));

/** Can you see other people's last seen? Only if you share yours. */
export const seesLastSeen = (s: Pick<PrivacyState, 'lastSeen'>) => s.lastSeen !== 'nobody';
/** Can you see whether people are online? Not when you hide yours from everyone. */
export const seesOnline = (s: Pick<PrivacyState, 'lastSeen' | 'online'>) => s.online === 'everyone' || s.lastSeen !== 'nobody';
