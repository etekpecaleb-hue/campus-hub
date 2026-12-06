import type { IconName } from '@/components/ui/icon';

/**
 * The ICTC console's figures. ALL SAMPLE DATA for the prototype: the real numbers come from the
 * student records and the platform once the ICTC integration is live. The console says so on screen.
 */

const hr = 3_600_000;
const now = Date.now();

/** Share of verified students on Campus Hub by faculty (sample). */
export const adoptionByFaculty = [
  { label: 'Science', share: 0.31 },
  { label: 'Engineering', share: 0.24 },
  { label: 'Management Sciences', share: 0.16 },
  { label: 'Social Sciences', share: 0.12 },
  { label: 'Environmental Sciences', share: 0.1 },
  { label: 'Law', share: 0.07 },
];

/** Students active each day this week (sample). */
export const dailyActive = [
  { label: 'Thu', value: 3120 },
  { label: 'Fri', value: 3480 },
  { label: 'Sat', value: 2210 },
  { label: 'Sun', value: 1980 },
  { label: 'Mon', value: 3890 },
  { label: 'Tue', value: 4105 },
  { label: 'Wed', value: 4320 },
];

export const platform = { verified: 4812, weeklyActive: 4320, openRate: 0.78, uptime: 0.9996 };

export type Service = { name: string; status: 'ok' | 'pending' | 'degraded'; note: string };
export const services: Service[] = [
  { name: 'App', status: 'ok', note: 'Operational' },
  { name: 'Payments', status: 'ok', note: 'Paystack · operational' },
  { name: 'Notifications', status: 'ok', note: 'Delivering' },
  { name: 'Records sync', status: 'pending', note: 'Not connected yet' },
];

/** Students whose details didn't match the records automatically, for the ICTC to decide (sample). */
export type VerificationCase = {
  id: string;
  name: string;
  matric: string;
  department: string;
  level: string;
  reason: string;
  at: number;
  /** Live: the photo of their student ID card (a media ref in the private id-cards bucket). */
  idCard?: string;
};
export const verificationQueue: VerificationCase[] = [
  { id: 'v1', name: 'Blessing Amadi', matric: 'RSU/2023/CSC/0412', department: 'Computer Science', level: '200L', reason: 'Name on ID card differs from records (middle name)', at: now - 2 * hr },
  { id: 'v2', name: 'Ibrahim Musa', matric: 'RSU/2021/MEE/0098', department: 'Mechanical Engineering', level: '400L', reason: 'Matric number not found in this session’s records', at: now - 5 * hr },
  { id: 'v3', name: 'Grace Ekpo', matric: 'RSU/2025/ACC/0231', department: 'Accountancy', level: '100L', reason: 'Fresher: registration not yet complete', at: now - 9 * hr },
  { id: 'v4', name: 'Tamuno Briggs', matric: 'RSU/PG/2024/ECO/017', department: 'Economics', level: 'Masters', reason: 'Postgraduate record awaiting school confirmation', at: now - 26 * hr },
];

/** Requests under the data protection law: a copy of my data, correct it, delete it (sample). */
export type DataRequest = { id: string; kind: 'Copy of data' | 'Correction' | 'Deletion'; who: string; at: number; dueDays: number };
export const dataRequests: DataRequest[] = [
  { id: 'd1', kind: 'Copy of data', who: 'Student · Faculty of Law', at: now - 30 * hr, dueDays: 28 },
  { id: 'd2', kind: 'Correction', who: 'Student · Faculty of Science', at: now - 50 * hr, dueDays: 26 },
];

export type AuditEntry = { id: string; who: string; action: string; target: string; at: number; icon: IconName };
export const seedAudit: AuditEntry[] = [
  { id: 'a1', who: 'ICTC administrator', action: 'Sent an announcement', target: 'Sample: Course registration closes Friday', at: now - 3 * hr, icon: 'megaphone' },
  { id: 'a2', who: 'Campus Hub team', action: 'Verified a vendor', target: 'Grill Masters · Food Court', at: now - 7 * hr, icon: 'storefront' },
  { id: 'a3', who: 'ICTC administrator', action: 'Approved a student', target: 'RSU/2022/CSC/0377', at: now - 20 * hr, icon: 'checkmark-circle' },
  { id: 'a4', who: 'Undergraduate SUG', action: 'Sent an announcement', target: 'Sample: Students’ week starts Monday', at: now - 46 * hr, icon: 'megaphone' },
  { id: 'a5', who: 'ICTC administrator', action: 'Signed in', target: 'ICTC portal · Port Harcourt', at: now - 48 * hr, icon: 'log-in' },
];

