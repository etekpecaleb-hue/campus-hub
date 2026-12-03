import type { IconName } from '@/components/ui/icon';

/**
 * Official announcements: from the university (sent through the ICTC portal) and from the
 * students' unions (SUG portal) straight to students' phones.
 *
 * Every announcement has an audience: the whole school, some levels, some faculties or some
 * departments, optionally only undergraduates or only postgraduates. Students only see the ones
 * meant for them (see `isForStudent` in lib/announcements).
 *
 * The seeded items below are SAMPLE content for the prototype, not real RSU notices.
 */

export type Sender = 'university' | 'ictc' | 'sug-ug' | 'sug-pg';

export const SENDERS: Record<Sender, { name: string; short: string; icon: IconName }> = {
  university: { name: 'Rivers State University', short: 'University', icon: 'school' },
  ictc: { name: 'ICT Centre (ICTC)', short: 'ICTC', icon: 'hardware-chip' },
  'sug-ug': { name: 'Students’ Union · Undergraduate', short: 'SUG', icon: 'people' },
  'sug-pg': { name: 'Students’ Union · Postgraduate', short: 'PG SUG', icon: 'ribbon' },
};

export type Programme = 'all' | 'undergraduate' | 'postgraduate';

export type Audience = {
  programme: Programme;
  /** `all` = everyone in the programme; otherwise only the listed levels, faculties or departments. */
  scope: 'all' | 'level' | 'faculty' | 'department';
  /** The levels, faculty names or department names, depending on `scope`. */
  targets: string[];
};

export type Announcement = {
  id: string;
  from: Sender;
  title: string;
  body: string;
  audience: Audience;
  /** Device timestamp; displayed in network time. */
  at: number;
  /** Urgent ones sit at the top and also arrive as a notification. */
  urgent?: boolean;
};

export const LEVELS = ['100L', '200L', '300L', '400L', '500L', '600L'];
export const PG_LEVELS = ['PGD', 'Masters', 'PhD'];

/**
 * Faculties and departments for the audience picker. SAMPLE list for the prototype: replace it
 * with the official list from the ICTC (they own the student records).
 */
export const FACULTIES: { name: string; departments: string[] }[] = [
  { name: 'Faculty of Science', departments: ['Computer Science', 'Mathematics', 'Physics', 'Chemistry', 'Biology'] },
  { name: 'Faculty of Engineering', departments: ['Mechanical Engineering', 'Electrical Engineering', 'Civil Engineering', 'Chemical Engineering'] },
  { name: 'Faculty of Law', departments: ['Law'] },
  { name: 'Faculty of Environmental Sciences', departments: ['Architecture', 'Estate Management', 'Urban and Regional Planning'] },
  { name: 'Faculty of Management Sciences', departments: ['Accountancy', 'Business Administration', 'Marketing'] },
  { name: 'Faculty of Social Sciences', departments: ['Economics', 'Political Science', 'Sociology'] },
];

const hr = 3_600_000;
const day = 24 * hr;
const now = Date.now();

export const seedAnnouncements: Announcement[] = [
  {
    id: 'a-portal',
    from: 'university',
    title: 'Sample: Course registration closes Friday',
    body: 'All students should complete course registration on the student portal before Friday, 11:59 PM. Late registration attracts a fee. (Sample notice for the prototype.)',
    audience: { programme: 'all', scope: 'all', targets: [] },
    at: now - 3 * hr,
    urgent: true,
  },
  {
    id: 'a-csc',
    from: 'university',
    title: 'Sample: CSC 301 venue change',
    body: 'Thursday’s CSC 301 lecture moves to the faculty lecture theatre for this week only. (Sample notice for the prototype.)',
    audience: { programme: 'undergraduate', scope: 'department', targets: ['Computer Science'] },
    at: now - 20 * hr,
  },
  {
    id: 'a-sug-week',
    from: 'sug-ug',
    title: 'Sample: Students’ week starts Monday',
    body: 'Sports, a talent show and a career fair all week. Tickets for the dinner are in Events on Campus Hub. (Sample notice for the prototype.)',
    audience: { programme: 'undergraduate', scope: 'all', targets: [] },
    at: now - 2 * day,
  },
  {
    id: 'a-300l',
    from: 'university',
    title: 'Sample: SIWES briefing for 300L',
    body: 'A briefing on industrial training placements holds next Wednesday at 10 AM. Bring your placement forms. (Sample notice for the prototype.)',
    audience: { programme: 'undergraduate', scope: 'level', targets: ['300L'] },
    at: now - 3 * day,
  },
  {
    id: 'a-wifi',
    from: 'ictc',
    title: 'Sample: Campus Wi-Fi maintenance on Saturday',
    body: 'Wi-Fi in the halls will be off from 8 AM to noon on Saturday while we upgrade the network. Downloaded library files still open offline. (Sample notice for the prototype.)',
    audience: { programme: 'all', scope: 'all', targets: [] },
    at: now - 4 * day,
  },
  {
    id: 'a-pg',
    from: 'sug-pg',
    title: 'Sample: Postgraduate seminar series',
    body: 'Monthly research seminars begin this term. Masters and PhD students can sign up to present. (Sample notice for the prototype.)',
    audience: { programme: 'postgraduate', scope: 'all', targets: [] },
    at: now - 5 * day,
  },
];
