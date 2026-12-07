/**
 * Live mode: the catalogue from Supabase, and the vendor dashboard's writes. Row-level security
 * decides who may change what (supabase/migrations/…05_security.sql and …06100001_catalogue.sql).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import { events as sampleEvents } from '../../data/events';
import type { WeeklyHours } from '../../data/hours';
import { vendors as sampleVendors, type MenuItem } from '../../data/vendors';
import { appEventId, appProductId, appVendorId, dbProductId, dbVendorId, isSeededEvent, isSeededVendor } from './ids';
import { eventFromRow, hoursFromRows, hoursToRows, isProductPhotoRef, OPEN_ALL_DAY, toKobo, vendorFromRow, type EventRow, type TierCount, type VendorRow } from './rows';
import { CatalogueError, type Catalogue, type CatalogueRepository, type CatalogueWriter, type ProductPatch, type StorePatch } from './types';

type Client = () => Promise<SupabaseClient>;
type DbError = { message: string; code?: string } | null;

const VENDOR_SELECT = '*, vendor_hours(weekday, opens, closes), product_sections(id, title, shelf, position), products(*)';
const EVENT_SELECT = '*, ticket_tiers(*)';

const sampleVendor = (id: string) => (isSeededVendor(id) ? sampleVendors.find((v) => v.id === id) : undefined);
const sampleEvent = (id: string) => (isSeededEvent(id) ? sampleEvents.find((e) => e.id === id) : undefined);

export function liveRepository(opts: { client: Client; campusId: string; utcOffsetMin: number; now: () => number }): CatalogueRepository {
  return {
    mode: 'live',
    async load(): Promise<Catalogue> {
      const db = await opts.client();
      // Events that started up to two days ago may still be running (multi-day hackathons).
      const since = new Date(opts.now() - 2 * 86_400_000).toISOString();
      const [v, e, c] = await Promise.all([
        db.from('vendors').select(VENDOR_SELECT).eq('campus_id', opts.campusId).order('position').order('created_at'),
        // On sale only. Cancelled events stay readable (ticket holders and organisers look them up), and
        // organisers and door staff read their own drafts, but the catalogue lists neither.
        db.from('events').select(EVENT_SELECT).eq('campus_id', opts.campusId).eq('status', 'published').gte('starts_at', since).order('starts_at'),
        db.rpc('catalogue_event_counts', { p_campus: opts.campusId }),
      ]);
      const failed = v.error ?? e.error ?? c.error;
      if (failed) throw new CatalogueError('load_failed', failed.message);

      const vendorRows = (v.data ?? []) as VendorRow[];
      const hours: Record<string, WeeklyHours> = {};
      for (const row of vendorRows) hours[appVendorId(row.id)] = hoursFromRows(row.vendor_hours) ?? OPEN_ALL_DAY;
      const now = opts.now();
      const events = ((e.data ?? []) as EventRow[])
        // The event screens always sell from a tier: an event with none isn't ready to show.
        .filter((row) => (row.ticket_tiers?.length ?? 0) > 0)
        .map((row) => eventFromRow(row, (c.data ?? []) as TierCount[], opts.utcOffsetMin, sampleEvent(appEventId(row.id))))
        .filter((ev) => (ev.startsAt ?? 0) + ev.durationMin * 60_000 > now);
      return {
        vendors: vendorRows.map((row) => vendorFromRow(row, sampleVendor(appVendorId(row.id)))),
        events,
        hours,
      };
    },
  };
}

function fail(error: DbError): never {
  // 42501: row-level security or a column the role may not change.
  const denied = error?.code === '42501' || /row-level security|permission denied/i.test(error?.message ?? '');
  throw new CatalogueError(denied ? 'not_allowed' : 'write_failed', error?.message ?? 'Couldn’t save that change.');
}

/** Row-level security turns a forbidden update into one that changes nothing: treat that as refused. */
function changed(res: { data: unknown[] | null; error: DbError }) {
  if (res.error) fail(res.error);
  if (!res.data?.length) throw new CatalogueError('not_allowed', 'Your role in this store can’t change that.');
}

function idOf(id: string | null, what: string): string {
  if (!id) throw new CatalogueError('not_in_catalogue', `${what} isn’t in the database yet.`);
  return id;
}

