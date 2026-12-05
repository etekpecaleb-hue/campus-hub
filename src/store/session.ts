import { Platform } from 'react-native';
import { create } from 'zustand';

import { auth, isLive } from '@/lib/backend';
import { canOpen, PORTAL_ACCESS, PORTALS, type Access, type Portal } from '@/lib/backend/portals';

export type { Portal };

/** Each portal's home route, from the one portal table (lib/backend/portals.ts). */
export const PORTAL_HOME = Object.fromEntries(PORTALS.map((p) => [p, PORTAL_ACCESS[p].home])) as { [P in Portal]: (typeof PORTAL_ACCESS)[P]['home'] };

/** Who is shopping in the shared app (Market, checkout, orders): a student, or a lecturer or staff member. */
export type Buyer = 'student' | 'staff';

type Signed = Record<Portal, boolean>;
/** `guest`: looking around without an account (a visitor, a parent, someone seeking admission). */
type Saved = Signed & { as: Buyer; guest: boolean };

type SessionState = Saved & {
  /**
   * False only in live mode while the stored sign-ins are being checked with the server at launch;
   * the root layout keeps the splash screen up until then. Always true in mock mode.
   */
  ready: boolean;
  /** Live mode: each signed-in portal's account (roles, stores, verification). Never saved to storage. */
  accounts: Partial<Record<Portal, Access>>;
  /** `access` comes from the live sign-in (auth.verifyPhoneCode); mock sign-ins have none. */
  signIn: (portal: Portal, access?: Access | null) => void;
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
 * across refreshes (localStorage). Phones skip the website, so the student app starts signed in
 * (mock mode; live phones restore their real sign-in at launch instead).
 */
function load(): Saved {
  const signed = Object.fromEntries(PORTALS.map((p) => [p, false])) as Signed;
  const fallback: Saved = { ...signed, student: Platform.OS !== 'web' && !isLive, as: 'student', guest: false };
  if (Platform.OS !== 'web') return fallback;
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    return { ...fallback, ...saved };
  } catch {
    return fallback;
  }
}

function save(state: Saved) {
  if (Platform.OS !== 'web') return;
  const out: Record<string, unknown> = { as: state.as, guest: state.guest };
  for (const p of PORTALS) out[p] = state[p];
  try {
    window.localStorage.setItem(KEY, JSON.stringify(out));
  } catch {
    // Private mode or storage disabled: the session just won't survive a refresh.
  }
}

/** The accounts without this portal's. */
function without(accounts: Partial<Record<Portal, Access>>, portal: Portal) {
  const rest = { ...accounts };
  delete rest[portal];
  return rest;
}

/** A portal's sign-in ended: drop it, and the staff account stops being the one you shop with. */
const signedOut = (portal: Portal): Partial<SessionState> => (portal === 'staff' ? { staff: false, as: 'student' } : { [portal]: false });

export const useSession = create<SessionState>((set, get) => ({
  ...load(),
  ready: !isLive,
  accounts: {},
  signIn: (portal, access) => {
    const accounts = access ? { ...get().accounts, [portal]: access } : get().accounts;
    // Logging in as staff (or as a student) makes that the account you shop with, and ends guest mode.
    set(portal === 'staff' || portal === 'student' ? { [portal]: true, as: portal, guest: false, accounts } : { [portal]: true, accounts });
    save(get());
  },
  signOut: (portal) => {
    set({ ...signedOut(portal), accounts: without(get().accounts, portal) });
    save(get());
    void auth.signOut(portal);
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

/** How long launch waits for the server before trusting a stored sign-in as it is. */
const RESTORE_TIMEOUT = 6000;

/**
 * Live mode: at launch, check every stored sign-in with the server (refreshing its token and
 * reading the account's roles), then keep listening for sign-ins that end or lose their role.
 */
async function restoreSessions() {
  const timeout = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), RESTORE_TIMEOUT));
  const results = await Promise.all(
    PORTALS.map(async (portal) => {
      const result = await Promise.race([auth.restore(portal).catch(() => ({ kind: 'unconfirmed' as const })), timeout]);
      return [portal, result] as const;
    }),
  );
  const patch: Partial<SessionState> = {};
  const accounts: Partial<Record<Portal, Access>> = {};
  for (const [portal, result] of results) {
    if (result === 'timeout' || result.kind === 'unconfirmed') {
      // A sign-in is stored but the server didn't answer in time (offline at launch): it counts for
      // now. Nothing is lost by trusting it: the database still checks every request.
      patch[portal] = true;
    } else if (result.kind === 'signed_in') {
      patch[portal] = true;
      accounts[portal] = result.access;
    } else {
      Object.assign(patch, signedOut(portal));
    }
  }
  useSession.setState({ ...patch, accounts, ready: true });
  save(useSession.getState());

  auth.onChange((portal, access) => {
    const state = useSession.getState();
    if (access && canOpen(portal, access)) {
      useSession.setState({ accounts: { ...state.accounts, [portal]: access } });
      return;
    }
    if (!state[portal]) return;
    useSession.setState({ ...signedOut(portal), accounts: without(state.accounts, portal) });
    save(useSession.getState());
  });
}

if (isLive) void restoreSessions();

/** Exploring as a guest: guest mode is on and nobody is signed in to the student or staff app. */
export const useGuest = () => useSession((s) => s.guest && !s.student && !s.staff);

/** True while the shared app is being used by a lecturer or staff member. */
export const useStaffMode = () => useSession((s) => s.as === 'staff' && s.staff);

/** Live mode: a student signed in but not yet matched to the university's records (can't order yet). */
export const useUnverifiedStudent = () =>
  useSession((s) => {
    const a = s.accounts.student;
    return !!a && !a.roles.includes('student');
  });
