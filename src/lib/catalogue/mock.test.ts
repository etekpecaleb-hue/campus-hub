/// <reference types="node" />
// Unit tests for the mock catalogue (npm test): mock mode must show exactly the prototype's sample
// data, with the vendor dashboard's edits on its own store only.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { BUSINESS_VENDOR_ID } from '../../data/business';
import { events } from '../../data/events';
import { DEFAULT_HOURS } from '../../data/hours';
import { products, vendors, type Vendor } from '../../data/vendors';
import type { StoreEdits } from './edits';
import { marketProducts, menuFor, mockCatalogue, mockRepository, toProducts } from './mock';

const NO_EDITS: StoreEdits = { soldOut: {}, prices: {}, oldPrices: {}, stock: {}, photos: {}, sectionShelves: {}, extraSections: [], extraItems: [] };
const biz = vendors.find((v) => v.id === BUSINESS_VENDOR_ID)!;
const other = vendors.find((v) => v.id !== BUSINESS_VENDOR_ID)!;
const firstItem = (v: Vendor) => v.menu[0].items[0];

describe('mock catalogue', () => {
  test('is the sample data itself, the very same arrays the screens used before', async () => {
    assert.equal(mockCatalogue.vendors, vendors);
    assert.equal(mockCatalogue.events, events);
    assert.equal(mockCatalogue.hours, DEFAULT_HOURS);
    assert.equal(await mockRepository.load(), mockCatalogue);
    assert.equal(mockRepository.mode, 'mock');
  });
});

describe('store menus', () => {
  const edits: StoreEdits = {
    ...NO_EDITS,
    prices: { [firstItem(biz).id]: 9999, [firstItem(other).id]: 9999 },
    soldOut: { [firstItem(biz).id]: true },
    sectionShelves: { [biz.menu[0].title]: 'snacks' },
    extraSections: [{ title: 'Specials', shelf: biz.menu[0].shelf, items: [] }],
    extraItems: [{ section: 'Specials', item: { id: 'new-1', name: 'Pepper soup', price: 1500, emoji: '🍲' } }],
  };

  test('another store shows its menu untouched', () => {
    assert.equal(menuFor(other, BUSINESS_VENDOR_ID, edits), other.menu);
  });

  test('the dashboard’s own store shows its edits', () => {
    const menu = menuFor(biz, BUSINESS_VENDOR_ID, edits);
    assert.equal(menu[0].items[0].price, 9999);
    assert.equal(menu[0].items[0].soldOut, true);
    assert.equal(menu[0].shelf, 'snacks');
    assert.deepEqual(
      menu.at(-1)?.items.map((i) => i.name),
      ['Pepper soup'],
    );
    assert.equal(menu.length, biz.menu.length + 1);
  });

  test('without a signed-in store, nothing is edited', () => {
    assert.equal(menuFor(biz, null, edits), biz.menu);
  });
});

describe('market products', () => {
  test('every sample product, the dashboard’s store last, as the Market has always listed them', () => {
    const list = marketProducts(vendors, BUSINESS_VENDOR_ID, NO_EDITS);
    assert.equal(list.length, products.length);
    const own = list.filter((p) => p.vendor.id === BUSINESS_VENDOR_ID);
    assert.deepEqual(
      list.slice(0, list.length - own.length),
      products.filter((p) => p.vendor.id !== BUSINESS_VENDOR_ID),
    );
    assert.deepEqual(
      own.map((p) => p.item.id),
      products.filter((p) => p.vendor.id === BUSINESS_VENDOR_ID).map((p) => p.item.id),
    );
  });

  test('a new item and a new price reach the Market', () => {
    const list = marketProducts(vendors, BUSINESS_VENDOR_ID, {
      ...NO_EDITS,
      prices: { [firstItem(biz).id]: 2700 },
      extraItems: [{ section: biz.menu[0].title, item: { id: 'new-2', name: 'Asun', price: 2000, emoji: '🍖' } }],
    });
    assert.equal(list.length, products.length + 1);
    assert.equal(list.find((p) => p.item.id === firstItem(biz).id)?.item.price, 2700);
    assert.equal(list.find((p) => p.item.id === 'new-2')?.vendor.id, BUSINESS_VENDOR_ID);
  });

  test('a live catalogue (any other list) is listed from its own stores', () => {
    const live = [other];
    assert.deepEqual(
      marketProducts(live, null, NO_EDITS),
      toProducts(other, other.menu),
    );
  });
});
