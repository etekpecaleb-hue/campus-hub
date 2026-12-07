import { create } from 'zustand';

import { isLive, type Portal } from '@/lib/backend';
import { fromServer, toTrusted } from '@/lib/clock';
import {
  admitInKit,
  applyResults,
  judge,
  mergeKit,
  newScanId,
  pendingScans,
  scanOf,
  tickets,
  TicketsError,
  toServerScans,
  type DoorKit,
  type Scan,
} from '@/lib/tickets';
import { readSaved, writeSaved } from '@/lib/tickets/device';

/**
 * The door phone: each event's downloaded list (the kit) and this phone's scans, kept on the phone
 * in live mode so the door keeps working with no signal. Scans are judged here at once
 * (lib/tickets/door), sent straight away when there's signal, and queued when there isn't; `sync`
 * sends the queue (idempotent: a scan id is only ever counted once).
 */
type Saved = { v: 1; device: string; kits: Record<string, DoorKit>; scans: Record<string, Scan[]> };

type DoorState = {
  device: string;
  kits: Record<string, DoorKit>;
  scans: Record<string, Scan[]>;
  loaded: boolean;
  load: () => Promise<void>;
  /** Fetches the door list: everything the first time, then only what changed. */
  download: (portal: Portal, eventId: string) => Promise<void>;
  /** Judges a scanned QR or typed code, records it, and checks it in with the server if there's signal. */
  scan: (portal: Portal, eventId: string, text: string) => Promise<Scan>;
  /** Sends the queued scans. Returns how many went and how many the server overruled. */
  sync: (portal: Portal, eventId: string) => Promise<{ sent: number; flagged: number }>;
};

const KEY = 'campus-hub-door';
/** How many scans per event the phone keeps (newest first). */
const KEEP = 2000;

const save = (s: Pick<DoorState, 'device' | 'kits' | 'scans'>) => {
  if (isLive) void writeSaved(KEY, { v: 1, device: s.device, kits: s.kits, scans: s.scans } satisfies Saved);
};

const randomDevice = () => `door-${newScanId().slice(0, 6)}`;

export const useDoor = create<DoorState>((set, get) => ({
  device: randomDevice(),
  kits: {},
  scans: {},
  loaded: !isLive,

  load: async () => {
    if (get().loaded) return;
    const saved = await readSaved<Saved>(KEY);
    if (saved?.v === 1) set({ device: saved.device || get().device, kits: { ...saved.kits, ...get().kits }, scans: { ...saved.scans, ...get().scans } });
    set({ loaded: true });
  },

  download: async (portal, eventId) => {
    await get().load();
    const before = get().kits[eventId] ?? null;
    const row = await tickets.doorKit(portal, eventId, before?.since);
    let kit = mergeKit(before, row, fromServer, Date.now());
    // No pass issued yet: make the event's key now, while there's signal, so passes issued later
    // can still be checked offline.
    if (!kit.passKey && isLive) {
      try {
        const { publicKey } = await tickets.eventKey(portal, eventId);
        kit = { ...kit, passKey: publicKey };
      } catch {
        // Passes not switched on yet: typed codes still work.
      }
    }
    // A delta that missed the scans this phone made since: keep this phone's admissions.
    for (const s of get().scans[eventId] ?? []) if (!s.synced) kit = admitInKit(kit, s);
    set((s) => ({ kits: { ...s.kits, [eventId]: kit } }));
    save(get());
  },

  scan: async (portal, eventId, text) => {
    await get().load();
    let kit = get().kits[eventId];
    if (!kit) {
      await get().download(portal, eventId);
      kit = get().kits[eventId];
    }
    let verdict = judge(text, kit, get().scans[eventId] ?? []);
    if (verdict.reason === 'no_key') {
      // The door list is older than the first pass: refresh it and judge again.
      await get().download(portal, eventId).catch(() => undefined);
      kit = get().kits[eventId];
      verdict = judge(text, kit, get().scans[eventId] ?? []);
    }
    let scan = scanOf(verdict, newScanId(), Date.now(), false);
    const record = (next: Scan, nextKit: DoorKit) =>
      set((s) => ({
        kits: { ...s.kits, [eventId]: nextKit },
        scans: { ...s.scans, [eventId]: [next, ...(s.scans[eventId] ?? []).filter((x) => x.scanId !== next.scanId)].slice(0, KEEP) },
      }));
    record(scan, admitInKit(kit, scan));
    save(get());

    try {
      const [sent] = toServerScans([scan], get().device, toTrusted);
      const result = await tickets.checkIn(portal, eventId, sent);
      const applied = applyResults([scan], get().kits[eventId], [result], fromServer);
      scan = { ...applied.scans[0], offline: false };
      record(scan, applied.kit ?? get().kits[eventId]);
    } catch (e) {
      // No signal: the door's own answer stands and the scan waits in the queue.
      if (e instanceof TicketsError && e.code === 'offline') {
        scan = { ...scan, offline: true };
        record(scan, get().kits[eventId]);
      } else throw e;
    } finally {
      save(get());
    }
    return scan;
  },

  sync: async (portal, eventId) => {
    await get().load();
    const queue = pendingScans(get().scans[eventId] ?? []);
    if (!queue.length) return { sent: 0, flagged: 0 };
    let sent = 0;
    let flagged = 0;
    for (let i = 0; i < queue.length; i += 500) {
      const batch = queue.slice(i, i + 500);
      const results = await tickets.checkInMany(portal, eventId, toServerScans(batch, get().device, toTrusted));
      const applied = applyResults(get().scans[eventId] ?? [], get().kits[eventId] ?? null, results, fromServer);
      sent += batch.length;
      flagged += applied.scans.filter((s) => s.flagged && batch.some((b) => b.scanId === s.scanId)).length;
      set((s) => ({ scans: { ...s.scans, [eventId]: applied.scans }, ...(applied.kit ? { kits: { ...s.kits, [eventId]: applied.kit } } : {}) }));
      save(get());
    }
    return { sent, flagged };
  },
}));