/** Who can do what. Enforced by the database's row-level security (supabase/migrations). */
export const PERMISSIONS: { label: string; roles: [boolean, boolean, boolean, boolean] }[] = [
  //                                             ICTC   Office  Union  CH team
  { label: 'Announce to the whole school', roles: [true, false, false, false] },
  { label: 'Announce to their own students', roles: [true, true, true, false] },
  { label: 'See student records', roles: [true, false, false, true] },
  { label: 'Decide verifications', roles: [true, false, false, true] },
  { label: 'Grant office access', roles: [true, false, false, false] },
  { label: 'See payments and orders', roles: [false, false, false, true] },
];
export const ROLE_NAMES = ['ICTC', 'Office', 'Union', 'Campus Hub'];

/** Integration milestones, each with who owns it. Nothing is agreed yet. */
export type Milestone = { icon: IconName; title: string; owner: 'ICTC' | 'Campus Hub' | 'Both'; detail: string; need: string };
export const milestones: Milestone[] = [
  {
    icon: 'id-card',
    title: 'Student records link',
    owner: 'ICTC',
    detail: 'Read-only access to matric number, name, level, programme, faculty, department and status, refreshed daily.',
    need: 'A nightly export or an API from the records system, and a test account.',
  },
  {
    icon: 'log-in',
    title: 'University sign-in',
    owner: 'Both',
    detail: 'Students sign in with their school account (single sign-on), so there are no new passwords to manage.',
    need: 'SAML 2.0 or OpenID Connect details, or the school email domain for one-time links.',
  },
  {
    icon: 'people',
    title: 'Office accounts',
    owner: 'ICTC',
    detail: 'Which offices, faculties and departments may announce, and one accountable contact for each.',
    need: 'The list of offices and contacts.',
  },
  {
    icon: 'server',
    title: 'Hosting and environments',
    owner: 'Both',
    detail: 'Managed cloud or the university’s own servers; a test environment first, then production.',
    need: 'A hosting decision and a server contact if hosted on campus.',
  },
  {
    icon: 'document-text',
    title: 'Data processing agreement',
    owner: 'Both',
    detail: 'Roles, purposes, retention and breach handling under the Nigeria Data Protection Act 2023.',
    need: 'Legal’s draft (in progress) and a named data protection contact.',
  },
];

export const SPEC: { label: string; value: string }[] = [
  { label: 'Records fields', value: 'Matric no., name, level, programme, faculty, department, status' },
  { label: 'Records access', value: 'Read-only · nightly sync or API' },
  { label: 'Sign-in', value: 'SAML 2.0 or OpenID Connect' },
  { label: 'Database', value: 'Postgres with row-level security (Supabase)' },
  { label: 'Hosting', value: 'Managed cloud or university servers' },
  { label: 'Payments', value: 'Paystack · money held until delivery is confirmed' },
];

/** Data protection checklist (to agree with Legal; not legal advice). */
export const COMPLIANCE: { title: string; status: 'done' | 'todo'; detail: string }[] = [
  { title: 'Lawful basis and student notice', status: 'todo', detail: 'What students are told at sign-up, and why each field is used.' },
  { title: 'Data processing agreement', status: 'todo', detail: 'Legal is drafting it with the ICTC.' },
  { title: 'Data protection contact', status: 'todo', detail: 'A named person at the university and at CaChi Cloud.' },
  { title: 'Retention', status: 'todo', detail: 'How long records stay after a student graduates or leaves.' },
  { title: 'Breach response', status: 'todo', detail: 'Who is told, and how fast, if something goes wrong.' },
  { title: 'Access controls', status: 'done', detail: 'Built in: each role sees only what it needs (row-level security).' },
];
