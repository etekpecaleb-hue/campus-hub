import { create } from 'zustand';

export type Plan = 'free' | 'plus' | 'max';
export type ThemePref = 'system' | 'light' | 'dark';
/** Desktop navigation sidebar: follow the window width, or the student's own choice. */
export type SidebarPref = 'auto' | 'expanded' | 'collapsed';

type SettingsState = {
  plan: Plan;
  /** Max free deliveries used this month (resets monthly on the server). */
  maxDeliveriesUsed: number;
  spendMaxDelivery: () => void;
  /** Runners the student has starred — they get first offer on the student's deliveries. */
  favouriteRunners: string[];
  toggleFavouriteRunner: (id: string) => void;
  /** The one-time "your profile is here now" hint (Library replaced Me in the tab bar). */
  profileHintSeen: boolean;
  seeProfileHint: () => void;
  themePref: ThemePref;
  dataSaver: boolean;
  sidebar: SidebarPref;
  /** Collapsed state of right-hand panels, keyed by panel name. */
  collapsedRails: Record<string, boolean>;
  setPlan: (plan: Plan) => void;
  setThemePref: (pref: ThemePref) => void;
  toggleDataSaver: () => void;
  setSidebar: (pref: SidebarPref) => void;
  toggleRail: (key: string) => void;
};

export const useSettings = create<SettingsState>((set) => ({
  plan: 'free',
  maxDeliveriesUsed: 3,
  spendMaxDelivery: () => set((s) => ({ maxDeliveriesUsed: s.maxDeliveriesUsed + 1 })),
  favouriteRunners: ['emeka'],
  profileHintSeen: false,
  seeProfileHint: () => set({ profileHintSeen: true }),
  toggleFavouriteRunner: (id) =>
    set((s) => ({ favouriteRunners: s.favouriteRunners.includes(id) ? s.favouriteRunners.filter((r) => r !== id) : [...s.favouriteRunners, id] })),
  themePref: 'system',
  dataSaver: false,
  sidebar: 'auto',
  collapsedRails: {},
  setPlan: (plan) => set({ plan }),
  setThemePref: (themePref) => set({ themePref }),
  toggleDataSaver: () => set((s) => ({ dataSaver: !s.dataSaver })),
  setSidebar: (sidebar) => set({ sidebar }),
  toggleRail: (key) => set((s) => ({ collapsedRails: { ...s.collapsedRails, [key]: !s.collapsedRails[key] } })),
}));

export const PLAN_LABEL: Record<Plan, string> = {
  free: 'Free',
  plus: 'Hub Plus',
  max: 'Hub Max',
};
