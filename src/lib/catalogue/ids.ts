import { CATALOGUE_IDS } from './ids.generated';

/**
 * App ids ↔ database ids for the catalogue.
 *
 * The app keeps using the sample ids (`iya-basira`, `ib-jollof`, `nacoss-dinner`) for the seeded
 * sample rows, in mock and live mode alike, so routes, carts and the vendor dashboard's edits stay
 * the same. Rows created live (a new store, a product added in the dashboard) have no sample id:
 * their app id is the database's uuid. Anything sent to the server goes through `db…Id` first.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (id: string) => UUID.test(id);

const invert = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).map(([app, db]) => [db, app]));
const back = {
  vendors: invert(CATALOGUE_IDS.vendors),
  products: invert(CATALOGUE_IDS.products),
  events: invert(CATALOGUE_IDS.events),
  tiers: invert(CATALOGUE_IDS.tiers),
};

/** The database id for an app id: the seeded id for a sample id, the id itself for a live row, else null. */
const toDb = (map: Record<string, string>, appId: string): string | null => map[appId] ?? (isUuid(appId) ? appId : null);

export const dbVendorId = (appId: string) => toDb(CATALOGUE_IDS.vendors, appId);
export const dbProductId = (appId: string) => toDb(CATALOGUE_IDS.products, appId);
export const dbEventId = (appId: string) => toDb(CATALOGUE_IDS.events, appId);
/** Ticket tiers are only unique within their event (`regular`, `vip`), so the event comes too. */
export const dbTierId = (eventId: string, tierId: string) => CATALOGUE_IDS.tiers[`${eventId}/${tierId}`] ?? (isUuid(tierId) ? tierId : null);

/** The app id for a database id: the sample id for a seeded row, the uuid for anything else. */
export const appVendorId = (dbId: string) => back.vendors[dbId] ?? dbId;
export const appProductId = (dbId: string) => back.products[dbId] ?? dbId;
export const appEventId = (dbId: string) => back.events[dbId] ?? dbId;
/** A tier's app id within its event (`vip`), and that event's app id. */
export function appTier(dbId: string): { eventId: string | null; tierId: string } {
  const key = back.tiers[dbId];
  if (!key) return { eventId: null, tierId: dbId };
  const slash = key.indexOf('/');
  return { eventId: key.slice(0, slash), tierId: key.slice(slash + 1) };
}

/** True for the seeded sample rows, whose missing details (sponsored, friends going) come from the sample data. */
export const isSeededVendor = (appId: string) => appId in CATALOGUE_IDS.vendors;
export const isSeededEvent = (appId: string) => appId in CATALOGUE_IDS.events;

/** The campus the sample catalogue was seeded on. */
export const SEEDED_CAMPUS = CATALOGUE_IDS.campus;
