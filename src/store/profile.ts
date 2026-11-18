import { create } from 'zustand';

import { photos } from '@/data/photos';
import { me } from '@/data/user';

/** The parts of your profile you can change yourself. Department and level come from your verified student record. */
export type Profile = {
  firstName: string;
  lastName: string;
  bio: string;
  photo?: string;
  hostelPlaceId: string;
  room: string;
  interests: string[];
};

type ProfileState = Profile & { save: (patch: Partial<Profile>) => void };

export const useProfile = create<ProfileState>((set) => ({
  firstName: me.firstName,
  lastName: me.lastName,
  bio: 'Building things for RSU students 💻 · jollof over everything',
  photo: photos.tobi,
  hostelPlaceId: me.hostelPlaceId,
  room: me.room,
  interests: me.interests,
  save: (patch) => set(patch),
}));

export const initialsOf = (firstName: string, lastName: string) => `${firstName.trim()[0] ?? ''}${lastName.trim()[0] ?? ''}`.toUpperCase() || '?';
