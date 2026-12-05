import { Platform } from 'react-native';
import { create } from 'zustand';

import { allOff, seedFlags, type CampusFlags, type FeatureKey, type Flag } from '@/data/features';

/**
 * What CaChi HQ pushes down to every app: feature flags per campus, company-wide banners, withdrawn
 * announcements and campus pauses.
 * Kept apart from the HQ console's store so the student app only loads this small piece.
 *
 * On the web it's remembered in localStorage and shared between tabs, so switching a feature off
 * in /hq shows up in the student app open in another tab. Until the backend is live this is the
 * whole source of truth; later it mirrors the `feature_flags` table.
 */

export type BannerTone = 'info' | 'warning' | 'critical';
export type BannerAudience = 'everyone' | 'students' | 'staff' | 'vendors' | 'runners';

export type Banner = {
  id: string;
  title: string;
  body: string;
  tone: BannerTone;
  /** Campus ids, or every campus. */
  campuses: 'all' | string[];
  audience: BannerAudience;
  /** Device ms. */
  at: number;
  by: string;
  endedAt?: number;
};

/** A campus announcement HQ took down: it disappears from students' Notices. */
export type Withdrawal = { reason: string; by: string; at: number };

/** A campus HQ paused: no new orders, sign-ups or payments until it's resumed. */
export type CampusPause = { reason: string; at: number };

type Saved = { flags: Record<string, CampusFlags>; banners: Banner[]; withdrawn: Record<string, Withdrawal>; paused: Record<string, CampusPause> };

type PlatformState = Saved & {
  setFlag: (campus: string, key: FeatureKey, patch: Partial<Omit<Flag, 'at' | 'by'>>, by: string) => void;
  /** A new chapter starts with every feature off. */
  addCampus: (campus: string, by: string) => void;
  postBanner: (banner: Omit<Banner, 'id' | 'at'>) => Banner;
  endBanner: (id: string) => void;
  withdrawNotice: (id: string, reason: string, by: string) => void;
  restoreNotice: (id: string) => void;
  setCampusPaused: (campus: string, reason: string | null) => void;
};

const KEY = 'campus-hub-platform';
const VERSION = 1;

const seed = (): Saved => ({
  flags: seedFlags,
  banners: [
    {
      id: 'bn-seed-1',
      title: 'Card payments may be slow tonight',
      body: 'Our payment partner is doing maintenance from 11 PM to 1 AM. Transfers and USSD still work.',
      tone: 'warning',
      campuses: ['sample-a'],
      audience: 'everyone',
      at: Date.now() - 5 * 3_600_000,
      by: 'Kunle Amadi',
    },
  ],
  withdrawn: {},
  paused: {},
});

function load(): Saved {
  if (Platform.OS !== 'web') return seed();
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as (Saved & { v: number }) | null;
    if (!saved || saved.v !== VERSION) return seed();
    return { flags: { ...seedFlags, ...saved.flags }, banners: saved.banners ?? [], withdrawn: saved.withdrawn ?? {}, paused: saved.paused ?? {} };
  } catch {
    return seed();
  }
}

function save({ flags, banners, withdrawn, paused }: Saved) {
  if (Platform.OS !== 'web') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ v: VERSION, flags, banners, withdrawn, paused }));
  } catch {
    // Private mode: changes last for this visit only.
  }
}

let seq = 0;

export const usePlatform = create<PlatformState>((set, get) => ({
  ...load(),
  setFlag: (campus, key, patch, by) => {
    const current = get().flags[campus] ?? allOff();
    set({ flags: { ...get().flags, [campus]: { ...current, [key]: { ...current[key], ...patch, at: Date.now(), by } } } });
    save(get());
  },
  addCampus: (campus, by) => {
    if (get().flags[campus]) return;
    set({ flags: { ...get().flags, [campus]: allOff(by) } });
    save(get());
  },
  postBanner: (banner) => {
    const made: Banner = { ...banner, id: `bn-${Date.now().toString(36)}${(seq++).toString(36)}`, at: Date.now() };
    set({ banners: [made, ...get().banners] });
    save(get());
    return made;
  },
  endBanner: (id) => {
    set({ banners: get().banners.map((b) => (b.id === id ? { ...b, endedAt: Date.now() } : b)) });
    save(get());
  },
  withdrawNotice: (id, reason, by) => {
    set({ withdrawn: { ...get().withdrawn, [id]: { reason, by, at: Date.now() } } });
    save(get());
  },
  restoreNotice: (id) => {
    const { [id]: _gone, ...rest } = get().withdrawn;
    set({ withdrawn: rest });
    save(get());
  },
  setCampusPaused: (campus, reason) => {
    const { [campus]: _was, ...rest } = get().paused;
    set({ paused: reason === null ? rest : { ...rest, [campus]: { reason, at: Date.now() } } });
    save(get());
  },
}));

// Another tab (the HQ console) changed a flag or a banner: pick it up here too.
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) usePlatform.setState(load());
  });
}

/** Is this banner showing for this campus and audience? */
export const bannerShows = (b: Banner, campus: string, audience: BannerAudience) =>
  !b.endedAt && (b.campuses === 'all' || b.campuses.includes(campus)) && (b.audience === 'everyone' || b.audience === audience);
