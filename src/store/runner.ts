import { create } from 'zustand';

import { dropSpots } from '@/data/campus';
import { BADGES, isEdible, runnerById, tierOf } from '@/data/runners';
import { vendorById } from '@/data/vendors';
import { RUNNER_NO_SHOW_FEE, runnerPay } from '@/lib/pricing';
import { walkRoute } from '@/lib/walk';

/** The signed-in runner in the prototype. Their badge sets the share of each fee they keep. */
export const RUNNER_ID = 'emeka';
export const runnerProfile = runnerById(RUNNER_ID)!;
export const runnerTier = tierOf(runnerProfile);
export const myPay = (fee: number) => runnerPay(fee, BADGES[runnerTier].share);

/** A delivery waiting for a runner. The seal and code are the student's — shown here only for the prototype. */
export type RunnerJob = {
  id: string;
  vendorId: string;
  student: string;
  /** The drop spot (data/campus) — for the map and the route. */
  dropSpotId: string;
  drop: string;
  dropDetail: string;
  items: number;
  /** Delivery fee the student paid upfront; the runner gets their badge's share of it (myPay). */
  fee: number;
  /** Along the campus paths, from the store to the drop spot. */
  distanceM: number;
  code: string;
  /** Number on the tamper-evident seal the vendor puts on the bag. */
  seal: string;
  /** Food or drinks — only Trusted runners and above can take these. */
  food: boolean;
};

export type JobStage = 'to_pickup' | 'to_drop';

export type RunnerEntry = { id: string; kind: 'drop' | 'no_show' | 'withdrawal'; title: string; amount: number; at: number };

type ActiveJob = { job: RunnerJob; stage: JobStage; waitingSince?: number };

type RunnerState = {
  online: boolean;
  wallet: number;
  available: RunnerJob[];
  active?: ActiveJob;
  /** A job this runner offered to take, while the student chooses. */
  offered?: string;
  history: RunnerEntry[];
  setOnline: (online: boolean) => void;
  /** Offer to take a job. The student picks from the runners who offer (or we pick for them). */
  offer: (id: string) => void;
  /** The runner scanned the seal at the counter: the trip starts and the bag is logged to them. */
  pickedUp: () => void;
  /** The student scanned the seal and confirmed it intact — that pays the runner and the vendor. */
  sealConfirmed: () => void;
  /** Fallback when the student's phone can't scan: true when their code matches. */
  deliver: (code: string) => boolean;
  startWaiting: () => void;
  noShow: () => void;
  withdraw: () => number;
};

const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
const SEAL_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const sealNumber = () => `${Array.from({ length: 3 }, () => SEAL_LETTERS[Math.floor(Math.random() * SEAL_LETTERS.length)]).join('')}-${digits(3)}`;
const min = 60_000;

/** Students' drop spots — the same list checkout offers. */
const DROPS = dropSpots;
const STUDENTS = ['Tobi A.', 'Ngozi E.', 'Seyi B.', 'Ada N.', 'Chidi O.', 'Zainab B.', 'Femi A.'];
const PICKUP_VENDORS = ['iya-basira', 'grill-masters', 'campus-brew', 'mama-t', 'printpro', 'freshmart'];

let counter = 0;
function newJob(): RunnerJob {
  counter += 1;
  const vendorId = PICKUP_VENDORS[counter % PICKUP_VENDORS.length];
  const spot = DROPS[(counter * 3) % DROPS.length];
  const vendor = vendorById(vendorId);
  const route = vendor ? walkRoute(vendor.placeId, spot.placeId) : undefined;
  return {
    id: `CH-${5100 + counter * 7}`,
    vendorId,
    student: STUDENTS[(counter * 5) % STUDENTS.length],
    dropSpotId: spot.id,
    drop: spot.label,
    dropDetail: spot.detail,
    items: 1 + (counter % 3),
    fee: vendor?.deliveryFee || 400,
    distanceM: route ? Math.max(50, Math.round(route.metres / 10) * 10) : 500,
    code: digits(4),
    seal: sealNumber(),
    food: !!vendor && isEdible(vendor.category),
  };
}

const now = Date.now();
const seedHistory: RunnerEntry[] = [
  { id: 'h1', kind: 'drop', title: 'Iya Basira’s Kitchen → Hostel A', amount: myPay(500), at: now - 38 * min },
  { id: 'h2', kind: 'drop', title: 'Campus Brew → Library', amount: myPay(400), at: now - 74 * min },
  { id: 'h3', kind: 'no_show', title: 'Mama T Snacks → Hostel B (no-show)', amount: RUNNER_NO_SHOW_FEE, at: now - 110 * min },
  { id: 'h4', kind: 'drop', title: 'Grill Masters Suya → Hostel C', amount: myPay(500), at: now - 150 * min },
  { id: 'h5', kind: 'drop', title: 'PrintPro Hub → Faculty of Science', amount: myPay(300), at: now - 190 * min },
];

export const useRunner = create<RunnerState>((set, get) => ({
  online: true,
  wallet: seedHistory.reduce((n, h) => n + h.amount, 0),
  available: [newJob(), newJob(), newJob(), newJob()],
  active: undefined,
  history: seedHistory,

  // Going offline withdraws a pending offer.
  setOnline: (online) => set(online ? { online } : { online, offered: undefined }),
  offer: (id) => {
    const s = get();
    if (s.active || s.offered || !s.online) return;
    set({ offered: id });
    // Prototype: the student (or "Pick for me") chooses this runner a moment later.
    setTimeout(() => {
      set((now) => {
        const job = now.available.find((j) => j.id === id);
        if (now.offered !== id || !job || now.active || !now.online) return { offered: undefined };
        return { offered: undefined, active: { job, stage: 'to_pickup' }, available: now.available.filter((j) => j.id !== id) };
      });
    }, 2200);
  },
  pickedUp: () => set((s) => (s.active ? { active: { ...s.active, stage: 'to_drop' } } : s)),
  sealConfirmed: () => {
    const active = get().active;
    if (!active || active.stage !== 'to_drop') return;
    const vendor = vendorById(active.job.vendorId);
    const pay = myPay(active.job.fee);
    set((s) => ({
      active: undefined,
      wallet: s.wallet + pay,
      history: [{ id: `h-${Date.now()}`, kind: 'drop', title: `${vendor?.name ?? 'Vendor'} → ${active.job.drop}`, amount: pay, at: Date.now() }, ...s.history],
      // Keep the queue alive in the prototype.
      available: [...s.available, newJob()],
    }));
  },
  deliver: (code) => {
    const active = get().active;
    if (!active || active.stage !== 'to_drop' || code !== active.job.code) return false;
    get().sealConfirmed();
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
