import type { IconName } from '@/components/ui/icon';

/**
 * Every feature CaChi HQ can switch on or off per campus. The keys match the `feature_flags` table
 * (supabase/migrations/20261205200002_hq_console.sql). Read one in the app with `useFeature(key)`.
 */
export type FeatureKey =
  | 'market'
  | 'delivery'
  | 'studentMarket'
  | 'events'
  | 'feed'
  | 'trends'
  | 'chats'
  | 'library'
  | 'aiStudy'
  | 'announcements'
  | 'map'
  | 'dataSaver'
  | 'guest'
  | 'ictcPortal'
  | 'sugPortal';

export type FeatureGroup = 'Commerce' | 'Social' | 'Campus life' | 'Platform & portals';

export type Feature = {
  key: FeatureKey;
  label: string;
  detail: string;
  icon: IconName;
  group: FeatureGroup;
  /** What students notice when it's off, said plainly to whoever switches it. */
  whenOff: string;
};

export const FEATURES: Feature[] = [
  { key: 'market', label: 'Market', detail: 'Food, goods and services from campus stores', icon: 'storefront-outline', group: 'Commerce', whenOff: 'The Market tab and every shop link disappear' },
  { key: 'delivery', label: 'Runners & delivery', detail: 'Sealed deliveries by campus runners', icon: 'bicycle-outline', group: 'Commerce', whenOff: 'Orders are pickup only; the runner portal stops offering jobs' },
  { key: 'studentMarket', label: 'Student market', detail: 'Students selling to students, paid through Campus Hub', icon: 'pricetags-outline', group: 'Commerce', whenOff: 'The Students tab in the Market is hidden' },
  { key: 'events', label: 'Events & tickets', detail: 'Campus events, tickets and dues', icon: 'calendar-outline', group: 'Campus life', whenOff: 'Events leave the sidebar; tickets already bought still open' },
  { key: 'feed', label: 'Feed', detail: 'Campus posts, polls and stories', icon: 'flame-outline', group: 'Social', whenOff: 'The Feed tab disappears' },
  { key: 'trends', label: 'Trends', detail: 'Short campus videos', icon: 'film-outline', group: 'Social', whenOff: 'Trends buttons disappear and the Trends page closes' },
  { key: 'chats', label: 'Chats', detail: 'Direct messages, groups and communities', icon: 'chatbubbles-outline', group: 'Social', whenOff: 'The Chats tab disappears' },
  { key: 'library', label: 'Library', detail: 'Books, past questions and course notes', icon: 'library-outline', group: 'Campus life', whenOff: 'The Library tab disappears' },
  { key: 'aiStudy', label: 'AI study help', detail: 'Explanations and practice questions in the Library', icon: 'sparkles-outline', group: 'Campus life', whenOff: 'The study helper is hidden in the Library' },
  { key: 'announcements', label: 'Announcements', detail: 'Notices from the university and the unions', icon: 'megaphone-outline', group: 'Campus life', whenOff: 'The Notices tab disappears; urgent notices still arrive as alerts' },
  { key: 'map', label: 'Campus map', detail: 'The walkable map with places and routes', icon: 'map-outline', group: 'Campus life', whenOff: 'The Map tab disappears' },
  { key: 'dataSaver', label: 'Data Saver', detail: 'Lighter images and no autoplay', icon: 'leaf-outline', group: 'Platform & portals', whenOff: 'The Data Saver switch is hidden' },
  { key: 'guest', label: 'Guest mode', detail: 'Visitors explore without an account', icon: 'compass-outline', group: 'Platform & portals', whenOff: 'Visitors must sign up to look around' },
  { key: 'ictcPortal', label: 'ICTC portal', detail: 'The university IT centre’s console', icon: 'hardware-chip-outline', group: 'Platform & portals', whenOff: 'The ICTC can’t log in to its portal' },
  { key: 'sugPortal', label: 'SUG portal', detail: 'The students’ unions’ console', icon: 'people-outline', group: 'Platform & portals', whenOff: 'The unions can’t log in to their portal' },
];

export const FEATURE_GROUPS: FeatureGroup[] = ['Commerce', 'Social', 'Campus life', 'Platform & portals'];

export const featureByKey = (key: FeatureKey) => FEATURES.find((f) => f.key === key)!;

export type Flag = {
  enabled: boolean;
  /** Share of the campus's accounts that get it, 0–100 (each account always lands in the same bucket). */
  rollout: number;
  note: string;
  /** Device ms of the last change, and who made it. */
  at: number;
  by: string;
};

export type CampusFlags = Record<FeatureKey, Flag>;

const now = Date.now();
const days = (n: number) => now - n * 86_400_000;

/** Every feature on for everyone: a live campus. */
export function allOn(by = 'Launch defaults', at = days(30)): CampusFlags {
  return Object.fromEntries(FEATURES.map((f) => [f.key, { enabled: true, rollout: 100, note: '', at, by }])) as CampusFlags;
}

/** A campus that's still being set up: everything off until HQ switches it on. */
export function allOff(by = 'New chapter', at = now): CampusFlags {
  return Object.fromEntries(FEATURES.map((f) => [f.key, { enabled: false, rollout: 100, note: '', at, by }])) as CampusFlags;
}

/** Sample flags until the `feature_flags` table is live. */
export const seedFlags: Record<string, CampusFlags> = {
  rsu: {
    ...allOn(),
    aiStudy: { enabled: true, rollout: 40, note: 'Staged rollout while answer quality is reviewed with the library', at: days(3), by: 'Ifeoma Briggs' },
  },
  'sample-a': {
    ...allOn('Pilot defaults', days(12)),
    trends: { enabled: false, rollout: 100, note: 'Waiting for the union’s content guidelines', at: days(6), by: 'Ifeoma Briggs' },
    studentMarket: { enabled: false, rollout: 100, note: 'Opens after the first month of pilot orders', at: days(12), by: 'Pilot defaults' },
    aiStudy: { enabled: false, rollout: 100, note: '', at: days(12), by: 'Pilot defaults' },
    delivery: { enabled: true, rollout: 50, note: 'Half of hostels first; runner pool still small', at: days(4), by: 'Kunle Amadi' },
    sugPortal: { enabled: false, rollout: 100, note: 'Union accounts not handed over yet', at: days(12), by: 'Pilot defaults' },
  },
  'sample-b': allOff('New chapter', days(2)),
};
