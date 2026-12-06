/**
 * The catalogue (stores, products, menus, hours, events) and live orders, for the app.
 *
 *  · mock (no Supabase keys): the prototype's sample data, exactly as before.
 *  · live (`isLive`): read from Supabase, the vendor dashboard writes under row-level security.
 *  · orders and tickets go to the database only when payments are live too (`ordersLive`,
 *    EXPO_PUBLIC_PAYMENTS=paystack): a server order exists once Paystack charges for it.
 *
 * Screens use the hooks (hooks/use-catalogue, use-store-menu, use-live-vendor), never this file's
 * clients. Sample ids stay the app ids for the seeded rows; lib/catalogue/ids maps them.
 */
import { campus } from '@/data/campus';
import { backend, database, isLive, type Portal } from '@/lib/backend';
import { fromServer, trustedNow } from '@/lib/clock';
import { isLivePayments } from '@/lib/payments';

import { liveRepository, liveWriter } from './live';
import { mockRepository } from './mock';
import type { CatalogueRepository, CatalogueWriter } from './types';

export const catalogueLive = isLive;
/** Orders, tickets and the vendor's order queue come from the database (live backend and live payments). */
export const ordersLive = isLive && isLivePayments;

/** Catalogue reads are public: any portal's client works, signed in or not. */
export const catalogue: CatalogueRepository = isLive
  ? liveRepository({ client: () => database('student'), campusId: backend.campusId, utcOffsetMin: campus.utcOffsetMin, now: trustedNow })
  : mockRepository;

/** The vendor dashboard's writes, as the signed-in store member. Live mode only. */
export const catalogueWriter: CatalogueWriter | null = isLive ? liveWriter(() => database('vendor')) : null;

/** The database as the account the shared app is shopping with (student or staff). */
export async function buyerDatabase() {
  const { useSession } = await import('@/store/session');
  const as: Portal = useSession.getState().as;
  return { db: await database(as), userId: useSession.getState().accounts[as]?.userId ?? null };
}

export const vendorDatabase = () => database('vendor');

/** Server timestamps → the device-clock ms the app stores and formats through toTrusted. */
export const toDevice = fromServer;

export { applyEdits, type StoreEdits } from './edits';
export * from './ids';
export { marketProducts, menuFor, mockCatalogue, toProducts } from './mock';
export * from './orders';
export { isProductPhotoRef } from './rows';
export { CatalogueError, type Catalogue, type CatalogueRepository, type CatalogueWriter, type ProductPatch, type StorePatch } from './types';
