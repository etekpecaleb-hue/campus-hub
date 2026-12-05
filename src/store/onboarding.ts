import { create } from 'zustand';

export type VerifyMethod = 'email' | 'matric';
/** SMS from DND-registered lines often never arrives in Nigeria, so WhatsApp is offered too. */
export type CodeChannel = 'sms' | 'whatsapp';

type OnboardingState = {
  phone: string;
  channel: CodeChannel;
  method: VerifyMethod;
  email: string;
  matric: string;
  idCaptured: boolean;
  /** Live: the uploaded card's path in the private id-cards bucket, sent with the claim for the ICTC. */
  idCardPath?: string;
  verified: boolean;
  firstName: string;
  lastName: string;
  department: string;
  level: string;
  hostel: string;
  photoPicked: boolean;
  interests: string[];
  set: (patch: Partial<Omit<OnboardingState, 'set' | 'toggleInterest'>>) => void;
  toggleInterest: (interest: string) => void;
};

/** Sign-up answers. Pre-filled with the demo student so walkthroughs stay quick. */
export const useOnboarding = create<OnboardingState>((set) => ({
  phone: '',
  channel: 'sms',
  method: 'email',
  email: '',
  matric: '',
  idCaptured: false,
  verified: false,
  firstName: 'Tobi',
  lastName: 'Adeyemi',
  department: 'Computer Science',
  level: '300L',
  hostel: 'Hostel A',
  photoPicked: false,
  interests: ['Tech', 'Football'],
  set: (patch) => set(patch),
  toggleInterest: (interest) =>
    set((s) => ({ interests: s.interests.includes(interest) ? s.interests.filter((i) => i !== interest) : [...s.interests, interest] })),
}));

export const INTERESTS = [
  { label: 'Tech', emoji: '💻' },
  { label: 'Football', emoji: '⚽' },
  { label: 'Afrobeats', emoji: '🎶' },
  { label: 'Fashion', emoji: '👗' },
  { label: 'Gaming', emoji: '🎮' },
  { label: 'Photography', emoji: '📸' },
  { label: 'Dance', emoji: '💃🏾' },
  { label: 'Faith', emoji: '🙏🏾' },
  { label: 'Entrepreneurship', emoji: '💼' },
  { label: 'Movies', emoji: '🎬' },
  { label: 'Cooking', emoji: '🍲' },
  { label: 'Fitness', emoji: '🏋🏾' },
  { label: 'Art & design', emoji: '🎨' },
  { label: 'Debate', emoji: '🎤' },
  { label: 'Volunteering', emoji: '🤝🏾' },
  { label: 'Books', emoji: '📚' },
];

export const initialsOf = (first: string, last: string) => `${first.trim()[0] ?? ''}${last.trim()[0] ?? ''}`.toUpperCase() || '🙂';

export const DEPARTMENTS =['Computer Science', 'Mathematics', 'Physics', 'Mass Communication', 'Economics', 'Mechanical Engineering', 'Fine Arts', 'Law'];
export const LEVELS = ['100L', '200L', '300L', '400L', '500L'];
export const HOSTELS = ['Hostel A', 'Hostel B', 'Hostel C', 'PG Hostel', 'Off campus'];
