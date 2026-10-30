import type { CategoryId } from '@/data/vendors';
import type { GradientName } from '@/theme/tokens';

import { photos } from './photos';

/**
 * Runner tiers. A badge needs deliveries AND rating AND a clean record — any confirmed integrity
 * incident (broken seal, tampering) drops a runner back to New and off cooked food.
 */
export type BadgeTier = 'new' | 'trusted' | 'gold' | 'legend';

export const BADGES: Record<BadgeTier, { label: string; emoji: string; share: number; minDrops: number; minRating: number; perk: string }> = {
  new: { label: 'New', emoji: '🌱', share: 0.85, minDrops: 0, minRating: 0, perk: 'Sealed packaged items, printing and laundry' },
  trusted: { label: 'Trusted', emoji: '🛡️', share: 0.85, minDrops: 25, minRating: 4.7, perk: 'Can carry food and drinks' },
  gold: { label: 'Gold', emoji: '🥇', share: 0.88, minDrops: 150, minRating: 4.8, perk: 'Keeps 88% of each fee · rush-hour priority' },
  legend: { label: 'Campus Legend', emoji: '👑', share: 0.9, minDrops: 500, minRating: 4.9, perk: 'Keeps 90% · first offer from students who favourite them' },
};

export const TIER_ORDER: BadgeTier[] = ['new', 'trusted', 'gold', 'legend'];

export function badgeFor(drops: number, rating: number, incidents = 0): BadgeTier {
  if (incidents > 0) return 'new';
  for (const tier of [...TIER_ORDER].reverse()) {
    const b = BADGES[tier];
    if (drops >= b.minDrops && rating >= b.minRating) return tier;
  }
  return 'new';
}

/** Food and drinks only go with Trusted runners and above — anything a student eats or drinks. */
export const canCarryFood = (tier: BadgeTier) => tier !== 'new';
export const isEdible = (category: CategoryId) => category === 'food' || category === 'drinks';

export type RunnerProfile = {
  id: string;
  name: string;
  initials: string;
  photo?: string;
  gradient: GradientName;
  /** Department · level — every runner is a verified student. */
  detail: string;
  rating: number;
  drops: number;
  incidents: number;
  /** Minutes from the vendor right now (prototype). */
  minutesAway: number;
};

export const runners: RunnerProfile[] = [
  { id: 'ifeoma', name: 'Ifeoma N.', initials: 'IN', photo: photos.ifeoma, gradient: 'raspberry', detail: 'Biochemistry · 400L', rating: 4.96, drops: 640, incidents: 0, minutesAway: 4 },
  { id: 'emeka', name: 'Emeka O.', initials: 'EO', gradient: 'coral', detail: 'Mech. Eng · 300L', rating: 4.9, drops: 312, incidents: 0, minutesAway: 3 },
  { id: 'ngozi', name: 'Ngozi E.', initials: 'NE', photo: photos.ngozi, gradient: 'gold', detail: 'Fine Arts · 300L', rating: 4.85, drops: 188, incidents: 0, minutesAway: 6 },
  { id: 'tunde', name: 'Tunde A.', initials: 'TA', photo: photos.tunde, gradient: 'night', detail: 'Mech. Eng · 300L', rating: 4.78, drops: 64, incidents: 0, minutesAway: 2 },
  { id: 'ada', name: 'Ada N.', initials: 'AN', photo: photos.ada, gradient: 'peach', detail: 'Theatre Arts · 200L', rating: 4.81, drops: 97, incidents: 0, minutesAway: 5 },
  { id: 'uche', name: 'Uche D.', initials: 'UD', gradient: 'dusk', detail: 'Physics · 100L', rating: 4.6, drops: 9, incidents: 0, minutesAway: 1 },
];

export const runnerById = (id?: string) => runners.find((r) => r.id === id);
export const tierOf = (r: RunnerProfile) => badgeFor(r.drops, r.rating, r.incidents);

/**
 * Who gets offered a job: everyone allowed to carry it, best first —
 * tier, then rating, then how close they are. "Pick for me" takes the first.
 */
export function rankRunners(food: boolean, favourites: string[] = []) {
  return runners
    .filter((r) => !food || canCarryFood(tierOf(r)))
    .sort(
      (a, b) =>
        Number(favourites.includes(b.id)) - Number(favourites.includes(a.id)) ||
        TIER_ORDER.indexOf(tierOf(b)) - TIER_ORDER.indexOf(tierOf(a)) ||
        b.rating - a.rating ||
        a.minutesAway - b.minutesAway,
    );
}

/** How many offers a student sees: enough to choose, few enough to decide while the food is hot. */
export const OFFERS_SHOWN = 5;
