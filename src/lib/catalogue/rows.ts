/**
 * Database rows ↔ the app's catalogue shapes. Pure, so the seeded rows can be checked to map back
 * to exactly the sample data (rows.test.ts). Prices are kobo in the database and naira in the app.
 */
import type { CampusEvent, EventCategory, TicketTier } from '../../data/events';
import { ALL_DAYS, h, week, WEEK, type DayKey, type WeeklyHours } from '../../data/hours';
import { categoryById, type CategoryId, type Condition, type Fulfillment, type MenuItem, type MenuSection, type Vendor } from '../../data/vendors';
import type { GradientName } from '../../theme/tokens';
import { appEventId, appProductId, appTier, appVendorId } from './ids';

export type HourRow = { weekday: number; opens: string; closes: string };
export type SectionRow = { id: string; title: string; shelf: string; position: number };
export type ProductRow = {
  id: string;
  vendor_id?: string;
  section_id: string | null;
  name: string;
  description: string | null;
  price_kobo: number;
  old_price_kobo: number | null;
  emoji: string | null;
  photos: string[] | null;
  brand: string | null;
  condition: Condition | null;
  stock: number | null;
  specs: [string, string][] | null;
  popular: boolean;
  sold_out: boolean;
  position: number;
};
export type VendorRow = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  category: CategoryId;
  emoji: string | null;
  cover_url: string | null;
  gradient: string | null;
  place_id: string | null;
  location: string | null;
  delivery_fee_kobo: number;
  free_delivery_over_kobo: number | null;
  offers_pickup: boolean;
  offers_delivery: boolean;
  prep_min: number;
  prep_max: number;
  delivery_mins: number;
  is_open: boolean;
  busy: boolean;
  rating: number | string;
  review_count: number;
  verified_at: string | null;
  promo: string | null;
  position: number;
  vendor_hours?: HourRow[] | null;
  product_sections?: SectionRow[] | null;
  products?: ProductRow[] | null;
};
export type TierRow = { id: string; name: string; price_kobo: number; perks: string | null; quantity: number | null; position: number };
export type EventRow = {
  id: string;
  title: string;
  category: EventCategory;
  photo_url: string | null;
  emoji: string | null;
  gradient: string | null;
  starts_at: string;
  duration_min: number;
  venue: string;
  place_id: string | null;
  capacity: number;
  about: string | null;
  highlights: string[] | null;
  dress_code: string | null;
  ticket_tiers?: TierRow[] | null;
};
/** catalogue_event_counts(): tickets sold (valid or used) and held (waiting for payment) per tier. */
export type TierCount = { event_id?: string; tier_id: string; sold: number | string; held: number | string };

const DAY_NUMBER: Record<DayKey, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;
export const toNaira = (kobo: number | string) => Number(kobo) / 100;
export const toKobo = (naira: number) => Math.round(naira * 100);

/**
 * A product photo the app may save to the database: the reference an upload returns,
 * `products/<campus>/<owner>/<file>` (lib/media's ref for the products bucket). Never a web
 * address, a sample photo id or a file on this device: those stay on the phone that chose them.
 */
export function isProductPhotoRef(value: string | null | undefined): value is string {
  if (!value || value.includes(':')) return false;
  const [bucket, ...path] = value.split('/');
  return bucket === 'products' && path.filter(Boolean).length >= 3;
}
const minutesOf = (t: string) => {
  const [hh, mm] = t.split(':').map(Number);
  return hh * 60 + (mm || 0);
};
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** A store that set no hours is not limited by them (the database lets it take orders any time). */
export const OPEN_ALL_DAY: WeeklyHours = week(ALL_DAYS, 0, 0, true);

/**
 * Weekly hours from vendor_hours rows: no row is a closed day (it keeps the first open day's times,
 * for the hours editor), 00:00–24:00 is all day, and a closing time before the opening runs past
 * midnight. Undefined when the store set no hours at all.
 */
export function hoursFromRows(rows: HourRow[] | null | undefined): WeeklyHours | undefined {
  if (!rows?.length) return undefined;
  const byDay = new Map(rows.map((r) => [r.weekday, r]));
  const span = (r: HourRow) => {
    const from = minutesOf(r.opens);
    const to = minutesOf(r.closes);
    const allDay = from === 0 && to === 24 * 60;
    return { from: allDay ? 0 : from, to: allDay ? 0 : to % (24 * 60), allDay };
  };
  const firstOpen = WEEK.map((d) => byDay.get(DAY_NUMBER[d.key])).find(Boolean);
  const closed = firstOpen ? span(firstOpen) : { from: h(8), to: h(21) };
  const out = {} as WeeklyHours;
  for (const { key } of WEEK) {
    const row = byDay.get(DAY_NUMBER[key]);
    out[key] = row ? { open: true, ...span(row) } : { open: false, from: closed.from, to: closed.to, allDay: false };
  }
  return out;
}

/** vendor_hours rows for a week: open days only. */
export function hoursToRows(hours: WeeklyHours): HourRow[] {
  return WEEK.filter(({ key }) => hours[key].open).map(({ key }) => {
    const d = hours[key];
    return { weekday: DAY_NUMBER[key], opens: d.allDay ? '00:00' : clock(d.from), closes: d.allDay ? '24:00' : clock(d.to) };
  });
}

