/**
 * Departmental / association dues. Paid in-app straight to the association's verified account,
 * with an instant receipt — no cash to class reps, no hand-written receipts to lose.
 */
export type Dues = {
  id: string;
  communityId: string;
  title: string;
  session: string;
  /** Receipt number prefix */
  prefix: string;
  items: { label: string; amount: number }[];
  /** Deadline, counted from today so the demo never goes stale. */
  dueInDays: number;
  paid: number;
  members: number;
  treasurerId: string;
  /** Where last session's dues went, as published by the executives. */
  spending: { label: string; pct: number }[];
  lastSession: { session: string; collected: number };
};

export const duesList: Dues[] = [
  {
    id: 'nacoss-2026',
    communityId: 'nacoss',
    title: 'Departmental dues',
    session: '2026/2027',
    prefix: 'NACOSS',
    items: [
      { label: 'Association dues', amount: 2500 },
      { label: 'Welfare & sick-bay fund', amount: 500 },
      { label: 'Past-question bank & tutorials', amount: 500 },
    ],
    dueInDays: 18,
    paid: 1204,
    members: 1860,
    treasurerId: 'femi',
    spending: [
      { label: 'Dinner, week & events', pct: 38 },
      { label: 'Welfare & emergencies', pct: 22 },
      { label: 'Tutorials & past questions', pct: 18 },
      { label: 'Sports & games', pct: 12 },
      { label: 'Admin & printing', pct: 10 },
    ],
    lastSession: { session: '2025/2026', collected: 5_620_000 },
  },
  {
    id: 'fos-2026',
    communityId: 'faculty-science',
    title: 'Faculty dues',
    session: '2026/2027',
    prefix: 'FOS',
    items: [
      { label: 'Faculty students’ association', amount: 1500 },
      { label: 'Lab coat & safety fund', amount: 500 },
    ],
    dueInDays: 32,
    paid: 2950,
    members: 4812,
    treasurerId: 'femi',
    spending: [
      { label: 'Faculty week', pct: 34 },
      { label: 'Lab safety & first aid', pct: 26 },
      { label: 'Academic support', pct: 24 },
      { label: 'Admin & printing', pct: 16 },
    ],
    lastSession: { session: '2025/2026', collected: 8_100_000 },
  },
];

export const duesById = (id: string) => duesList.find((d) => d.id === id);
export const duesForCommunity = (communityId: string) => duesList.find((d) => d.communityId === communityId);
export const duesTotal = (d: Dues) => d.items.reduce((sum, i) => sum + i.amount, 0);
