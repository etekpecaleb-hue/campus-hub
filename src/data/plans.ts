import { FREE_DOWNLOADS_PER_MONTH } from '@/data/library';
import { PLUS_DELIVERY_DISCOUNT, PLUS_SERVICE_WAIVER_FROM, serviceFeeFor } from '@/lib/pricing';
import type { Plan } from '@/store/settings';

export type Billing = 'monthly' | 'semester';

export type PlanInfo = {
  key: Plan;
  name: string;
  tagline: string;
  /** Naira per month on monthly billing. */
  monthly: number;
  /** Naira for a whole semester (about 5 months) — priced as 4. */
  semester: number;
  perks: string[];
};

export const PLANS: PlanInfo[] = [
  {
    key: 'free',
    name: 'Free',
    tagline: 'Everything you need',
    monthly: 0,
    semester: 0,
    perks: ['Order, chat, post & join communities', `${FREE_DOWNLOADS_PER_MONTH} library downloads a month`, 'Data Saver — free for everyone'],
  },
  {
    key: 'plus',
    name: 'Plus',
    tagline: 'Pays for itself',
    monthly: 800,
    semester: 3200,
    perks: ['No service fee from ₦3k', `₦${PLUS_DELIVERY_DISCOUNT} off every delivery`, 'Unlimited library downloads', 'Fewer ads · profile themes'],
  },
  {
    key: 'max',
    name: 'Max',
    tagline: 'The full campus life',
    monthly: 2000,
    semester: 8000,
    perks: ['Zero service fees, free delivery', 'No ads · priority runners at rush hour', 'Event presales, no booking fees', 'AI study help on every past question'],
  },
];

export const planInfo = (key: Plan) => PLANS.find((p) => p.key === key) ?? PLANS[0];

export function planPrice(p: PlanInfo, billing: Billing) {
  return billing === 'monthly' ? p.monthly : p.semester;
}

/** What one month costs when you pay by semester. */
export const semesterMonthly = (p: PlanInfo) => Math.round(p.semester / 5);

/** Feature × plan table. Short values so it still fits three columns on a phone. */
export const COMPARISON: { feature: string; values: [string, string, string] }[] = [
  { feature: 'Service fee per order', values: ['₦50–₦150', `Free from ₦${PLUS_SERVICE_WAIVER_FROM / 1000}k`, 'Always free'] },
  { feature: 'Delivery', values: ['Vendor price', `₦${PLUS_DELIVERY_DISCOUNT} off`, 'Free'] },
  { feature: 'Event booking fee', values: ['₦50–₦150', `Free from ₦${PLUS_SERVICE_WAIVER_FROM / 1000}k`, 'Always free'] },
  { feature: 'Library downloads', values: [`${FREE_DOWNLOADS_PER_MONTH} a month`, 'Unlimited', 'Unlimited'] },
  { feature: 'AI study help', values: ['—', '—', '✓'] },
  { feature: 'Event presales', values: ['—', '—', '24h early'] },
  { feature: 'Runners at rush hour', values: ['Standard', 'Standard', 'Priority'] },
  { feature: 'Ads', values: ['Some', 'Fewer', 'None'] },
  { feature: 'Profile themes & badge', values: ['—', '✓', '✓'] },
  { feature: 'Data Saver', values: ['✓', '✓', '✓'] },
];

export const FAQ: { q: string; a: string }[] = [
  {
    q: 'Can I cancel anytime?',
    a: 'Yes. Cancel from your profile and you keep the plan until the end of the period you paid for. No calls, no forms.',
  },
  {
    q: 'Do vendors charge me more if I’m on Plus or Max?',
    a: 'Never. Vendors pay the same commission whatever your plan — the fees you skip are covered by your subscription, not by higher prices.',
  },
  {
    q: 'Is Data Saver a paid feature?',
    a: 'No, and it never will be. Lighter images, queued messages and offline tickets work on every plan, because bad network isn’t a luxury problem.',
  },
  {
    q: 'Can I pay by transfer or USSD?',
    a: 'Yes — card, bank transfer and USSD all work. Semester plans are the easiest way to pay once and forget it.',
  },
  {
    q: 'Is there a way to get Plus free?',
    a: 'Invite friends: when three of them verify as students, you get a month of Plus on us.',
  },
];

/** Average delivery fee across campus vendors (₦300–₦500). */
const AVG_DELIVERY = 450;
const WEEKS_PER_MONTH = 4.3;

export type MonthlyCost = { fees: number; subscription: number; total: number };

/** Honest monthly cost of each plan for a student's habits — Free wins for light users, and we say so. */
export function monthlyCost(plan: Plan, ordersPerWeek: number, deliveriesPerWeek: number, basket: number): MonthlyCost {
  const service = serviceFeeFor(basket);
  const serviceWaived = plan === 'max' || (plan === 'plus' && basket >= PLUS_SERVICE_WAIVER_FROM);
  const delivery = plan === 'max' ? 0 : plan === 'plus' ? AVG_DELIVERY - PLUS_DELIVERY_DISCOUNT : AVG_DELIVERY;
  const fees = Math.round((ordersPerWeek * (serviceWaived ? 0 : service) + deliveriesPerWeek * delivery) * WEEKS_PER_MONTH);
  const subscription = planInfo(plan).monthly;
  return { fees, subscription, total: fees + subscription };
}
