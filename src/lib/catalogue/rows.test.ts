/// <reference types="node" />
// Unit tests for the row mappers (npm test): the rows supabase/seeds/sample-catalogue.sql inserts,
// as Supabase returns them, must map back to exactly the sample data the app shows in mock mode.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { events, type CampusEvent } from '../../data/events';
import { DEFAULT_HOURS, type WeeklyHours } from '../../data/hours';
import { vendors, type Vendor } from '../../data/vendors';
import { CATALOGUE_IDS } from './ids.generated';
import { eventFromRow, hoursFromRows, hoursToRows, isProductPhotoRef, OPEN_ALL_DAY, toKobo, vendorFromRow, type EventRow, type HourRow, type VendorRow } from './rows';

const DAY: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Lagos: UTC+1, no daylight saving. */
const OFFSET = 60;

/** A week's vendor_hours rows, encoded the way scripts/build-seed.mjs writes them. */
const seededHours = (week: WeeklyHours): HourRow[] =>
  Object.entries(week)
    .filter(([, d]) => d.open)
    .map(([day, d]) => ({ weekday: DAY[day], opens: d.allDay ? '00:00' : clock(d.from), closes: d.allDay ? '24:00' : clock(d.to) }));

/** A seeded store, as the catalogue query returns it (hours, sections and products embedded). */
function seededStore(v: Vendor, position: number): VendorRow {
  const section = (title: string) => CATALOGUE_IDS.sections[`${v.id}/${title}`];
  return {
    id: CATALOGUE_IDS.vendors[v.id],
    slug: v.id,
    name: v.name,
    tagline: v.tagline,
    category: v.category,
    emoji: v.emoji,
    cover_url: v.cover,
    gradient: v.gradient,
    place_id: v.placeId,
    location: v.location,
    delivery_fee_kobo: toKobo(v.deliveryFee),
    free_delivery_over_kobo: v.freeDeliveryOver == null ? null : toKobo(v.freeDeliveryOver),
    offers_pickup: v.fulfillment.includes('pickup'),
    offers_delivery: v.fulfillment.includes('delivery'),
    prep_min: v.prepMins[0],
    prep_max: v.prepMins[1],
    delivery_mins: v.deliveryMins,
    is_open: true,
    busy: false,
    // numeric columns arrive as strings
    rating: String(v.rating),
    review_count: v.reviews,
    verified_at: v.verified ? '2026-12-05T08:00:00+00:00' : null,
    promo: v.promo ?? null,
    position,
    vendor_hours: seededHours(DEFAULT_HOURS[v.id]),
    // the database returns embedded rows in no particular order
    product_sections: v.menu.map((s, i) => ({ id: section(s.title), title: s.title, shelf: s.shelf, position: i })).reverse(),
    products: v.menu
      .flatMap((s) =>
        s.items.map((item, i) => ({
          id: CATALOGUE_IDS.products[item.id],
          section_id: section(s.title),
          name: item.name,
          description: item.desc ?? null,
          price_kobo: toKobo(item.price),
          old_price_kobo: item.oldPrice == null ? null : toKobo(item.oldPrice),
          emoji: item.emoji,
          photos: item.photos ?? [],
          brand: item.brand ?? null,
          condition: item.condition ?? null,
          stock: item.stock ?? null,
          specs: item.specs ?? null,
          popular: !!item.popular,
          sold_out: !!item.soldOut,
          position: i,
        })),
      )
      .reverse(),
  };
}

/** Open/closed right now comes from the hours and the pause switch, not the row: leave it out. */
const comparable = (v: Vendor) => {
  const rest: Partial<Vendor> = { ...v, verified: !!v.verified };
  delete rest.isOpen;
  delete rest.opensAt;
  return rest;
};

/** Closed days keep no times in the database, and all-day days no from/to. */
const comparableHours = (week: WeeklyHours) =>
  Object.fromEntries(Object.entries(week).map(([day, d]) => [day, !d.open ? { open: false } : d.allDay ? { open: true, allDay: true } : { open: true, from: d.from, to: d.to, allDay: false }]));

describe('stores', () => {
  test('every seeded store maps back to its sample entry', () => {
    vendors.forEach((v, i) => {
      assert.deepEqual(comparable(vendorFromRow(seededStore(v, i), v)), comparable(v), v.id);
    });
  });

  test('busy mode and a store’s own new section show; a product without a section goes under More', () => {
    const v = vendors[0];
    const row = seededStore(v, 0);
    row.busy = true;
    row.product_sections = [...(row.product_sections ?? []), { id: 'new-section', title: 'Specials', shelf: v.menu[0].shelf, position: 99 }];
    row.products = [...(row.products ?? []), { ...row.products![0], id: 'new-product', section_id: null, name: 'Loose item', position: 99 }];
    const store = vendorFromRow(row, v);
    assert.equal(store.busy, true);
    assert.deepEqual(store.menu.at(-2), { title: 'Specials', shelf: v.menu[0].shelf, items: [] });
    assert.equal(store.menu.at(-1)?.title, 'More');
    assert.equal(store.menu.at(-1)?.items[0].name, 'Loose item');
  });
});

