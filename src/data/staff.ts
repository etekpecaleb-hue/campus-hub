/**
 * The staff portal's prototype account: a lecturer in Computer Science. Lecturers and other staff
 * order like students (to their office) and lecturers get teaching tools on top. Names and rooms are
 * placeholders until real staff records arrive with the backend.
 */
export const staffMe = {
  id: 'dr-amadi',
  title: 'Dr.',
  firstName: 'Chinwe',
  lastName: 'Amadi',
  initials: 'CA',
  position: 'Senior Lecturer',
  department: 'Computer Science',
  faculty: 'Faculty of Science',
  staffId: 'RSU/SS/0412',
  /** Lecturers see the teaching tools; other staff only order. */
  teaches: true,
  officeSpotId: 'office-cs',
};

export const staffName = `${staffMe.title} ${staffMe.firstName} ${staffMe.lastName}`;

export type Course = {
  code: string;
  title: string;
  students: number;
  /** The class group where announcements go. */
  chatId: string;
  next: string;
};

export const myCourses: Course[] = [
  { code: 'CSC 305', title: 'Operating Systems', students: 142, chatId: 'grp-csc300l', next: 'Friday 10:00 · Lecture theatre (test)' },
  { code: 'CSC 311', title: 'Database Systems', students: 610, chatId: 'grp-csc-dept', next: 'Tuesday 12:00 · LT 1' },
];

export type Booking = { id: string; personId: string; reason: string; when: string; status: 'new' | 'accepted' | 'declined' };

/** Office-hours requests from students. */
export const seedBookings: Booking[] = [
  { id: 'b1', personId: 'chidi', reason: 'Project supervision — choosing a final-year topic', when: 'Thursday 2:00 pm', status: 'new' },
  { id: 'b2', personId: 'ngozi', reason: 'Missed the week 6 lecture (CSC 305)', when: 'Thursday 2:30 pm', status: 'new' },
];

/** Student notes waiting for a lecturer to check before they go live in the E-Library. */
export type NoteReview = { id: string; personId: string; title: string; course: string; pages: number; status: 'review' | 'live' | 'declined' };

export const seedReviews: NoteReview[] = [
  { id: 'n1', personId: 'kemi', title: 'CSC 305 — Deadlocks and scheduling, summary notes', course: 'CSC 305', pages: 12, status: 'review' },
  { id: 'n2', personId: 'seyi', title: 'CSC 311 — SQL joins worked examples', course: 'CSC 311', pages: 8, status: 'review' },
];
