import { create } from 'zustand';

import { seedBookings, seedReviews, staffMe, type Booking, type NoteReview } from '@/data/staff';

type StaffState = {
  /** Where your deliveries go by default. */
  officeSpotId: string;
  setOffice: (spotId: string) => void;
  bookings: Booking[];
  answer: (id: string, status: 'accepted' | 'declined') => void;
  reviews: NoteReview[];
  review: (id: string, approve: boolean) => void;
  /** Weekly office hours, shown to students when they ask for a slot. */
  hours: string;
  setHours: (hours: string) => void;
};

export const useStaff = create<StaffState>((set) => ({
  officeSpotId: staffMe.officeSpotId,
  setOffice: (officeSpotId) => set({ officeSpotId }),
  bookings: seedBookings,
  answer: (id, status) => set((s) => ({ bookings: s.bookings.map((b) => (b.id === id ? { ...b, status } : b)) })),
  reviews: seedReviews,
  review: (id, approve) => set((s) => ({ reviews: s.reviews.map((r) => (r.id === id ? { ...r, status: approve ? 'live' : 'declined' } : r)) })),
  hours: 'Thursdays, 2–4 pm',
  setHours: (hours) => set({ hours }),
}));