export function itemFromRow(p: ProductRow): MenuItem {
  const item: MenuItem = { id: appProductId(p.id), name: p.name, price: toNaira(p.price_kobo), emoji: p.emoji ?? '🛍️' };
  if (p.description != null) item.desc = p.description;
  if (p.popular) item.popular = true;
  if (p.sold_out) item.soldOut = true;
  if (p.photos?.length) item.photos = p.photos;
  if (p.old_price_kobo != null) item.oldPrice = toNaira(p.old_price_kobo);
  if (p.brand != null) item.brand = p.brand;
  if (p.condition != null) item.condition = p.condition;
  if (p.stock != null) item.stock = p.stock;
  if (p.specs != null) item.specs = p.specs;
  return item;
}

/**
 * A store from its row (with vendor_hours, product_sections and products embedded). Products
 * without a section go in a last "More" section on the department's first shelf. `sample` is the
 * seeded store's sample entry, for what the database doesn't hold yet (sponsored placements).
 */
export function vendorFromRow(row: VendorRow, sample?: Vendor): Vendor {
  const dept = categoryById(row.category);
  const sections = [...(row.product_sections ?? [])].sort(byPosition);
  const products = [...(row.products ?? [])].sort(byPosition);
  const known = new Set(sections.map((s) => s.id));
  const menu: MenuSection[] = sections.map((s) => ({ title: s.title, shelf: s.shelf, items: products.filter((p) => p.section_id === s.id).map(itemFromRow) }));
  const loose = products.filter((p) => !p.section_id || !known.has(p.section_id));
  if (loose.length) menu.push({ title: 'More', shelf: dept.shelves[0].id, items: loose.map(itemFromRow) });
  const fulfillment: Fulfillment[] = [];
  if (row.offers_pickup) fulfillment.push('pickup');
  if (row.offers_delivery) fulfillment.push('delivery');

  const vendor: Vendor = {
    id: appVendorId(row.id),
    cover: row.cover_url ?? '',
    name: row.name,
    tagline: row.tagline ?? '',
    category: row.category,
    emoji: row.emoji ?? dept.emoji,
    gradient: (row.gradient as GradientName | null) ?? dept.gradient,
    rating: Number(row.rating),
    reviews: row.review_count,
    prepMins: [row.prep_min, row.prep_max],
    deliveryMins: row.delivery_mins,
    deliveryFee: toNaira(row.delivery_fee_kobo),
    fulfillment,
    placeId: row.place_id ?? '',
    location: row.location ?? '',
    isOpen: row.is_open,
    verified: row.verified_at != null,
    menu,
  };
  if (row.free_delivery_over_kobo != null) vendor.freeDeliveryOver = toNaira(row.free_delivery_over_kobo);
  if (row.promo != null) vendor.promo = row.promo;
  if (row.busy) vendor.busy = true;
  if (sample?.sponsored) vendor.sponsored = true;
  return vendor;
}

/**
 * An event from its row (with ticket_tiers embedded). Its weekday and start time are worked out in
 * the campus time zone (`utcOffsetMin`); `startsAt` keeps the exact moment. "Going" counts tickets
 * sold; a seeded sample event adds its sample crowd and friends, which the database doesn't hold.
 */
export function eventFromRow(row: EventRow, counts: TierCount[], utcOffsetMin: number, sample?: CampusEvent): CampusEvent {
  const startsAt = Date.parse(row.starts_at);
  const local = new Date(startsAt + utcOffsetMin * 60_000);
  const rows = [...(row.ticket_tiers ?? [])].sort(byPosition);
  const countOf = (tierId: string) => counts.find((c) => c.tier_id === tierId);
  const tiers = rows.map((t): TicketTier => {
    const c = countOf(t.id);
    const tier: TicketTier = { id: appTier(t.id).tierId, name: t.name, price: toNaira(t.price_kobo), perks: t.perks ?? '' };
    if (t.quantity != null) tier.left = Math.max(0, t.quantity - Number(c?.sold ?? 0) - Number(c?.held ?? 0));
    return tier;
  });
  const sold = rows.reduce((n, t) => n + Number(countOf(t.id)?.sold ?? 0), 0);

  const event: CampusEvent = {
    id: appEventId(row.id),
    title: row.title,
    hostId: sample?.hostId ?? '',
    category: row.category,
    photo: row.photo_url ?? '',
    emoji: row.emoji ?? '🎟️',
    gradient: (row.gradient as GradientName | null) ?? sample?.gradient ?? 'coral',
    weekday: local.getUTCDay(),
    start: local.getUTCHours() * 60 + local.getUTCMinutes(),
    startsAt,
    durationMin: row.duration_min,
    venue: row.venue,
    going: (sample?.going ?? 0) + sold,
    capacity: row.capacity,
    friends: sample?.friends ?? [],
    about: row.about ?? '',
    highlights: row.highlights ?? [],
    tiers,
  };
  if (sample?.communityId) event.communityId = sample.communityId;
  if (row.place_id != null) event.placeId = row.place_id;
  if (row.dress_code != null) event.dressCode = row.dress_code;
  return event;
}
