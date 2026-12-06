import type { CampusEvent } from '../../data/events';
import type { WeeklyHours } from '../../data/hours';
import type { Condition, MenuItem, Vendor } from '../../data/vendors';

/** What the app reads: every store (with its menu) and upcoming event, and each store's weekly hours. */
export type Catalogue = {
  vendors: Vendor[];
  events: CampusEvent[];
  /** By store id. A store without an entry uses FALLBACK_HOURS (mock) or is open all day (live: no hours set). */
  hours: Record<string, WeeklyHours>;
};

/**
 * Where the catalogue comes from. Mock: the prototype's sample data (src/data), with the vendor
 * dashboard's edits layered on by the hooks. Live: Supabase, read as whichever portal is asking.
 */
export interface CatalogueRepository {
  readonly mode: 'mock' | 'live';
  load(): Promise<Catalogue>;
}

/** A product change from the vendor dashboard. Prices are in naira, as everywhere in the app. */
export type ProductPatch = {
  price?: number;
  /** null removes the discount. */
  oldPrice?: number | null;
  soldOut?: boolean;
  stock?: number;
  /** The product's photos, newest first: only uploads' references are saved (isProductPhotoRef). */
  photos?: string[];
};

/** Store switches from the vendor dashboard. */
export type StorePatch = { isOpen?: boolean; busy?: boolean };

/**
 * Live mode: the vendor dashboard's writes, as the signed-in store member (row-level security
 * decides: owners and managers run the store, the kitchen keeps the menu and stock).
 * Ids are app ids; the repository maps them to database ids.
 */
export interface CatalogueWriter {
  updateProduct(itemId: string, patch: ProductPatch): Promise<void>;
  /** Adds an item to one of the store's sections; returns its new app id (the database uuid). */
  addProduct(vendorId: string, sectionTitle: string, item: Omit<MenuItem, 'id'>): Promise<string>;
  addSection(vendorId: string, title: string, shelf: string): Promise<void>;
  moveSection(vendorId: string, title: string, shelf: string): Promise<void>;
  /** Replaces the store's weekly hours (closed days are removed). */
  setHours(vendorId: string, hours: WeeklyHours): Promise<void>;
  updateStore(vendorId: string, patch: StorePatch): Promise<void>;
}

export type CatalogueErrorCode = 'not_in_catalogue' | 'load_failed' | 'not_allowed' | 'write_failed';

export class CatalogueError extends Error {
  code: CatalogueErrorCode;
  constructor(code: CatalogueErrorCode, message: string) {
    super(message);
    this.name = 'CatalogueError';
    this.code = code;
  }
}

export type { Condition };