describe('opening hours', () => {
  test('every sample week survives the database', () => {
    for (const [id, week] of Object.entries(DEFAULT_HOURS)) {
      const back = hoursFromRows(seededHours(week));
      assert.ok(back, id);
      assert.deepEqual(comparableHours(back), comparableHours(week), id);
      const byDay = (rows: HourRow[]) => [...rows].sort((a, b) => a.weekday - b.weekday);
      assert.deepEqual(byDay(hoursToRows(back)), byDay(seededHours(week)), id);
    }
  });

  test('overnight, all-day and closed days', () => {
    const back = hoursFromRows([
      { weekday: 5, opens: '18:00', closes: '02:00' },
      { weekday: 6, opens: '00:00', closes: '24:00' },
    ])!;
    assert.deepEqual(back.fri, { open: true, from: 18 * 60, to: 2 * 60, allDay: false });
    assert.deepEqual(back.sat, { open: true, from: 0, to: 0, allDay: true });
    // a closed day keeps the first open day's times, ready for the hours editor
    assert.deepEqual(back.mon, { open: false, from: 18 * 60, to: 2 * 60, allDay: false });
  });

  test('a store with no hours isn’t limited by them', () => {
    assert.equal(hoursFromRows([]), undefined);
    assert.equal(hoursToRows(OPEN_ALL_DAY).length, 7);
  });
});

describe('events', () => {
  /** The event's next start in a fixed week (Sunday 6 December 2026), campus time. */
  const startsAt = (e: CampusEvent) => {
    const weekday = e.weekday === 'today' ? 6 : e.weekday;
    return new Date(Date.UTC(2026, 11, 6 + weekday, 0, e.start) - OFFSET * 60_000).toISOString();
  };
  const seededEvent = (e: CampusEvent): EventRow => ({
    id: CATALOGUE_IDS.events[e.id],
    title: e.title,
    category: e.category,
    photo_url: e.photo,
    emoji: e.emoji,
    gradient: e.gradient,
    starts_at: startsAt(e),
    duration_min: e.durationMin,
    venue: e.venue,
    place_id: e.placeId ?? null,
    capacity: e.capacity,
    about: e.about,
    highlights: e.highlights,
    dress_code: e.dressCode ?? null,
    ticket_tiers: e.tiers.map((t, i) => ({ id: CATALOGUE_IDS.tiers[`${e.id}/${t.id}`], name: t.name, price_kobo: toKobo(t.price), perks: t.perks, quantity: t.left ?? null, position: i })).reverse(),
  });

  test('every seeded event maps back to its sample entry, at its exact start', () => {
    for (const e of events) {
      const row = seededEvent(e);
      const { startsAt: at, weekday, ...back } = eventFromRow(row, [], OFFSET, e);
      const { weekday: sampleDay, ...sample } = e;
      assert.equal(at, Date.parse(row.starts_at), e.id);
      if (sampleDay !== 'today') assert.equal(weekday, sampleDay, e.id);
      assert.deepEqual(back, sample, e.id);
    }
  });

  test('tickets sold and held come off what’s left; sold ones count as going', () => {
    const e = events.find((x) => x.tiers.some((t) => t.left != null))!;
    const tier = e.tiers.find((t) => t.left != null)!;
    const row = seededEvent(e);
    const tierId = CATALOGUE_IDS.tiers[`${e.id}/${tier.id}`];
    const back = eventFromRow(row, [{ tier_id: tierId, sold: '3', held: 2 }], OFFSET, e);
    assert.equal(back.tiers.find((t) => t.id === tier.id)?.left, Math.max(0, tier.left! - 5));
    assert.equal(back.going, e.going + 3);
  });
});

describe('product photos', () => {
  test('only an upload’s reference is saved: never a web address, a sample photo or a file on this device', () => {
    assert.equal(isProductPhotoRef('products/rsu/fbfc4018-f33c-5638-a7f5-c891d6f3360b/0b9e2c41.jpg'), true);
    for (const p of [
      'photo-1665332195309-9d75071138f0', // a sample photo id
      'https://images.unsplash.com/photo-1665332195309-9d75071138f0?w=400',
      'blob:http://localhost:8081/9a1f',
      'file:///data/user/0/campus.hub/cache/a.jpg',
      'data:image/jpeg;base64,AAAA',
      'avatars/rsu/7f3c/0b9e.jpg', // another bucket
      'products/rsu/0b9e.jpg', // no owner folder
      '/products/rsu/7f3c/0b9e.jpg',
      '',
      null,
    ])
      assert.equal(isProductPhotoRef(p), false, String(p));
  });
});
