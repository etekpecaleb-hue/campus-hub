import { Platform } from 'react-native';
import { create } from 'zustand';

import type { IconName } from '@/components/ui/icon';
import { featureByKey, type FeatureKey, type Flag } from '@/data/features';
import {
  ACCESS,
  hqMe,
  seedAccounts,
  seedAudit,
  seedChapters,
  seedModeration,
  seedPartners,
  seedPayouts,
  seedRefunds,
  seedServices,
  seedVersions,
  STATUS_LABEL,
  type AccessRole,
  type Account,
  type AppVersion,
  type ChapterStatus,
  type HqAudit,
  type HqChapter,
  type HqSection,
  type ModItem,
  type Partner,
  type Payout,
  type Refund,
  type Service,
} from '@/data/hq';
import { BADGES, type BadgeTier } from '@/data/runners';
import { diffSettings, LAUNCH_SETTINGS, type PlatformSettings, type SettingsVersion } from '@/lib/platform-settings';
import { usePlatform, type Banner } from '@/store/platform';

/**
 * CaChi HQ's console state. Every action that changes something writes an audit entry (who, what,
 * which campus, why), the same rule the `admin_audit_log` triggers enforce in the database. Feature
 * flags, banners and withdrawn notices live in store/platform, which the student app reads; the
 * actions here wrap them so they're audited too. Sample data until the backend is live.
 */

type Data = {
  chapters: HqChapter[];
  accounts: Account[];
  /** Settings versions, newest first; [0] is current. */
  settings: SettingsVersion[];
  partners: Partner[];
  moderation: ModItem[];
  refunds: Refund[];
  payouts: Payout[];
  services: Service[];
  checkedAt: number;
  versions: AppVersion[];
  audit: HqAudit[];
};

type HqState = Data & {
  /** Which campus the console is looking at ('all' = every campus). */
  scope: string;
  setScope: (scope: string) => void;

  addChapter: (c: Omit<HqChapter, 'createdAt' | 'status' | 'sample'> & { status: 'draft' | 'pilot' }) => void;
  setChapterStatus: (id: string, status: ChapterStatus, reason: string) => void;

  setFlag: (campus: string, key: FeatureKey, patch: Partial<Omit<Flag, 'at' | 'by'>>) => void;

  suspendAccount: (id: string, reason: string) => void;
  restoreAccount: (id: string, reason: string) => void;
  grantAccess: (id: string, role: AccessRole) => void;
  revokeAccess: (id: string, role: AccessRole, reason: string) => void;

  publishSettings: (values: PlatformSettings, note: string) => void;
  rollbackTo: (version: number, note: string) => void;
  completeRefund: (id: string) => void;
  retryPayout: (id: string) => void;

  togglePartnerCheck: (id: string, check: string) => void;
  approvePartner: (id: string) => void;
  rejectPartner: (id: string, reason: string) => void;
  setRunnerTier: (id: string, tier: BadgeTier, reason: string) => void;
  suspendPartner: (id: string, reason: string) => void;
  reinstatePartner: (id: string, reason: string) => void;

  takeDown: (id: string, reason: string) => void;
  keepUp: (id: string) => void;
  decideAppeal: (id: string, restore: boolean, note: string) => void;

  postBanner: (b: Omit<Banner, 'id' | 'at' | 'by'>) => void;
  endBanner: (id: string) => void;
  withdrawNotice: (id: string, title: string, campus: string, reason: string) => void;
  restoreNotice: (id: string, title: string, campus: string) => void;

  runChecks: () => void;
  setMinVersion: (platform: AppVersion['platform'], min: string, reason: string) => void;
};

const KEY = 'campus-hub-hq';
const VERSION = 1;

const seed = (): Data => ({
  chapters: seedChapters,
  accounts: seedAccounts,
  settings: [{ version: 1, values: LAUNCH_SETTINGS, note: 'Launch values: the fees in lib/pricing, 6% commission, badge shares from data/runners', by: hqMe.name, at: Date.now() - 30 * 86_400_000 }],
  partners: seedPartners,
  moderation: seedModeration,
  refunds: seedRefunds,
  payouts: seedPayouts,
  services: seedServices,
  checkedAt: Date.now() - 4 * 60_000,
  versions: seedVersions,
  audit: seedAudit,
});

/** Remembered on the web (like the portal sign-ins), so a refresh doesn't undo the console's work. */
function load(): Data {
  if (Platform.OS !== 'web') return seed();
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as (Data & { v: number }) | null;
    if (!saved || saved.v !== VERSION) return seed();
    // Bundled crests are module numbers, so take them from the seed rather than storage.
    const crests = Object.fromEntries(seedChapters.map((c) => [c.id, c.crest]));
    return { ...seed(), ...saved, chapters: saved.chapters.map((c) => ({ ...c, crest: crests[c.id] })) };
  } catch {
    return seed();
  }
}

