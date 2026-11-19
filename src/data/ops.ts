import type { OrderStatus } from '@/store/orders';

/**
 * The ops console's view of the campus: what Campus Hub's own team at RSU sees. Orders from other
 * students are seeded here; the signed-in student's real orders join them, so acting on one (a refund,
 * a reassigned runner) shows up in the student app. Names are placeholders.
 */
const now = Date.now();
const ago = (minutes: number) => now - minutes * 60_000;

/** Campus Hub's team member signed in to the ops console. */
export const opsMe = { name: 'Ebere Wokoma', initials: 'EW', role: 'Campus operations lead · RSU' };

export type CampusOrder = {
  id: string;
  vendorId: string;
  student: string;
  /** Where it's going, or "Pickup at …". */
  spot: string;
  runnerId?: string;
  status: OrderStatus;
  total: number;
  delivery: boolean;
  /** Device timestamp. */
  placedAt: number;
  /** What the student was told to expect, in minutes. */
  promisedMins: number;
  items: string;
  seal?: string;
  /** The signed-in student's own order (lives in the orders store). */
  mine?: boolean;
};

export const campusOrders: CampusOrder[] = [
  { id: 'CH-5307', vendorId: 'iya-basira', student: 'Daniel A.', spot: 'Kuti Hall · Porter’s lodge', runnerId: 'tunde', status: 'on_the_way', total: 3650, delivery: true, placedAt: ago(52), promisedMins: 30, items: 'Jollof Rice & Chicken ×2', seal: 'KTR-418' },
  { id: 'CH-5311', vendorId: 'grill-masters', student: 'Esther N.', spot: 'Amina Hall · Block C gate', runnerId: 'ifeoma', status: 'on_the_way', total: 2900, delivery: true, placedAt: ago(24), promisedMins: 30, items: 'Beef suya ×2, Zobo', seal: 'GMS-207' },
  { id: 'CH-5314', vendorId: 'campus-brew', student: 'Kemi A.', spot: 'Library · Ground floor lobby', status: 'preparing', total: 1800, delivery: true, placedAt: ago(9), promisedMins: 20, items: 'Iced coffee ×2' },
  { id: 'CH-5316', vendorId: 'mama-t', student: 'Samuel B.', spot: 'Bello Hall · Main entrance', status: 'accepted', total: 2450, delivery: true, placedAt: ago(6), promisedMins: 35, items: 'Fried Rice & Turkey' },
  { id: 'CH-5318', vendorId: 'printpro', student: 'Precious A.', spot: 'Pickup at PrintPro', status: 'ready', total: 1200, delivery: false, placedAt: ago(14), promisedMins: 15, items: 'Printing · 40 pages, spiral binding' },
  { id: 'CH-5319', vendorId: 'freshmart', student: 'Blessing O.', spot: 'Faculty of Science · LT 2 entrance', status: 'placed', total: 5300, delivery: true, placedAt: ago(2), promisedMins: 40, items: 'Bottled water ×12, tissue, biscuits' },
];

/** Today so far (the live orders above come on top). */
export const today = { orders: 214, gmv: 486_300, serviceFees: 21_400, commission: 29_180, ads: 8_000, runnersOnline: 23, onTime: 0.93, avgMins: 27, newStudents: 38 };

export const ordersByHour = [
  { label: '7am', value: 9 },
  { label: '8', value: 21 },
  { label: '9', value: 17 },
  { label: '10', value: 14 },
  { label: '11', value: 26 },
  { label: '12', value: 41 },
  { label: '1pm', value: 48 },
  { label: '2', value: 38 },
];

export const ordersByHall = [
  { label: 'Amina Hall', share: 0.31 },
  { label: 'Kuti Hall', share: 0.24 },
  { label: 'Faculty of Science', share: 0.18 },
  { label: 'Bello Hall', share: 0.15 },
  { label: 'Library', share: 0.12 },
];

export type IncidentKind = 'broken_seal' | 'late' | 'wrong_item' | 'unwell' | 'other';

export type Incident = {
  id: string;
  orderId: string;
  kind: IncidentKind;
  title: string;
  detail: string;
  student: string;
  vendorId?: string;
  runnerId?: string;
  at: number;
  status: 'open' | 'resolved';
  outcome?: string;
};

export const seedIncidents: Incident[] = [
  {
    id: 'inc-1',
    orderId: 'CH-5298',
    kind: 'broken_seal',
    title: 'Seal broken at the door',
    detail: 'Student refused the bag: seal QKT-203 was torn. Refunded ₦3,450 automatically; nobody was paid.',
    student: 'Blessing O.',
    vendorId: 'grill-masters',
    runnerId: 'uche',
    at: ago(35),
    status: 'open',
  },
  { id: 'inc-2', orderId: 'CH-5307', kind: 'late', title: 'Running 22 minutes late', detail: 'Promised in 30 min, now at 52. The student asked support for an update.', student: 'Daniel A.', vendorId: 'iya-basira', runnerId: 'tunde', at: ago(8), status: 'open' },
  { id: 'inc-3', orderId: 'CH-5280', kind: 'wrong_item', title: 'Wrong item in the bag', detail: 'Ordered Jollof Rice, got Fried Rice. Photo attached by the student.', student: 'Kemi A.', vendorId: 'mama-t', at: ago(70), status: 'open' },
];

export type ApplicationKind = 'vendor' | 'runner' | 'staff' | 'student';

