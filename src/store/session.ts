import { Platform } from 'react-native';
import { create } from 'zustand';

/** `ops` is Campus Hub's own team (the ops console); it isn't listed on the public website. */
export type Portal = 'student' | 'vendor' | 'runner' | 'staff' | 'ops';

export const PORTAL_HOME = { student: '/', vendor: '/business', runner: '/runner', staff: '/staff', ops: '/ops' } as const;

/** Who is shopping in the shared app (Market, checkout, orders): a student, or a lecturer or staff member. */
export type Buyer = 'student' | 'staff';

type Signed = Record<Portal, boolean>;
type Saved = Signed & { as: Buyer };

type SessionState = Saved & {
  signIn: (portal: Portal) => void;
  signOut: (portal: Portal) => void;
  /** Switch the shared app between your student and staff accounts (you need to be signed in to it). */
  shopAs: (buyer: Buyer) => void;
};

const KEY = 'campus-hub-session';

/**
 * On the web the site opens on the landing page until you log in to a portal, and stays logged in
 * across refreshes (localStorage). Phones skip the website, so the student app starts signed in.
 */
function load(): Saved {
  const fallback: Saved = { student: Platform.OS !== 'web', vendor: false, runner: false, staff: false, ops: false, as: 'student' };
  if (Platform.OS !== 'web') return fallback;
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    return { ...fallback, ...saved };
  } catch {
    return fallback;
  }
}

function save({ student, vendor, runner, staff, ops, as }: Saved) {
  if (Platform.OS !== 'web') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ student, vendor, runner, staff, ops, as }));
  } catch {
    // Private mode or storage disabled: the session just won't survive a refresh.
  }
}

export const useSession = create<SessionState>((set, get) => ({
  ...load(),
  signIn: (portal) => {
    // Logging in as staff (or as a student) makes that the account you shop with.
    set(portal === 'staff' || portal === 'student' ? { [portal]: true, as: portal } : { [portal]: true });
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
}));

/** True while the shared app is being used by a lecturer or staff member. */
export const useStaffMode = () => useSession((s) => s.as === 'staff' && s.staff);
