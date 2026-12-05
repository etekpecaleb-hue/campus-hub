import type { IconName } from '@/components/ui/icon';
import type { BadgeTier } from '@/data/runners';
import { chapter, type Chapter } from '@/theme/chapter';

/**
 * CaChi HQ's view of the whole platform: every campus chapter, account, partner, payment and
 * moderation case. EVERYTHING HERE IS SAMPLE DATA until the backend is live, and the console says
 * so. Names are placeholders. Money is in naira (the database keeps kobo).
 */

const now = Date.now();
const mins = (m: number) => now - m * 60_000;
const hours = (h: number) => now - h * 3_600_000;
const days = (d: number) => now - d * 86_400_000;

export type HqSection = 'overview' | 'chapters' | 'flags' | 'people' | 'money' | 'partners' | 'safety' | 'messaging' | 'system';

/** The HQ admin signed in. */
export const hqMe = { name: 'Ifeoma Briggs', initials: 'IB', role: 'Platform lead · CaChi HQ' };

// ── Chapters ────────────────────────────────────────────────────────────────────────────────
export type ChapterStatus = 'draft' | 'pilot' | 'live' | 'paused';

/** A campus chapter as HQ manages it: the same shape as theme/chapter.ts, plus its lifecycle. */
export type HqChapter = Omit<Chapter, 'crest'> & {
  /** The bundled crest, once the school's official file is in the app. */
  crest?: number;
  city: string;
  emailDomain?: string;
  status: ChapterStatus;
  /** What a paused campus goes back to when resumed. */
  resumeTo?: Exclude<ChapterStatus, 'paused'>;
  pauseReason?: string;
  createdAt: number;
  /** Sample pipeline entries (not real agreements), labelled in the console. */
  sample: boolean;
};

export const STATUS_LABEL: Record<ChapterStatus, string> = { draft: 'Draft', pilot: 'Pilot', live: 'Live', paused: 'Paused' };