export type Application = {
  id: string;
  kind: ApplicationKind;
  name: string;
  detail: string;
  at: number;
  /** Checks ticked so far. */
  done: string[];
  status: 'new' | 'approved' | 'rejected';
};

/** What has to be true before someone goes live. */
export const CHECKS: Record<ApplicationKind, string[]> = {
  vendor: ['Stall visited and photographed', 'Menu and prices checked', 'Payout account in the owner’s name'],
  runner: ['Student ID matches the selfie', 'Seal and food-safety training passed', 'Phone number verified'],
  staff: ['Staff ID confirmed with the registry', 'University email confirmed'],
  student: ['Name matches the ID card', 'Photo matches the selfie', 'Matric number looks right'],
};

export const seedApplications: Application[] = [
  { id: 'app-v1', kind: 'vendor', name: 'Mama Nkechi Pepper Soup', detail: 'Food · near Kuti Hall · pickup and delivery', at: ago(60 * 20), done: ['Stall visited and photographed'], status: 'new' },
  { id: 'app-r1', kind: 'runner', name: 'Samuel Briggs', detail: 'Civil Engineering · 300L · on foot', at: ago(60 * 5), done: ['Phone number verified'], status: 'new' },
  { id: 'app-r2', kind: 'runner', name: 'Joy Ikiriko', detail: 'Biochemistry · 200L · bicycle', at: ago(90), done: [], status: 'new' },
  { id: 'app-s1', kind: 'staff', name: 'Mr. Tamuno Harry', detail: 'Non-teaching staff · Bursary · tamuno.harry@rsu.edu.ng', at: ago(60 * 3), done: ['University email confirmed'], status: 'new' },
  { id: 'app-i1', kind: 'student', name: 'Precious Amadi', detail: 'No school email yet — ID card and selfie · Law 100L', at: ago(40), done: [], status: 'new' },
];

export type ReportKind = 'post' | 'clip' | 'comment' | 'message' | 'account' | 'group';

export type Report = {
  id: string;
  kind: ReportKind;
  /** The post, clip, comment or person reported. */
  targetId?: string;
  /** Whose content it is. */
  who: string;
  excerpt: string;
  reason: string;
  /** How many people reported it. */
  count: number;
  at: number;
  status: 'open' | 'removed' | 'suspended' | 'dismissed';
};

export const seedReports: Report[] = [
  { id: 'rep-1', kind: 'account', targetId: 'campus-rewards', who: 'Campus Hub Rewards 🎁', excerpt: '“Your number won ₦50,000… send us the 6-digit code and pay a ₦2,000 processing fee”', reason: 'Scam or fraud', count: 14, at: ago(50), status: 'open' },
  { id: 'rep-2', kind: 'post', who: 'An unverified account', excerpt: '“CSC 305 expo available 👀 DM for price, 100% sure”', reason: 'Exam malpractice', count: 6, at: ago(25), status: 'open' },
  { id: 'rep-3', kind: 'comment', who: 'A student', excerpt: '“Nobody wants your ugly face here 😂”', reason: 'Bullying or harassment', count: 2, at: ago(15), status: 'open' },
];

export type SupportMessage = { from: 'student' | 'agent'; text: string; at: number };

export type SupportThread = { id: string; student: string; topic: string; orderId?: string; at: number; messages: SupportMessage[]; status: 'open' | 'solved' };

export const seedThreads: SupportThread[] = [
  {
    id: 'sup-1',
    student: 'Daniel A.',
    topic: 'Order CH-5307 is late',
    orderId: 'CH-5307',
    at: ago(9),
    messages: [{ from: 'student', text: 'My food was meant to come 20 minutes ago 😩 where is the runner?', at: ago(9) }],
    status: 'open',
  },
  {
    id: 'sup-2',
    student: 'Esther N.',
    topic: 'Charged twice',
    at: ago(31),
    messages: [
      { from: 'student', text: 'I was charged twice for one Campus Brew order this morning.', at: ago(31) },
      { from: 'agent', text: 'Sorry about that, Esther — checking with the bank now.', at: ago(28) },
      { from: 'student', text: 'Ok thank you, it’s ₦1,800 extra.', at: ago(27) },
    ],
    status: 'open',
  },
];

/** Today's money for each store and runner (paid out together at the end of the day). */
export const vendorDay = [
  { vendorId: 'iya-basira', orders: 58, gross: 142_800 },
  { vendorId: 'grill-masters', orders: 41, gross: 98_400 },
  { vendorId: 'campus-brew', orders: 63, gross: 61_200 },
  { vendorId: 'mama-t', orders: 22, gross: 47_300 },
  { vendorId: 'printpro', orders: 19, gross: 18_900 },
  { vendorId: 'freshmart', orders: 11, gross: 42_100 },
];

export const runnerDay = [
  { runnerId: 'ifeoma', deliveries: 19, fees: 7_600, tips: 1_500 },
  { runnerId: 'emeka', deliveries: 15, fees: 6_000, tips: 800 },
  { runnerId: 'tunde', deliveries: 12, fees: 4_800, tips: 300 },
  { runnerId: 'ada', deliveries: 9, fees: 3_600, tips: 0 },
  { runnerId: 'uche', deliveries: 4, fees: 1_600, tips: 0 },
];

/** A payout that bounced — the reason the payout-account change needs a PIN and a BVN check. */
export const failedPayout = { vendorId: 'mama-t', reason: 'The account name doesn’t match the business owner' };