function save(s: Data) {
  if (Platform.OS !== 'web') return;
  const { chapters, accounts, settings, partners, moderation, refunds, payouts, services, checkedAt, versions, audit } = s;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ v: VERSION, chapters, accounts, settings, partners, moderation, refunds, payouts, services, checkedAt, versions, audit }));
  } catch {
    // Private mode: the console's changes last for this visit.
  }
}

let seq = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(seq++).toString(36)}`;

type Entry = { section: HqSection; action: string; target: string; campus?: string; detail?: string; icon: IconName };
const entry = (e: Entry): HqAudit => ({ ...e, id: uid('au'), at: Date.now(), who: hqMe.name });

const pctLabel = (n: number) => `${n}%`;
const roleLabel = (r: AccessRole) => ACCESS.find((a) => a.key === r)?.label ?? r;

export const useHq = create<HqState>((set, get) => {
  /** Apply a change and write its audit entry in the same step. */
  const commit = (patch: Partial<Data>, e: Entry) => {
    set((s) => ({ ...patch, audit: [entry(e), ...s.audit] }));
    save(get());
  };
  const account = (id: string) => get().accounts.find((a) => a.id === id);
  const partner = (id: string) => get().partners.find((p) => p.id === id);
  const updateAccount = (id: string, fn: (a: Account) => Account) => get().accounts.map((a) => (a.id === id ? fn(a) : a));
  const updatePartner = (id: string, fn: (p: Partner) => Partner) => get().partners.map((p) => (p.id === id ? fn(p) : p));
  const updateItem = (id: string, fn: (m: ModItem) => ModItem) => get().moderation.map((m) => (m.id === id ? fn(m) : m));

  return {
    ...load(),
    scope: 'all',
    setScope: (scope) => set({ scope }),

    addChapter: (c) => {
      usePlatform.getState().addCampus(c.id, hqMe.name);
      commit(
        { chapters: [...get().chapters, { ...c, createdAt: Date.now(), sample: false }] },
        { section: 'chapters', action: 'Added a chapter', target: c.name, campus: c.id, detail: `${STATUS_LABEL[c.status]} · every feature starts off`, icon: 'school' },
      );
    },
    setChapterStatus: (id, status, reason) => {
      const c = get().chapters.find((x) => x.id === id);
      if (!c || c.status === status) return;
      const chapters = get().chapters.map((x) =>
        x.id !== id
          ? x
          : status === 'paused'
            ? { ...x, status, resumeTo: x.status === 'paused' ? x.resumeTo : x.status, pauseReason: reason }
            : { ...x, status, resumeTo: undefined, pauseReason: undefined },
      );
      // Students on a paused campus see why (store/platform → CampusBanner).
      if (status === 'paused') usePlatform.getState().setCampusPaused(id, reason);
      else if (c.status === 'paused') usePlatform.getState().setCampusPaused(id, null);
      const action = status === 'paused' ? 'Paused a campus' : c.status === 'paused' ? 'Resumed a campus' : `Moved to ${STATUS_LABEL[status].toLowerCase()}`;
      commit({ chapters }, { section: 'chapters', action, target: c.name, campus: id, detail: `${STATUS_LABEL[c.status]} → ${STATUS_LABEL[status]}${reason ? ` · ${reason}` : ''}`, icon: status === 'paused' ? 'pause-circle' : 'play-circle' });
    },

    setFlag: (campus, key, patch) => {
      const before = usePlatform.getState().flags[campus]?.[key];
      const switched = patch.enabled !== undefined && patch.enabled !== before?.enabled;
      const rolled = patch.rollout !== undefined && patch.rollout !== before?.rollout;
      const noted = patch.note !== undefined && patch.note !== (before?.note ?? '');
      if (!switched && !rolled && !noted) return;
      usePlatform.getState().setFlag(campus, key, patch, hqMe.name);
      const action = switched ? (patch.enabled ? 'Switched on' : 'Switched off') : rolled ? 'Changed rollout' : 'Edited a flag note';
      const detail = [rolled ? `rollout ${pctLabel(before?.rollout ?? 100)} → ${pctLabel(patch.rollout ?? 100)}` : '', noted ? (patch.note ?? '') : ''].filter(Boolean).join(' · ');
      commit({}, { section: 'flags', action, target: featureByKey(key).label, campus, detail: detail || undefined, icon: 'flag' });
    },

    suspendAccount: (id, reason) => {
      const a = account(id);
      if (!a) return;
      commit({ accounts: updateAccount(id, (x) => ({ ...x, status: 'suspended', suspendReason: reason })) }, { section: 'people', action: 'Suspended an account', target: a.name, campus: a.campus, detail: reason, icon: 'ban' });
    },
    restoreAccount: (id, reason) => {
      const a = account(id);
      if (!a) return;
      commit({ accounts: updateAccount(id, (x) => ({ ...x, status: 'active', suspendReason: undefined })) }, { section: 'people', action: 'Restored an account', target: a.name, campus: a.campus, detail: reason, icon: 'checkmark-circle' });
    },
    grantAccess: (id, role) => {
      const a = account(id);
      if (!a || a.roles.includes(role)) return;
      commit({ accounts: updateAccount(id, (x) => ({ ...x, roles: [...x.roles, role] })) }, { section: 'people', action: 'Granted access', target: `${a.name} · ${roleLabel(role)}`, campus: a.campus, icon: 'key' });
    },
    revokeAccess: (id, role, reason) => {
      const a = account(id);
      if (!a || !a.roles.includes(role)) return;
      commit({ accounts: updateAccount(id, (x) => ({ ...x, roles: x.roles.filter((r) => r !== role) })) }, { section: 'people', action: 'Removed access', target: `${a.name} · ${roleLabel(role)}`, campus: a.campus, detail: reason, icon: 'key-outline' });
    },

    publishSettings: (values, note) => {
      const current = get().settings[0];
      const changes = diffSettings(current.values, values);
      if (!changes.length) return;
      const next: SettingsVersion = { version: current.version + 1, values, note, by: hqMe.name, at: Date.now() };
      commit(
        { settings: [next, ...get().settings] },
        { section: 'money', action: `Published settings v${next.version}`, target: changes.map((c) => `${c.label} ${c.from} → ${c.to}`).join('; '), detail: note, icon: 'cash' },
      );
    },
    rollbackTo: (version, note) => {
      const target = get().settings.find((v) => v.version === version);
      const current = get().settings[0];
      if (!target || version === current.version) return;
      const next: SettingsVersion = { version: current.version + 1, values: target.values, note: `Back to v${version}: ${note}`, by: hqMe.name, at: Date.now() };
      commit({ settings: [next, ...get().settings] }, { section: 'money', action: `Rolled settings back to v${version}`, target: `Published as v${next.version}`, detail: note, icon: 'arrow-undo' });
    },
    completeRefund: (id) => {
      const r = get().refunds.find((x) => x.id === id);
      if (!r || r.status === 'done') return;
      commit({ refunds: get().refunds.map((x) => (x.id === id ? { ...x, status: 'done' } : x)) }, { section: 'money', action: 'Approved a refund', target: `${r.who} · ₦${r.amount.toLocaleString('en-NG')}`, campus: r.campus, detail: r.reason, icon: 'return-down-back' });
    },
    retryPayout: (id) => {
      const p = get().payouts.find((x) => x.id === id);
      if (!p || p.status !== 'failed') return;
      commit({ payouts: get().payouts.map((x) => (x.id === id ? { ...x, status: 'scheduled', batch: 'Retry, next batch' } : x)) }, { section: 'money', action: 'Retried a payout', target: `${p.batch} · ${p.count} payees`, campus: p.campus, icon: 'refresh' });
    },

    togglePartnerCheck: (id, check) => {
      const p = partner(id);
      if (!p || p.status !== 'pending') return;
      const on = p.done.includes(check);
      commit({ partners: updatePartner(id, (x) => ({ ...x, done: on ? x.done.filter((c) => c !== check) : [...x.done, check] })) }, { section: 'partners', action: on ? 'Unticked a check' : 'Ticked a check', target: `${p.name} · ${check}`, campus: p.campus, icon: 'checkbox' });
    },
    approvePartner: (id) => {
      const p = partner(id);
      if (!p) return;
      commit({ partners: updatePartner(id, (x) => ({ ...x, status: 'active', tier: x.kind === 'runner' ? 'new' : x.tier, rating: x.rating ?? 5 })) }, { section: 'partners', action: p.kind === 'vendor' ? 'Approved a vendor' : 'Approved a runner', target: p.name, campus: p.campus, icon: 'checkmark-circle' });
    },
    rejectPartner: (id, reason) => {
      const p = partner(id);
      if (!p) return;
      commit({ partners: updatePartner(id, (x) => ({ ...x, status: 'rejected', note: reason })) }, { section: 'partners', action: p.kind === 'vendor' ? 'Turned down a vendor' : 'Turned down a runner', target: p.name, campus: p.campus, detail: reason, icon: 'close-circle' });
    },
    setRunnerTier: (id, tier, reason) => {
      const p = partner(id);
      if (!p || p.tier === tier) return;
      commit(
        { partners: updatePartner(id, (x) => ({ ...x, tier })) },
        { section: 'partners', action: 'Changed a badge', target: p.name, campus: p.campus, detail: `${p.tier ? BADGES[p.tier].label : '—'} → ${BADGES[tier].label} · ${reason}`, icon: 'ribbon' },
      );
    },
    suspendPartner: (id, reason) => {
      const p = partner(id);
      if (!p) return;
      commit({ partners: updatePartner(id, (x) => ({ ...x, status: 'suspended', note: reason })) }, { section: 'partners', action: p.kind === 'vendor' ? 'Suspended a store' : 'Suspended a runner', target: p.name, campus: p.campus, detail: reason, icon: 'ban' });
    },
    reinstatePartner: (id, reason) => {
      const p = partner(id);
      if (!p) return;
      commit({ partners: updatePartner(id, (x) => ({ ...x, status: 'active', note: undefined })) }, { section: 'partners', action: p.kind === 'vendor' ? 'Reinstated a store' : 'Reinstated a runner', target: p.name, campus: p.campus, detail: reason, icon: 'checkmark-circle' });
    },

    takeDown: (id, reason) => {
      const m = get().moderation.find((x) => x.id === id);
      if (!m) return;
      commit({ moderation: updateItem(id, (x) => ({ ...x, status: 'removed', outcome: reason })) }, { section: 'safety', action: 'Took down', target: `${m.author}: “${m.excerpt.slice(0, 48)}${m.excerpt.length > 48 ? '…' : ''}”`, campus: m.campus, detail: reason, icon: 'trash' });
    },
    keepUp: (id) => {
      const m = get().moderation.find((x) => x.id === id);
      if (!m) return;
      commit({ moderation: updateItem(id, (x) => ({ ...x, status: 'kept' })) }, { section: 'safety', action: 'Kept up', target: `${m.author}: “${m.excerpt.slice(0, 48)}${m.excerpt.length > 48 ? '…' : ''}”`, campus: m.campus, detail: `Reported for ${m.reason.toLowerCase()}; no breach found`, icon: 'checkmark-done' });
    },
    decideAppeal: (id, restore, note) => {
      const m = get().moderation.find((x) => x.id === id);
      if (!m?.appeal) return;
      commit(
        { moderation: updateItem(id, (x) => ({ ...x, status: restore ? 'kept' : x.status, appeal: x.appeal && { ...x.appeal, status: restore ? 'restored' : 'upheld' } })) },
        { section: 'safety', action: restore ? 'Restored on appeal' : 'Upheld a takedown', target: m.author, campus: m.campus, detail: note, icon: restore ? 'arrow-undo' : 'shield' },
      );
    },

    postBanner: (b) => {
      const made = usePlatform.getState().postBanner({ ...b, by: hqMe.name });
      commit({}, { section: 'messaging', action: 'Posted a banner', target: made.title, campus: b.campuses === 'all' ? undefined : b.campuses.join(', '), detail: `${b.tone} · ${b.audience}`, icon: 'megaphone' });
    },
    endBanner: (id) => {
      const b = usePlatform.getState().banners.find((x) => x.id === id);
      if (!b || b.endedAt) return;
      usePlatform.getState().endBanner(id);
      commit({}, { section: 'messaging', action: 'Ended a banner', target: b.title, campus: b.campuses === 'all' ? undefined : b.campuses.join(', '), icon: 'stop-circle' });
    },
    withdrawNotice: (id, title, campus, reason) => {
      usePlatform.getState().withdrawNotice(id, reason, hqMe.name);
      commit({}, { section: 'messaging', action: 'Withdrew an announcement', target: title, campus, detail: reason, icon: 'eye-off' });
    },
    restoreNotice: (id, title, campus) => {
      usePlatform.getState().restoreNotice(id);
      commit({}, { section: 'messaging', action: 'Restored an announcement', target: title, campus, icon: 'eye' });
    },

    runChecks: () => {
      // Sample: a fresh reading around each service's usual latency.
      const services = get().services.map((s) => (s.status === 'pending' ? s : { ...s, latency: Math.max(8, Math.round(s.latency * (0.85 + Math.random() * 0.3))) }));
      commit({ services, checkedAt: Date.now() }, { section: 'system', action: 'Ran health checks', target: `${services.length} services`, icon: 'pulse' });
    },
    setMinVersion: (platform, min, reason) => {
      const v = get().versions.find((x) => x.platform === platform);
      if (!v || v.min === min) return;
      commit({ versions: get().versions.map((x) => (x.platform === platform ? { ...x, min } : x)) }, { section: 'system', action: 'Changed the minimum version', target: platform, detail: `${v.min} → ${min} · ${reason}`, icon: 'phone-portrait' });
    },
  };
});

/** The settings version in force (what the console shows as current). */
export const useCurrentSettings = () => useHq((s) => s.settings[0]);
