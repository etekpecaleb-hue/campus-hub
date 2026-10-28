/** Mock data for the vendor dashboard — signed in as Iya Basira's Kitchen. */

export const BUSINESS_VENDOR_ID = 'iya-basira';

export const owner = {
  name: 'Basirat Adewale',
  firstName: 'Iya Basira',
  initials: 'BA',
  role: 'Owner',
  phone: '+234 803 ••• 4417',
};

export const bank = { name: 'GTBank', account: '•••• 2187', holder: 'Iya Basira’s Kitchen Ltd' };

/** Campus Hub's cut on food orders (see the revenue model). */
export const COMMISSION_RATE = 0.06;

/** Last 7 days of sales (₦) and orders — today last. */
export const weekSales = [
  { day: 'Thu', sales: 48200, orders: 21 },
  { day: 'Fri', sales: 61400, orders: 27 },
  { day: 'Sat', sales: 39800, orders: 17 },
  { day: 'Sun', sales: 28600, orders: 12 },
  { day: 'Mon', sales: 57300, orders: 25 },
  { day: 'Tue', sales: 66900, orders: 29 },
  { day: 'Wed', sales: 52400, orders: 23 },
];

/** Orders per hour today (8am → 9pm): the lunch spike is why pre-orders matter. */
export const hourly = [
  { hour: '8a', orders: 1 },
  { hour: '9a', orders: 2 },
  { hour: '10a', orders: 2 },
  { hour: '11a', orders: 4 },
  { hour: '12p', orders: 9 },
  { hour: '1p', orders: 14 },
  { hour: '2p', orders: 11 },
  { hour: '3p', orders: 5 },
  { hour: '4p', orders: 3 },
  { hour: '5p', orders: 4 },
  { hour: '6p', orders: 8 },
  { hour: '7p', orders: 10 },
  { hour: '8p', orders: 6 },
  { hour: '9p', orders: 2 },
];

export const topItems = [
  { itemId: 'ib-jollof', name: 'Jollof Rice & Chicken', emoji: '🍛', sold: 84, revenue: 210000 },
  { itemId: 'ib-amala', name: 'Amala, Ewedu & Gbegiri', emoji: '🥣', sold: 61, revenue: 109800 },
  { itemId: 'ib-ofada', name: 'Ofada Rice & Ayamase', emoji: '🌶️', sold: 38, revenue: 106400 },
  { itemId: 'ib-dodo', name: 'Dodo (Fried Plantain)', emoji: '🍌', sold: 97, revenue: 48500 },
];

export const customerMix = [
  { label: 'Amina Hall', share: 0.34 },
  { label: 'Kuti Hall', share: 0.22 },
  { label: 'Faculty of Science', share: 0.18 },
  { label: 'Bello Hall', share: 0.14 },
  { label: 'Other', share: 0.12 },
];

export const reviews = [
  { name: 'Amaka O.', stars: 5, text: 'Best jollof on campus. Pre-ordered after class and it was ready on time 🔥', when: '2h' },
  { name: 'Seyi B.', stars: 4, text: 'Amala was great, delivery took a bit long during lunch rush.', when: '1d' },
  { name: 'Dayo B.', stars: 5, text: 'Portions are generous and the dodo is always fresh.', when: '2d' },
];

export type AdPlanId = 'spotlight' | 'boost' | 'headliner';

export const adPlans: { id: AdPlanId; name: string; price: number; perks: string[] }[] = [
  { id: 'spotlight', name: 'Spotlight', price: 5000, perks: ['Sponsored spot in Food for 7 days', '1 promoted feed post a week', 'Views & taps report'] },
  { id: 'boost', name: 'Boost', price: 12000, perks: ['Sponsored spot all month', '3 promoted feed posts a week', 'Target by hostel or area', 'Orders-from-ads report'] },
  {
    id: 'headliner',
    name: 'Headliner',
    price: 30000,
    perks: ['Top position + home-screen banner', 'Daily promoted posts', 'Target hostel, faculty, level & time of day', '1 push notification a month'],
  },
];

/** This month's results for the active Boost campaign. */
export const adResults = {
  plan: 'boost' as AdPlanId,
  spent: 12000,
  views: 4200,
  taps: 310,
  orders: 52,
  sales: 156000,
  topHostel: 'Amina Hall',
  bestSlot: '12–2pm',
  daily: [320, 410, 380, 520, 610, 700, 760, 500],
};

export type Payout = { id: string; date: string; gross: number; orders: number; adFees: number; status: 'Paid' | 'Processing' };

export const payouts: Payout[] = [
  { id: 'po-1029', date: 'Tue 27 Oct', gross: 66900, orders: 29, adFees: 0, status: 'Paid' },
  { id: 'po-1028', date: 'Mon 26 Oct', gross: 57300, orders: 25, adFees: 0, status: 'Paid' },
  { id: 'po-1027', date: 'Sun 25 Oct', gross: 28600, orders: 12, adFees: 0, status: 'Paid' },
  { id: 'po-1026', date: 'Sat 24 Oct', gross: 39800, orders: 17, adFees: 0, status: 'Paid' },
  { id: 'po-1025', date: 'Fri 23 Oct', gross: 61400, orders: 27, adFees: 12000, status: 'Paid' },
];

export const staff = [
  { name: 'Basirat Adewale', role: 'Owner', initials: 'BA' },
  { name: 'Kunle (Cashier)', role: 'Orders & handover', initials: 'KC' },
  { name: 'Mary (Kitchen)', role: 'Menu & stock', initials: 'MK' },
];

/** Students who might order — used when simulating new orders. */
export const customers = [
  { name: 'Tobi A.', hostel: 'Amina Hall · Block C' },
  { name: 'Ngozi E.', hostel: 'Kuti Hall' },
  { name: 'Chidi O.', hostel: 'Faculty of Science' },
  { name: 'Zainab B.', hostel: 'Bello Hall' },
  { name: 'Seyi B.', hostel: 'Amina Hall · Block A' },
  { name: 'Ada N.', hostel: 'Library' },
  { name: 'Tunde A.', hostel: 'Kuti Hall' },
];
