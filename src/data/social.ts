import type { GradientName } from '@/theme/tokens';

/** The student's spaces (auto-joined + chosen). Full Hub lands in build 3. */
export const mySpaces: { id: string; communityId: string; name: string; kind: string; emoji: string; gradient: GradientName; unread: number; latest: string }[] = [
  { id: 'csc-300l', communityId: 'faculty-science', name: 'CSC 300L', kind: 'Level · Official', emoji: '💻', gradient: 'dusk', unread: 12, latest: 'Rep: CSC 305 test moved to Friday 10am' },
  { id: 'amina-hall', communityId: 'amina-hall', name: 'Amina Hall', kind: 'Hostel · Official', emoji: '🏠', gradient: 'flame', unread: 4, latest: 'Water will be off in Block C from 2–4pm' },
  { id: 'tech-society', communityId: 'tech-society', name: 'Tech Society', kind: 'Interest', emoji: '🚀', gradient: 'coral', unread: 2, latest: 'Hackathon sign-ups close tonight' },
  { id: 'cvu-football', communityId: 'cvu-football', name: 'CVU Football', kind: 'Interest', emoji: '⚽', gradient: 'gold', unread: 0, latest: 'Inter-faculty final: Science vs Engineering' },
];
