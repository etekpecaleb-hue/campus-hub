import type { FeatureKey, Flag } from '@/data/features';
import { me } from '@/data/user';
import { usePlatform } from '@/store/platform';
import { chapter } from '@/theme/chapter';

/**
 * Which rollout bucket (0–99) an account falls in for a feature. Stable: the same account always
 * lands in the same bucket, so a 40% rollout doesn't flicker between visits.
 */
export function rolloutBucket(accountId: string, key: FeatureKey) {
  let h = 2166136261;
  for (const ch of `${key}:${accountId}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % 100;
}

/** On for this account: switched on, and inside the rollout. A missing flag counts as on. */
export function flagOn(flag: Flag | undefined, accountId: string, key: FeatureKey) {
  if (!flag) return true;
  return flag.enabled && rolloutBucket(accountId, key) < flag.rollout;
}

/**
 * Is a feature on for the signed-in account at this campus? Switched per campus in CaChi HQ
 * (Feature flags). Hide the entry points when it's off; screens a link can still reach show
 * `FeatureOff` instead.
 */
export function useFeature(key: FeatureKey, campus = chapter.id) {
  const flag = usePlatform((s) => s.flags[campus]?.[key]);
  return flagOn(flag, me.id, key);
}
