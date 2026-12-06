/// <reference types="node" />
// Unit tests for the catalogue's ids (npm test): the seed's UUID v5 ids, the mapping between the
// app's sample ids and the database's, and the generated seed files staying in step with src/data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { buildCatalogue, loadSampleData, NAMESPACE, ROOT, uuidv5 } from '../../../scripts/build-seed.mjs';
import { events } from '../../data/events';
import { products, vendors } from '../../data/vendors';
import { appEventId, appProductId, appTier, appVendorId, dbEventId, dbProductId, dbTierId, dbVendorId, isSeededEvent, isSeededVendor, isUuid } from './ids';
import { CATALOGUE_IDS } from './ids.generated';

/** A row created live (a new store or product): it has no sample id. */
const LIVE = '6f1c2d3e-4a5b-4c6d-8e7f-901234567890';

describe('UUID v5', () => {
  test('matches the standard', () => {
    // Python: uuid.uuid5(uuid.NAMESPACE_DNS, 'python.org'), the example in its documentation.
    assert.equal(uuidv5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8'), '886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });

  test('seed ids are <campus>/<kind>/<sample id> in the catalogue namespace, so they never change', () => {
    assert.equal(CATALOGUE_IDS.namespace, NAMESPACE);
    assert.equal(CATALOGUE_IDS.campus, 'rsu');
    assert.equal(uuidv5('rsu/vendor/iya-basira'), 'fbfc4018-f33c-5638-a7f5-c891d6f3360b');
    assert.equal(CATALOGUE_IDS.vendors['iya-basira'], 'fbfc4018-f33c-5638-a7f5-c891d6f3360b');
  });
});

describe('id mapping', () => {
  test('every sample store, product, event and ticket tier has a database id that maps back', () => {
    for (const v of vendors) {
      const db = dbVendorId(v.id);
      assert.ok(db && isUuid(db), v.id);
      assert.equal(appVendorId(db), v.id);
      assert.ok(isSeededVendor(v.id), v.id);
    }
    for (const p of products) {
      const db = dbProductId(p.item.id);
      assert.ok(db && isUuid(db), p.item.id);
      assert.equal(appProductId(db), p.item.id);
    }
    for (const e of events) {
      const db = dbEventId(e.id);
      assert.ok(db && isUuid(db), e.id);
      assert.equal(appEventId(db), e.id);
      assert.ok(isSeededEvent(e.id), e.id);
      for (const t of e.tiers) {
        const tier = dbTierId(e.id, t.id);
        assert.ok(tier && isUuid(tier), `${e.id}/${t.id}`);
        assert.deepEqual(appTier(tier), { eventId: e.id, tierId: t.id });
      }
    }
  });

  test('no two rows share an id (tiers with the same name in two events included)', () => {
    for (const map of [CATALOGUE_IDS.vendors, CATALOGUE_IDS.sections, CATALOGUE_IDS.products, CATALOGUE_IDS.events, CATALOGUE_IDS.tiers]) {
      const ids = Object.values(map);
      assert.equal(new Set(ids).size, ids.length);
    }
  });

  test('rows created live keep their uuid as the app id', () => {
    assert.equal(dbVendorId(LIVE), LIVE);
    assert.equal(appVendorId(LIVE), LIVE);
    assert.equal(dbProductId(LIVE), LIVE);
    assert.equal(appProductId(LIVE), LIVE);
    assert.equal(dbEventId(LIVE), LIVE);
    assert.equal(appEventId(LIVE), LIVE);
    assert.equal(dbTierId('any-event', LIVE), LIVE);
    assert.deepEqual(appTier(LIVE), { eventId: null, tierId: LIVE });
    assert.equal(isSeededVendor(LIVE), false);
  });

  test('a sample id passes through the reverse mapping, so links can carry either id', () => {
    assert.equal(appVendorId('iya-basira'), 'iya-basira');
    assert.equal(appEventId(events[0].id), events[0].id);
    assert.equal(appEventId(CATALOGUE_IDS.events[events[0].id]), events[0].id);
  });

  test('an id the database can’t know is null, never sent as it is', () => {
    assert.equal(dbVendorId('not-a-store'), null);
    // The dashboard's temporary id for a product it is still saving.
    assert.equal(dbProductId('new-1733400000000'), null);
    assert.equal(dbEventId('not-an-event'), null);
    assert.equal(dbTierId(events[0].id, 'not-a-tier'), null);
  });
});

describe('generated files', () => {
  test('match src/data (run `npm run seed:build` after changing the sample data)', async () => {
    const { files } = buildCatalogue(await loadSampleData());
    for (const [path, text] of Object.entries(files)) {
      assert.equal(readFileSync(join(ROOT, path), 'utf8').replace(/\r\n/g, '\n'), text, `${path} is out of date: run npm run seed:build`);
    }
  });
});
