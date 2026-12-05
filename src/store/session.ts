import { Platform } from 'react-native';
import { create } from 'zustand';

/** `ops` is Campus Hub's own team (the ops console); it isn't listed on the public website. */
/** `ictc` and `sug` are the university's own portals (IT centre, students' unions). */
/** `hq` is CaChi HQ, the company console above every campus; like `ops`, it isn't on the public website. */
export type Portal = 'student' | 'vendor' | 'runner' | 'staff' | 'ictc' | 'sug' | 'ops' | 'hq';

export const PORTAL_HOME = { student: '/', vendor: '/business', runner: '/runner', staff: '/staff', ictc: '/ictc', sug: '/sug', ops: '/ops', hq: '/hq' } as const;

/** Who is shopping in the shared app (Market, checkout, orders): a student, or a lecturer or staff member. */
export type Buyer = 'student' | 'staff';

type Signed = Record<Portal, boolean>;
/** `guest`: looking around without an account (a visitor, a parent, someone seeking admission). */
type Saved = Signed & { as: Buyer; guest: boolean };

type SessionState = Saved & {
  signIn: (portal: Portal) => void;
  signOut: (portal: Portal) => void;
  /** Switch the shared app between your student and staff accounts (you need to be signed in to it). */
  shopAs: (buyer: Buyer) => void;
  /** Explore without an account: the map, events and stores open; student spaces stay locked. */
  enterGuest: () => void;
  leaveGuest: () => void;
};

const KEY = 'campus-hub-session';

/**
 * On the web the site opens on the landing page until you log in to a portal, and stays logged in
 * across refreshes (localStorage). Phones skip the website, so the student app starts signed in.
 */
function load(): Saved {
  const fallback: Saved = { student: Platform.OS !== 'web', vendor: false, runner: false, staff: false, ictc: false, sug: false, ops: false, hq: false, as: 'student', guest: false };
  if (Platform.OS !== 'web') return fallback;
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    return { ...fallback, ...saved };
  } catch {
    return fallback;
  }
}

function save({ student, vendor, runner, staff, ictc, sug, ops, hq, as, guest }: Saved) {
  if (Platform.OS !== 'web') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ student, vendor, runner, staff, ictc, sug, ops, hq, as, guest }));
  } catch {
    // Private mode or storage disabled: the session just won't survive a refresh.
  }
}

export const useSession = create<SessionState>((set, get) => ({
  ...load(),
  signIn: (portal) => {
    // Logging in as staff (or as a student) makes that the account you shop with, and ends guest mode.
    set(portal === 'staff' || portal === 'student' ? { [portal]: true, as: portal, guest: false } : { [portal]: true });
    save(get());
  },
  signOut: (portal) => {
    set(portal === 'staff' ? { staff: false, as: 'student' } : { [portal]: false });
    save(get());
  },
  shopAs: (as) => {
    if (!get()[as]) return;
    set({ as });
    save(get());
  },
  enterGuest: () => {
    set({ guest: true });
    save(get());
  },
  leaveGuest: () => {
    set({ guest: false });
    save(get());
  },
}));

/** Exploring as a guest: guest mode is on and nobody is signed in to the student or staff app. */
export const useGuest = () => useSession((s) => s.guest && !s.student && !s.staff);

/** True while the shared app is being used by a lecturer or staff member. */
export const useStaffMode = () => useSession((s) => s.as === 'staff' && s.staff);
