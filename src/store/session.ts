import { Platform } from 'react-native';
import { create } from 'zustand';

export type Portal = 'student' | 'vendor' | 'runner';

export const PORTAL_HOME = { student: '/', vendor: '/business', runner: '/runner' } as const;

type Signed = Record<Portal, boolean>;

type SessionState = Signed & {
  signIn: (portal: Portal) => void;
  signOut: (portal: Portal) => void;
};

const KEY = 'campus-hub-session';

/**
 * On the web the site opens on the landing page until you log in to a portal, and stays logged in
 * across refreshes (localStorage). Phones skip the website, so the student app starts signed in.
 */
function load(): Signed {
  const fallback = { student: Platform.OS !== 'web', vendor: false, runner: false };
  if (Platform.OS !== 'web') return fallback;
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<Signed> | null;
    return { ...fallback, ...saved };
  } catch {
    return fallback;
  }
}

function save(state: Signed) {
  if (Platform.OS !== 'web') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Private mode or storage disabled: the session just won't survive a refresh.
  }
}

export const useSession = create<SessionState>((set, get) => ({
  ...load(),
  signIn: (portal) => {
    set({ [portal]: true } as Partial<Signed>);
    const { student, vendor, runner } = get();
    save({ student, vendor, runner });
  },
  signOut: (portal) => {
    set({ [portal]: false } as Partial<Signed>);
    const { student, vendor, runner } = get();
    save({ student, vendor, runner });
  },
}));