/** Photos saved with a product: only uploads' references, never a web address or a file on this device. */
const savedPhotos = (photos?: string[]) => (photos ?? []).filter(isProductPhotoRef);

export function liveWriter(client: Client): CatalogueWriter {
  return {
    async updateProduct(itemId: string, patch: ProductPatch) {
      const row: Record<string, unknown> = {};
      if (patch.price != null) row.price_kobo = toKobo(patch.price);
      if (patch.oldPrice !== undefined) row.old_price_kobo = patch.oldPrice == null ? null : toKobo(patch.oldPrice);
      if (patch.soldOut != null) row.sold_out = patch.soldOut;
      if (patch.stock != null) row.stock = Math.max(0, Math.round(patch.stock));
      if (patch.photos) row.photos = savedPhotos(patch.photos);
      const db = await client();
      changed(await db.from('products').update(row).eq('id', idOf(dbProductId(itemId), 'This item')).select('id'));
    },

    async addProduct(vendorId: string, sectionTitle: string, item: Omit<MenuItem, 'id'>) {
      const db = await client();
      const vendor = idOf(dbVendorId(vendorId), 'This store');
      const section = await db.from('product_sections').select('id').eq('vendor_id', vendor).eq('title', sectionTitle).maybeSingle();
      if (section.error) fail(section.error);
      const sectionId = (section.data as { id: string } | null)?.id ?? null;
      const last = await db.from('products').select('position').eq('vendor_id', vendor).order('position', { ascending: false }).limit(1);
      const position = ((last.data as { position: number }[] | null)?.[0]?.position ?? 0) + 1;
      const res = await db
        .from('products')
        .insert({
          vendor_id: vendor,
          section_id: sectionId,
          name: item.name,
          description: item.desc ?? null,
          price_kobo: toKobo(item.price),
          old_price_kobo: item.oldPrice != null ? toKobo(item.oldPrice) : null,
          emoji: item.emoji,
          // An uploaded photo's reference; a picture that isn't an upload stays on this device.
          photos: savedPhotos(item.photos),
          brand: item.brand ?? null,
          condition: item.condition ?? null,
          stock: item.stock ?? null,
          specs: item.specs ?? null,
          popular: !!item.popular,
          sold_out: !!item.soldOut,
          position,
        })
        .select('id')
        .single();
      if (res.error) fail(res.error);
      return appProductId((res.data as { id: string }).id);
    },

    async addSection(vendorId: string, title: string, shelf: string) {
      const db = await client();
      const vendor = idOf(dbVendorId(vendorId), 'This store');
      const last = await db.from('product_sections').select('position').eq('vendor_id', vendor).order('position', { ascending: false }).limit(1);
      const position = ((last.data as { position: number }[] | null)?.[0]?.position ?? 0) + 1;
      const res = await db.from('product_sections').insert({ vendor_id: vendor, title, shelf, position }).select('id');
      if (res.error) fail(res.error);
    },

    async moveSection(vendorId: string, title: string, shelf: string) {
      const db = await client();
      changed(await db.from('product_sections').update({ shelf }).eq('vendor_id', idOf(dbVendorId(vendorId), 'This store')).eq('title', title).select('id'));
    },

    async setHours(vendorId: string, hours: WeeklyHours) {
      const db = await client();
      const vendor = idOf(dbVendorId(vendorId), 'This store');
      const rows = hoursToRows(hours).map((r) => ({ vendor_id: vendor, ...r }));
      if (rows.length) changed(await db.from('vendor_hours').upsert(rows, { onConflict: 'vendor_id,weekday' }).select('weekday'));
      const open = rows.map((r) => r.weekday);
      const closing = db.from('vendor_hours').delete().eq('vendor_id', vendor);
      const res = await (open.length ? closing.not('weekday', 'in', `(${open.join(',')})`) : closing);
      if (res.error) fail(res.error);
    },

    async updateStore(vendorId: string, patch: StorePatch) {
      const row: Record<string, unknown> = {};
      if (patch.isOpen != null) row.is_open = patch.isOpen;
      if (patch.busy != null) row.busy = patch.busy;
      const db = await client();
      changed(await db.from('vendors').update(row).eq('id', idOf(dbVendorId(vendorId), 'This store')).select('id'));
    },
  };
}
