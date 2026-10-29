import { create } from 'zustand';

import { vendorById } from '@/data/vendors';
import { RUNNER_NO_SHOW_FEE, runnerPay } from '@/lib/pricing';

/** A delivery waiting for a runner. The code is the student's — shown here only for the prototype. */
export type RunnerJob = {
  id: string;
  vendorId: string;
  student: string;
  drop: string;
  dropDetail: string;
  items: number;
  /** Delivery fee the student paid upfront; the runner gets runnerPay(fee). */
  fee: number;
  distanceM: number;
  code: string;
};

export type JobStage = 'to_pickup' | 'to_drop';

export type RunnerEntry = { id: string; kind: 'drop' | 'no_show' | 'withdrawal'; title: string; amount: number; at: number };

type ActiveJob = { job: RunnerJob; stage: JobStage; waitingSince?: number };

type RunnerState = {
  online: boolean;
  wallet: number;
  available: RunnerJob[];
  active?: ActiveJob;
  history: RunnerEntry[];
  setOnline: (online: boolean) => void;
  accept: (id: string) => void;
  pickedUp: () => void;
  /** True when the student's code matches — that one code pays the runner and the vendor. */
  deliver: (code: string) => boolean;
  startWaiting: () => void;
  noShow: () => void;
  withdraw: () => number;
};

const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
const min = 60_000;

const DROPS = [
  { drop: 'Amina Hall', dropDetail: 'Block C gate' },
  { drop: 'Kuti Hall', dropDetail: 'Porter’s lodge' },
  { drop: 'Bello Hall', dropDetail: 'Main entrance' },
  { drop: 'Library', dropDetail: 'Ground floor lobby' },
  { drop: 'Faculty of Science', dropDetail: 'LT 2 entrance' },
];
const STUDENTS = ['Tobi A.', 'Ngozi E.', 'Seyi B.', 'Ada N.', 'Chidi O.', 'Zainab B.', 'Femi A.'];
const PICKUP_VENDORS = ['iya-basira', 'grill-masters', 'campus-brew', 'mama-t', 'printpro', 'freshmart'];

let counter = 0;
function newJob(): RunnerJob {
  counter += 1;
  const vendorId = PICKUP_VENDORS[counter % PICKUP_VENDORS.length];
  const where = DROPS[(counter * 3) % DROPS.length];
  return {
    id: `CH-${5100 + counter * 7}`,
    vendorId,
    student: STUDENTS[(counter * 5) % STUDENTS.length],
    ...where,
    items: 1 + (counter % 3),
    fee: vendorById(vendorId)?.deliveryFee || 400,
    distanceM: 350 + ((counter * 170) % 650),
    code: digits(4),
  };
}

const now = Date.now();
const seedHistory: RunnerEntry[] = [
  { id: 'h1', kind: 'drop', title: 'Iya Basira’s Kitchen → Amina Hall', amount: runnerPay(500), at: now - 38 * min },
  { id: 'h2', kind: 'drop', title: 'Campus Brew → Library', amount: runnerPay(400), at: now - 74 * min },
  { id: 'h3', kind: 'no_show', title: 'Mama T Snacks → Kuti Hall (no-show)', amount: RUNNER_NO_SHOW_FEE, at: now - 110 * min },
  { id: 'h4', kind: 'drop', title: 'Grill Masters Suya → Bello Hall', amount: runnerPay(500), at: now - 150 * min },
  { id: 'h5', kind: 'drop', title: 'PrintPro Hub → Faculty of Science', amount: runnerPay(300), at: now - 190 * min },
];

export const useRunner = create<RunnerState>((set, get) => ({
  online: true,
  wallet: seedHistory.reduce((n, h) => n + h.amount, 0),
  available: [newJob(), newJob(), newJob(), newJob()],
  active: undefined,
  history: seedHistory,

  setOnline: (online) => set({ online }),
  accept: (id) =>
    set((s) => {
      const job = s.available.find((j) => j.id === id);
      if (!job || s.active || !s.online) return s;
      return { active: { job, stage: 'to_pickup' }, available: s.available.filter((j) => j.id !== id) };
    }),
  pickedUp: () => set((s) => (s.active ? { active: { ...s.active, stage: 'to_drop' } } : s)),
  deliver: (code) => {
    const active = get().active;
    if (!active || code !== active.job.code) return false;
    const vendor = vendorById(active.job.vendorId);
    const pay = runnerPay(active.job.fee);
    set((s) => ({
      active: undefined,
      wallet: s.wallet + pay,
      history: [{ id: `h-${Date.now()}`, kind: 'drop', title: `${vendor?.name ?? 'Vendor'} → ${active.job.drop}`, amount: pay, at: Date.now() }, ...s.history],
      // Keep the queue alive in the prototype.
      available: [...s.available, newJob()],
    }));
    return true;
  },
  startWaiting: () => set((s) => (s.active ? { active: { ...s.active, waitingSince: Date.now() } } : s)),
  noShow: () => {
    const active = get().active;
    if (!active) return;
    const vendor = vendorById(active.job.vendorId);
    set((s) => ({
      active: undefined,
      wallet: s.wallet + RUNNER_NO_SHOW_FEE,
      history: [
        { id: `h-${Date.now()}`, kind: 'no_show', title: `${vendor?.name ?? 'Vendor'} → ${active.job.drop} (no-show)`, amount: RUNNER_NO_SHOW_FEE, at: Date.now() },
        ...s.history,
      ],
      available: [...s.available, newJob()],
    }));
  },
  withdraw: () => {
    const amount = get().wallet;
    if (amount <= 0) return 0;
    set((s) => ({ wallet: 0, history: [{ id: `h-${Date.now()}`, kind: 'withdrawal', title: 'Withdrawal to your bank', amount: -amount, at: Date.now() }, ...s.history] }));
    return amount;
  },
}));