/** Lighter or darker version of a hex colour (amount −1…1), for a chapter's derived shades. */
export function shade(hex: string, amount: number) {
  const n = parseInt(hex.replace('#', ''), 16);
  const mix = (c: number) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount));
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1).toUpperCase()}`;
}

/** The full chapter palette from the four colours a school gives us. */
export function chapterColors(primary: string, secondary: string, navy: string, accent: string): Chapter['colors'] {
  return {
    green: primary,
    greenDeep: shade(primary, -0.2),
    greenBright: shade(primary, 0.25),
    purple: secondary,
    purpleBright: shade(secondary, 0.45),
    navy,
    gold: accent,
    goldSoft: shade(accent, 0.5),
  };
}

export const isHex = (s: string) => /^#[0-9a-fA-F]{6}$/.test(s.trim());

export const seedChapters: HqChapter[] = [
  { ...chapter, city: 'Port Harcourt', emailDomain: 'rsu.edu.ng', status: 'live', createdAt: days(120), sample: false },
  {
    id: 'sample-a',
    name: 'Sample University A',
    short: 'SAMPLE A',
    city: 'Sample city A',
    colors: chapterColors('#1C5D99', '#7A1F2B', '#14213D', '#D4A017'),
    status: 'pilot',
    createdAt: days(40),
    sample: true,
  },
  {
    id: 'sample-b',
    name: 'Sample University B',
    short: 'SAMPLE B',
    city: 'Sample city B',
    colors: chapterColors('#0F7B6C', '#5B2A86', '#132A3E', '#E0A526'),
    status: 'draft',
    createdAt: days(2),
    sample: true,
  },
];

/** Sample figures per campus (last 7 days unless named). */
export type CampusMetrics = {
  students: number;
  weeklyActive: number;
  orders7d: number;
  /** What students paid through Campus Hub (₦). */
  gmv7d: number;
  /** What Campus Hub kept: commission, service fees, delivery margin (₦). */
  revenue7d: number;
  uptime: number;
  incidents: number;
  vendors: number;
  runners: number;
  /** Orders per day, oldest first. */
  daily: number[];
};

export const metrics: Record<string, CampusMetrics> = {
  rsu: { students: 18_420, weeklyActive: 11_960, orders7d: 9_840, gmv7d: 41_300_000, revenue7d: 3_420_000, uptime: 0.9994, incidents: 3, vendors: 64, runners: 212, daily: [1210, 1330, 1290, 1480, 1560, 1620, 1350] },
  'sample-a': { students: 2_310, weeklyActive: 1_640, orders7d: 1_120, gmv7d: 4_480_000, revenue7d: 352_000, uptime: 0.9981, incidents: 1, vendors: 11, runners: 38, daily: [120, 138, 151, 160, 172, 190, 189] },
  'sample-b': { students: 0, weeklyActive: 0, orders7d: 0, gmv7d: 0, revenue7d: 0, uptime: 1, incidents: 0, vendors: 0, runners: 0, daily: [0, 0, 0, 0, 0, 0, 0] },
};

export const emptyMetrics: CampusMetrics = { students: 0, weeklyActive: 0, orders7d: 0, gmv7d: 0, revenue7d: 0, uptime: 1, incidents: 0, vendors: 0, runners: 0, daily: [0, 0, 0, 0, 0, 0, 0] };

export const DAY_LABELS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
/** Platform revenue (₦) per week, oldest first, all campuses. */
export const weeklyRevenue = [
  { label: 'W44', value: 2_410_000 },
  { label: 'W45', value: 2_620_000 },
  { label: 'W46', value: 2_890_000 },
  { label: 'W47', value: 3_010_000 },
  { label: 'W48', value: 3_180_000 },
  { label: 'W49', value: 3_772_000 },
];

// ── People & access ─────────────────────────────────────────────────────────────────────────
export type AccountKind = 'student' | 'staff' | 'vendor' | 'runner' | 'ictc' | 'sug' | 'ops' | 'hq';
/** Console access HQ grants on top of an account. */
export type AccessRole = 'ictc' | 'sug' | 'ops' | 'hq';

export const KIND_LABEL: Record<AccountKind, string> = { student: 'Student', staff: 'Staff', vendor: 'Vendor', runner: 'Runner', ictc: 'ICTC', sug: 'SUG', ops: 'Ops team', hq: 'HQ' };
export const ACCESS: { key: AccessRole; label: string; detail: string }[] = [
  { key: 'ictc', label: 'ICTC portal', detail: 'The university’s IT centre: announcements, verification, integration' },
  { key: 'sug', label: 'SUG portal', detail: 'A students’ union: union announcements and events' },
  { key: 'ops', label: 'Ops console', detail: 'Campus Hub’s team at one campus: orders, incidents, payouts' },
  { key: 'hq', label: 'CaChi HQ', detail: 'Everything, on every campus. Grant sparingly.' },
];

export type Account = {
  id: string;
  name: string;
  campus: string;
  kind: AccountKind;
  detail: string;
  /** Masked: HQ never needs the full number on screen. */
  phone: string;
  roles: AccessRole[];
  status: 'active' | 'suspended';
  suspendReason?: string;
  joinedAt: number;
  lastSeenAt: number;
};

export const seedAccounts: Account[] = [
  { id: 'ac-01', name: 'Tobi Adeyemi', campus: 'rsu', kind: 'student', detail: 'Computer Science · 300L', phone: '+234 803 ••• 4417', roles: [], status: 'active', joinedAt: days(90), lastSeenAt: mins(4) },
  { id: 'ac-02', name: 'Blessing Ogan', campus: 'rsu', kind: 'student', detail: 'Mass Communication · 200L', phone: '+234 806 ••• 2290', roles: [], status: 'active', joinedAt: days(80), lastSeenAt: hours(2) },
  { id: 'ac-03', name: 'Dr. Ngozi Amadi', campus: 'rsu', kind: 'staff', detail: 'Senior Lecturer · Computer Science', phone: '+234 802 ••• 7731', roles: [], status: 'active', joinedAt: days(60), lastSeenAt: hours(5) },
  { id: 'ac-04', name: 'Mama Put Kitchen', campus: 'rsu', kind: 'vendor', detail: 'Food · owner: Grace Ikwuemesi', phone: '+234 809 ••• 1180', roles: [], status: 'active', joinedAt: days(100), lastSeenAt: mins(12) },
  { id: 'ac-05', name: 'Emeka Okoro', campus: 'rsu', kind: 'runner', detail: 'Gold runner · Mech. Eng 300L', phone: '+234 816 ••• 5524', roles: [], status: 'active', joinedAt: days(95), lastSeenAt: mins(1) },
  { id: 'ac-06', name: 'ICTC administrator', campus: 'rsu', kind: 'ictc', detail: 'ICT Centre · RSU', phone: '+234 803 ••• 0091', roles: ['ictc'], status: 'active', joinedAt: days(110), lastSeenAt: hours(1) },
  { id: 'ac-07', name: 'SUG President (UG)', campus: 'rsu', kind: 'sug', detail: 'Undergraduate union · RSU', phone: '+234 805 ••• 3376', roles: ['sug'], status: 'active', joinedAt: days(70), lastSeenAt: days(1) },
  { id: 'ac-08', name: 'Ebere Wokoma', campus: 'rsu', kind: 'ops', detail: 'Campus operations lead · RSU', phone: '+234 813 ••• 6602', roles: ['ops'], status: 'active', joinedAt: days(115), lastSeenAt: mins(9) },
  { id: 'ac-09', name: 'Ifeoma Briggs', campus: 'rsu', kind: 'hq', detail: 'Platform lead · CaChi HQ', phone: '+234 810 ••• 2045', roles: ['hq', 'ops'], status: 'active', joinedAt: days(120), lastSeenAt: mins(0) },
  { id: 'ac-10', name: 'Kunle Amadi', campus: 'sample-a', kind: 'hq', detail: 'Expansion manager · CaChi HQ', phone: '+234 817 ••• 9930', roles: ['hq'], status: 'active', joinedAt: days(45), lastSeenAt: hours(3) },
  { id: 'ac-11', name: 'Ibinabo Jack', campus: 'rsu', kind: 'student', detail: 'Law · 400L', phone: '+234 704 ••• 8852', roles: [], status: 'suspended', suspendReason: 'Repeated scam listings in the student market (3 confirmed reports)', joinedAt: days(75), lastSeenAt: days(4) },
  { id: 'ac-12', name: 'Chinedu Eze', campus: 'sample-a', kind: 'student', detail: 'Petroleum Engineering · 300L', phone: '+234 815 ••• 4021', roles: [], status: 'active', joinedAt: days(20), lastSeenAt: mins(30) },
  { id: 'ac-13', name: 'Amaka Okafor', campus: 'sample-a', kind: 'student', detail: 'Pharmacy · 200L', phone: '+234 908 ••• 7754', roles: [], status: 'active', joinedAt: days(18), lastSeenAt: hours(6) },
  { id: 'ac-14', name: 'Campus Suya Spot', campus: 'sample-a', kind: 'vendor', detail: 'Food · owner: Musa Bello', phone: '+234 802 ••• 6612', roles: [], status: 'active', joinedAt: days(25), lastSeenAt: hours(1) },
  { id: 'ac-15', name: 'Tamuno Briggs', campus: 'sample-a', kind: 'runner', detail: 'Trusted runner · Geology 200L', phone: '+234 813 ••• 3098', roles: [], status: 'active', joinedAt: days(22), lastSeenAt: mins(18) },
  { id: 'ac-16', name: 'Sample A ICTC desk', campus: 'sample-a', kind: 'ictc', detail: 'ICT Centre · Sample A (pilot)', phone: '+234 803 ••• 5510', roles: ['ictc'], status: 'active', joinedAt: days(30), lastSeenAt: days(2) },
  { id: 'ac-17', name: 'Ovie Ighodaro', campus: 'sample-a', kind: 'ops', detail: 'Pilot coordinator · SAMPLE A', phone: '+234 812 ••• 4473', roles: ['ops'], status: 'active', joinedAt: days(28), lastSeenAt: mins(45) },
  { id: 'ac-18', name: 'Print Hub RSU', campus: 'rsu', kind: 'vendor', detail: 'Services · owner: Daniel Wike', phone: '+234 809 ••• 9001', roles: [], status: 'active', joinedAt: days(85), lastSeenAt: hours(8) },
  { id: 'ac-19', name: 'Sotonye George', campus: 'rsu', kind: 'runner', detail: 'New runner · Biochemistry 100L', phone: '+234 701 ••• 2214', roles: [], status: 'active', joinedAt: days(6), lastSeenAt: hours(4) },
  { id: 'ac-20', name: 'Pastor Fidelis', campus: 'rsu', kind: 'student', detail: 'Postgraduate · MBA', phone: '+234 806 ••• 1173', roles: [], status: 'active', joinedAt: days(40), lastSeenAt: days(3) },
  { id: 'ac-21', name: 'SAMPLE B ICTC (invited)', campus: 'sample-b', kind: 'ictc', detail: 'Invited for setup · not signed in yet', phone: '+234 803 ••• 7712', roles: ['ictc'], status: 'active', joinedAt: days(1), lastSeenAt: days(1) },
  { id: 'ac-22', name: 'Precious Nwachukwu', campus: 'rsu', kind: 'staff', detail: 'Bursary · Admin officer', phone: '+234 814 ••• 6620', roles: [], status: 'active', joinedAt: days(33), lastSeenAt: days(1) },
];

// ── Vendors & runners ───────────────────────────────────────────────────────────────────────
export type PartnerKind = 'vendor' | 'runner';
export type PartnerStatus = 'pending' | 'active' | 'suspended' | 'rejected';

export const PARTNER_CHECKS: Record<PartnerKind, string[]> = {
  vendor: ['Owner’s ID matches a selfie', 'Business registration or market permit', 'Kitchen or shop visited', 'Payout account in the owner’s name'],
  runner: ['Student ID matches the school’s records', 'Selfie matches the ID', 'Guarantor confirmed by phone', 'Seal-scan training done'],
};

export type Partner = {
  id: string;
  kind: PartnerKind;
  name: string;
  campus: string;
  detail: string;
  status: PartnerStatus;
  done: string[];
  appliedAt: number;
  tier?: BadgeTier;
  rating?: number;
  /** Orders (vendors) or drops (runners), all time. */
  volume: number;
  incidents: number;
  note?: string;
};

export const seedPartners: Partner[] = [
  { id: 'pt-01', kind: 'vendor', name: 'Aunty Bose Pastries', campus: 'rsu', detail: 'Food · near the Faculty of Science', status: 'pending', done: ['Owner’s ID matches a selfie', 'Payout account in the owner’s name'], appliedAt: hours(20), volume: 0, incidents: 0 },
  { id: 'pt-02', kind: 'runner', name: 'David Ekine', campus: 'rsu', detail: 'Civil Engineering · 200L · Hostel B', status: 'pending', done: ['Student ID matches the school’s records', 'Selfie matches the ID'], appliedAt: hours(6), volume: 0, incidents: 0 },
  { id: 'pt-03', kind: 'runner', name: 'Peace Obi', campus: 'sample-a', detail: 'Microbiology · 300L · Campus Park', status: 'pending', done: [], appliedAt: hours(3), volume: 0, incidents: 0 },
  { id: 'pt-04', kind: 'vendor', name: 'Gadget Doctor', campus: 'sample-a', detail: 'Phone repairs · Abuja Park', status: 'pending', done: ['Owner’s ID matches a selfie', 'Business registration or market permit', 'Kitchen or shop visited'], appliedAt: days(1), volume: 0, incidents: 0 },
  { id: 'pt-05', kind: 'runner', name: 'Emeka Okoro', campus: 'rsu', detail: 'Mech. Eng 300L', status: 'active', done: PARTNER_CHECKS.runner, appliedAt: days(95), tier: 'gold', rating: 4.9, volume: 312, incidents: 0 },
  { id: 'pt-06', kind: 'runner', name: 'Sotonye George', campus: 'rsu', detail: 'Biochemistry 100L', status: 'active', done: PARTNER_CHECKS.runner, appliedAt: days(6), tier: 'new', rating: 4.7, volume: 9, incidents: 0 },
  { id: 'pt-07', kind: 'runner', name: 'Tamuno Briggs', campus: 'sample-a', detail: 'Geology 200L', status: 'active', done: PARTNER_CHECKS.runner, appliedAt: days(22), tier: 'trusted', rating: 4.8, volume: 61, incidents: 0 },
  { id: 'pt-08', kind: 'runner', name: 'Ikenna Uche', campus: 'rsu', detail: 'Marine Engineering 400L', status: 'suspended', done: PARTNER_CHECKS.runner, appliedAt: days(70), tier: 'trusted', rating: 4.2, volume: 140, incidents: 2, note: 'Two broken seals in a week; under review with the ops team' },
  { id: 'pt-09', kind: 'vendor', name: 'Mama Put Kitchen', campus: 'rsu', detail: 'Food · Main Gate', status: 'active', done: PARTNER_CHECKS.vendor, appliedAt: days(100), rating: 4.6, volume: 4_210, incidents: 1 },
  { id: 'pt-10', kind: 'vendor', name: 'Campus Suya Spot', campus: 'sample-a', detail: 'Food · Campus', status: 'active', done: PARTNER_CHECKS.vendor, appliedAt: days(25), rating: 4.4, volume: 380, incidents: 0 },
  { id: 'pt-11', kind: 'vendor', name: 'Print Hub RSU', campus: 'rsu', detail: 'Printing & binding · Library annex', status: 'active', done: PARTNER_CHECKS.vendor, appliedAt: days(85), rating: 4.8, volume: 1_920, incidents: 0 },
];

// ── Content & safety ────────────────────────────────────────────────────────────────────────
export type ModKind = 'post' | 'trend' | 'comment' | 'chat' | 'listing';
export const MOD_KIND: Record<ModKind, { label: string; icon: IconName }> = {
  post: { label: 'Posts', icon: 'newspaper-outline' },
  trend: { label: 'Trends', icon: 'film-outline' },
  comment: { label: 'Comments', icon: 'chatbox-ellipses-outline' },
  chat: { label: 'Chat reports', icon: 'chatbubbles-outline' },
  listing: { label: 'Listings', icon: 'pricetags-outline' },
};

export type Appeal = { text: string; at: number; status: 'open' | 'restored' | 'upheld' };
export type ModItem = {
  id: string;
  kind: ModKind;
  campus: string;
  author: string;
  excerpt: string;
  reason: string;
  reports: number;
  at: number;
  status: 'open' | 'removed' | 'kept';
  /** Why it was taken down (shown to the author). */
  outcome?: string;
  appeal?: Appeal;
};

export const seedModeration: ModItem[] = [
  { id: 'md-01', kind: 'listing', campus: 'rsu', author: 'Seller “gadgetplug_rsu”', excerpt: 'iPhone 15 Pro Max, ₦180k, pay first and I’ll send it to your hostel tomorrow', reason: 'Scam or fraud', reports: 7, at: mins(35), status: 'open' },
  { id: 'md-02', kind: 'trend', campus: 'rsu', author: '@campus_vibez', excerpt: 'Video: “Exam questions for GES 101 leaked, DM for the full paper”', reason: 'Exam malpractice', reports: 12, at: hours(1), status: 'open' },
  { id: 'md-03', kind: 'post', campus: 'sample-a', author: 'Anonymous poll', excerpt: 'Rate the girls in Hall 3 (with photos)', reason: 'Harassment or bullying', reports: 9, at: hours(2), status: 'open' },
  { id: 'md-04', kind: 'comment', campus: 'rsu', author: '@iamdeji', excerpt: 'This lecturer is a thief and everyone knows it', reason: 'Hate or abuse', reports: 2, at: hours(4), status: 'open' },
  { id: 'md-05', kind: 'chat', campus: 'sample-a', author: 'Reported DM (Hall 5 group)', excerpt: 'Repeated messages asking for a student’s room number after being told no', reason: 'Unwanted contact', reports: 1, at: hours(5), status: 'open' },
  { id: 'md-06', kind: 'listing', campus: 'rsu', author: 'Seller “textbooks_ng”', excerpt: 'Photocopied course manuals, full set', reason: 'Copyright', reports: 3, at: hours(9), status: 'open' },
  { id: 'md-07', kind: 'post', campus: 'rsu', author: '@rsu_memes', excerpt: 'Meme about the cafeteria queue', reason: 'Spam', reports: 2, at: days(1), status: 'removed', outcome: 'Spam', appeal: { text: 'It was a joke about the queue, not spam. Nobody was named.', at: hours(10), status: 'open' } },
  { id: 'md-08', kind: 'trend', campus: 'sample-a', author: '@campus_kitchen', excerpt: 'Video: cooking jollof in the hostel kitchen', reason: 'Dangerous acts', reports: 4, at: days(2), status: 'removed', outcome: 'Dangerous acts', appeal: { text: 'The hostel allows cooking in the kitchen. The fire was a normal gas stove.', at: days(1), status: 'open' } },
  { id: 'md-09', kind: 'comment', campus: 'rsu', author: '@tega', excerpt: '“Who wants to share a taxi to Mile 1?”', reason: 'Spam', reports: 1, at: days(2), status: 'kept' },
];

export const TAKEDOWN_REASONS = ['Scam or fraud', 'Exam malpractice', 'Harassment or bullying', 'Hate or abuse', 'Nudity or sexual content', 'Copyright', 'Spam', 'Dangerous acts', 'Private information'];

// ── Money ───────────────────────────────────────────────────────────────────────────────────
export type PaymentStatus = 'held' | 'released' | 'refunded' | 'failed';
export type Payment = { id: string; campus: string; what: string; amount: number; method: 'Card' | 'Transfer' | 'USSD'; status: PaymentStatus; at: number };

export const payments: Payment[] = [
  { id: 'PSK-88213', campus: 'rsu', what: 'Order · Mama Put Kitchen', amount: 4_350, method: 'Transfer', status: 'held', at: mins(6) },
  { id: 'PSK-88207', campus: 'sample-a', what: 'Order · Campus Suya Spot', amount: 2_900, method: 'Card', status: 'held', at: mins(11) },
  { id: 'PSK-88190', campus: 'rsu', what: 'Ticket · Faculty of Science dinner', amount: 5_150, method: 'Card', status: 'released', at: mins(24) },
  { id: 'PSK-88174', campus: 'rsu', what: 'Order · Print Hub RSU', amount: 1_600, method: 'USSD', status: 'released', at: mins(40) },
  { id: 'PSK-88166', campus: 'rsu', what: 'Student market · calculator', amount: 6_100, method: 'Transfer', status: 'refunded', at: hours(1) },
  { id: 'PSK-88151', campus: 'sample-a', what: 'Order · Gadget Doctor', amount: 12_150, method: 'Card', status: 'failed', at: hours(2) },
  { id: 'PSK-88140', campus: 'rsu', what: 'Dues · Departmental dues', amount: 3_100, method: 'Transfer', status: 'released', at: hours(3) },
];

export type Refund = { id: string; campus: string; who: string; amount: number; reason: string; status: 'pending' | 'done'; at: number };
export const seedRefunds: Refund[] = [
  { id: 'rf-01', campus: 'rsu', who: 'Blessing Ogan', amount: 4_800, reason: 'Broken seal at the door (refused delivery)', status: 'pending', at: mins(50) },
  { id: 'rf-02', campus: 'sample-a', who: 'Amaka Okafor', amount: 2_250, reason: 'Store cancelled after payment', status: 'pending', at: hours(3) },
  { id: 'rf-03', campus: 'rsu', who: 'Pastor Fidelis', amount: 6_100, reason: 'Listing taken down for fraud', status: 'done', at: hours(5) },
];

export type Payout = { id: string; campus: string; batch: string; vendors: number; runners: number; count: number; status: 'scheduled' | 'sent' | 'failed'; at: number };
export const seedPayouts: Payout[] = [
  { id: 'po-01', campus: 'rsu', batch: 'Today, 6 PM', vendors: 5_120_000, runners: 610_000, count: 274, status: 'scheduled', at: hours(-3) },
  { id: 'po-02', campus: 'sample-a', batch: 'Today, 6 PM', vendors: 540_000, runners: 72_000, count: 49, status: 'scheduled', at: hours(-3) },
  { id: 'po-03', campus: 'rsu', batch: 'Yesterday, 6 PM', vendors: 4_870_000, runners: 588_000, count: 266, status: 'sent', at: hours(21) },
  { id: 'po-04', campus: 'sample-a', batch: 'Yesterday, 6 PM', vendors: 18_500, runners: 0, count: 2, status: 'failed', at: hours(21) },
];

// ── System ──────────────────────────────────────────────────────────────────────────────────
export type ServiceStatus = 'ok' | 'degraded' | 'down' | 'pending';
export type Service = { key: string; name: string; detail: string; status: ServiceStatus; latency: number; uptime: number; note: string };

export const seedServices: Service[] = [
  { key: 'api', name: 'App & API', detail: 'Supabase project (not live yet)', status: 'ok', latency: 142, uptime: 0.9996, note: 'Prototype hosting' },
  { key: 'db', name: 'Database', detail: 'Postgres with row-level security', status: 'ok', latency: 18, uptime: 0.9999, note: 'Tests pass locally' },
  { key: 'payments', name: 'Payments', detail: 'Paystack: cards, transfers, USSD', status: 'degraded', latency: 880, uptime: 0.9971, note: 'Card success rate down to 93% at SAMPLE A' },
  { key: 'sms', name: 'SMS codes', detail: 'One-time codes for sign-in', status: 'ok', latency: 2_300, uptime: 0.998, note: 'Average delivery 2.3 s' },
  { key: 'records', name: 'Records sync', detail: 'Student records from each ICTC', status: 'pending', latency: 0, uptime: 0, note: 'Waiting for the RSU ICTC link' },
  { key: 'push', name: 'Push notifications', detail: 'Expo push service', status: 'ok', latency: 310, uptime: 0.9993, note: '' },
  { key: 'media', name: 'Media & CDN', detail: 'Photos, Trends videos, library files', status: 'ok', latency: 96, uptime: 0.9998, note: '' },
];

export type AppVersion = { platform: 'Android' | 'iOS' | 'Web'; latest: string; min: string; onLatest: number; note: string };
export const seedVersions: AppVersion[] = [
  { platform: 'Android', latest: '1.4.2', min: '1.2.0', onLatest: 0.71, note: 'Most students: budget Androids' },
  { platform: 'iOS', latest: '1.4.2', min: '1.3.0', onLatest: 0.84, note: '' },
  { platform: 'Web', latest: '2026.12.04', min: '2026.12.04', onLatest: 1, note: 'Always the latest build' },
];

/** "1.4.2" vs "1.3.0": negative, zero or positive. */
export function compareVersions(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

// ── Messaging ───────────────────────────────────────────────────────────────────────────────
/** Announcements other campuses sent (RSU's come from the live announcements store). */
export type CampusNotice = { id: string; campus: string; sender: string; title: string; audience: string; reach: number; at: number; urgent?: boolean };
export const otherCampusNotices: CampusNotice[] = [
  { id: 'un-1', campus: 'sample-a', sender: 'SAMPLE A ICTC', title: 'Pilot: Campus Hub is open to Campus Park hostels', audience: 'Whole school', reach: 2_310, at: days(3) },
  { id: 'un-2', campus: 'sample-a', sender: 'SAMPLE A ICTC', title: 'Exam timetable for first semester is out', audience: 'Undergraduates', reach: 2_040, at: hours(20), urgent: true },
  { id: 'un-3', campus: 'sample-a', sender: 'SAMPLE A ICTC', title: 'Faculty of Engineering clearance week', audience: 'Faculty of Engineering', reach: 410, at: hours(7) },
];

// ── Audit ───────────────────────────────────────────────────────────────────────────────────
export type HqAudit = {
  id: string;
  at: number;
  who: string;
  section: HqSection;
  action: string;
  target: string;
  campus?: string;
  detail?: string;
  icon: IconName;
};

export const seedAudit: HqAudit[] = [
  { id: 'au-01', at: hours(3), who: 'Kunle Amadi', section: 'flags', action: 'Changed rollout', target: 'Runners & delivery', campus: 'sample-a', detail: '100% → 50%: half of hostels first', icon: 'flag' },
  { id: 'au-02', at: hours(5), who: 'Kunle Amadi', section: 'messaging', action: 'Posted a banner', target: 'Card payments may be slow tonight', campus: 'sample-a', icon: 'megaphone' },
  { id: 'au-03', at: days(1), who: 'Ifeoma Briggs', section: 'people', action: 'Suspended an account', target: 'Ibinabo Jack', campus: 'rsu', detail: 'Repeated scam listings in the student market', icon: 'ban' },
  { id: 'au-04', at: days(2), who: 'Ifeoma Briggs', section: 'chapters', action: 'Added a chapter', target: 'Sample University B', campus: 'sample-b', detail: 'Draft · every feature off', icon: 'school' },
  { id: 'au-05', at: days(2), who: 'Ifeoma Briggs', section: 'people', action: 'Granted access', target: 'SAMPLE B ICTC (invited) · ICTC portal', campus: 'sample-b', icon: 'key' },
  { id: 'au-06', at: days(3), who: 'Ifeoma Briggs', section: 'flags', action: 'Changed rollout', target: 'AI study help', campus: 'rsu', detail: '100% → 40% while answers are reviewed', icon: 'flag' },
  { id: 'au-07', at: days(6), who: 'Ifeoma Briggs', section: 'flags', action: 'Switched off', target: 'Trends', campus: 'sample-a', detail: 'Waiting for the union’s content guidelines', icon: 'flag' },
  { id: 'au-08', at: days(30), who: 'Ifeoma Briggs', section: 'money', action: 'Published settings v1', target: 'Launch fees, commission and runner shares', detail: 'Matches lib/pricing.ts', icon: 'cash' },
];
