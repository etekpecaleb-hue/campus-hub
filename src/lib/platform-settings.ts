import { COMMISSION_RATE } from '@/data/business';
import { BADGES, TIER_ORDER, type BadgeTier } from '@/data/runners';
import { RUNNER_NO_SHOW_FEE, serviceFeeFor } from '@/lib/pricing';

/**
 * The money settings CaChi HQ edits: the buyer service fee, the vendor commission and the runners'
 * shares. Versioned like the `platform_settings` table (migration 20261205200002): each publish is a
 * new version with a note, and the history is kept.
 *
 * NOT LIVE YET. Checkout, tickets, listings and payouts still read lib/pricing, data/business and
 * data/runners. `LAUNCH_SETTINGS` is built from those, so version 1 is exactly what the app charges
 * today; once the backend serves `platform_settings`, pricing reads `serviceFeeWith()` instead.
 */

/** A band of the service fee: orders under `under` naira pay `fee` (the last band has no limit). */
export type FeeBand = { under: number | null; fee: number };

export type PlatformSettings = {
  serviceFee: FeeBand[];
  /** Share of a store's sales Campus Hub keeps, 0–1. */
  commission: number;
  /** Share of the delivery fee each runner badge keeps, 0–1. */
  runnerShare: Record<BadgeTier, number>;
  /** Paid to a runner when the student can't be reached at the drop spot. */
  noShowFee: number;
};

export type SettingsVersion = {
  version: number;
  values: PlatformSettings;
  note: string;
  by: string;
  /** Device ms. */
  at: number;
};

/** What the app charges today, read from the live pricing code. */
export const LAUNCH_SETTINGS: PlatformSettings = {
  serviceFee: [
    { under: 2000, fee: serviceFeeFor(1999) },
    { under: 5000, fee: serviceFeeFor(4999) },
    { under: null, fee: serviceFeeFor(5000) },
  ],
  commission: COMMISSION_RATE,
  runnerShare: Object.fromEntries(TIER_ORDER.map((t) => [t, BADGES[t].share])) as Record<BadgeTier, number>,
  noShowFee: RUNNER_NO_SHOW_FEE,
};

/** The service fee for a basket under these settings (same rule as `serviceFeeFor`). */
export function serviceFeeWith(settings: PlatformSettings, subtotal: number) {
  if (subtotal <= 0) return 0;
  const band = settings.serviceFee.find((b) => b.under === null || subtotal < b.under);
  return band?.fee ?? 0;
}

export type SettingChange = { label: string; from: string; to: string };

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const ngn = (n: number) => `₦${n.toLocaleString('en-NG')}`;
const bandLabel = (b: FeeBand, prev?: FeeBand) =>
  b.under === null ? `Service fee, ${ngn(prev?.under ?? 0)} and over` : `Service fee, under ${ngn(b.under)}`;

/** Every difference between two versions, in words, for the review step and the history. */
export function diffSettings(from: PlatformSettings, to: PlatformSettings): SettingChange[] {
  const out: SettingChange[] = [];
  to.serviceFee.forEach((b, i) => {
    const a = from.serviceFee[i];
    if (!a || a.fee !== b.fee || a.under !== b.under) out.push({ label: bandLabel(b, to.serviceFee[i - 1]), from: a ? ngn(a.fee) : '—', to: ngn(b.fee) });
  });
  if (from.commission !== to.commission) out.push({ label: 'Vendor commission', from: pct(from.commission), to: pct(to.commission) });
  for (const t of TIER_ORDER) {
    if (from.runnerShare[t] !== to.runnerShare[t]) out.push({ label: `Runner share, ${BADGES[t].label}`, from: pct(from.runnerShare[t]), to: pct(to.runnerShare[t]) });
  }
  if (from.noShowFee !== to.noShowFee) out.push({ label: 'Runner no-show fee', from: ngn(from.noShowFee), to: ngn(to.noShowFee) });
  return out;
}

/** Guard rails, the same ones `hq_publish_settings()` enforces in the database. */
export function settingsProblems(s: PlatformSettings): string[] {
  const out: string[] = [];
  if (s.serviceFee.some((b) => !Number.isFinite(b.fee) || b.fee < 0 || b.fee > 1000)) out.push('Service fees must be between ₦0 and ₦1,000.');
  const limits = s.serviceFee.map((b) => b.under).filter((u): u is number => u !== null);
  if (limits.some((u, i) => i > 0 && u <= limits[i - 1])) out.push('Service fee bands must go up in order.');
  if (!Number.isFinite(s.commission) || s.commission < 0 || s.commission > 0.2) out.push('Commission must be between 0% and 20%.');
  if (TIER_ORDER.some((t) => !Number.isFinite(s.runnerShare[t]) || s.runnerShare[t] < 0.6 || s.runnerShare[t] > 1)) out.push('Runner shares must be between 60% and 100%.');
  if (TIER_ORDER.some((t, i) => i > 0 && s.runnerShare[t] < s.runnerShare[TIER_ORDER[i - 1]])) out.push('A higher badge can’t keep less than the one below it.');
  if (!Number.isFinite(s.noShowFee) || s.noShowFee < 0 || s.noShowFee > 2000) out.push('The no-show fee must be between ₦0 and ₦2,000.');
  return out;
}

/** What a sample basket pays under each version: makes the review step concrete. */
export function sampleImpact(from: PlatformSettings, to: PlatformSettings) {
  return [1500, 3000, 8000].map((basket) => ({ basket, from: serviceFeeWith(from, basket), to: serviceFeeWith(to, basket) }));
}
