// Builds the catalogue seed from the app's sample data, with database ids that never change.
//
//   npm run seed:build            writes the files below
//   npm run seed:build -- --check fails if any of them is out of date with src/data
//
// Reads src/data — the Market's departments and shelves, the delivery spots, the sample stores with
// their hours, sections and products, and the sample events with their ticket tiers — and writes:
//
//   supabase/seeds/campus.sql            departments, shelves and drop spots (every project, production too)
//   supabase/seeds/sample-catalogue.sql  the sample stores and events (staging, demos and tests; never production)
//   src/lib/catalogue/ids.generated.ts   sample id → database id, for the app (lib/catalogue/ids)
//
// A database id is the UUID v5 of a readable name in Campus Hub's namespace, such as
// `rsu/vendor/iya-basira` or `rsu/tier/nacoss-dinner/vip`, so the same sample id gets the same
// database id on every run and every machine. The sample files in src/data stay the mock source.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Campus Hub's UUID v5 namespace for catalogue ids (itself v5 of "campus-hub catalogue" in the DNS namespace). */
export const NAMESPACE = 'bb377f04-2b55-5664-a7a0-d3e85d750382';

/** The chapter the sample data belongs to (theme/chapter.ts, campuses.id). */
export const CAMPUS_ID = 'rsu';

/** A lecturer's own office is an example in the app; staff will add their own spots. */
const PERSONAL_SPOTS = new Set(['office-cs']);

const DAY_NUMBER = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** RFC 4122 version 5 (SHA-1, name-based) UUID. */
export function uuidv5(name, namespace = NAMESPACE) {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex');
  const b = createHash('sha1').update(ns).update(name, 'utf8').digest().subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ── SQL literals ───────────────────────────────────────────────────────────────────────────────
const q = (v) => (v == null ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const textArray = (list) => (list?.length ? `array[${list.map(q).join(', ')}]::text[]` : `'{}'::text[]`);
const jsonb = (v) => (v == null ? 'null' : `${q(JSON.stringify(v))}::jsonb`);
const kobo = (naira) => (naira == null ? null : Math.round(naira * 100));
const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const values = (rows) => rows.map((r) => `  (${r.join(', ')})`).join(',\n');

function unique(map, key, value, what) {
  if (key in map) throw new Error(`Two ${what} share the id "${key}": ids must be unique for the seed`);
  map[key] = value;
}

/**
 * Everything the seed needs, from the sample data. Pure: give it the arrays from src/data.
 * Returns the id map and the three generated files' text.
 */
export function buildCatalogue({ categories, vendors, hours, events, dropSpots, officeSpots, campusId = CAMPUS_ID }) {
  const id = (kind, ...parts) => uuidv5([campusId, kind, ...parts].join('/'));
  const ids = { campus: campusId, namespace: NAMESPACE, vendors: {}, sections: {}, products: {}, events: {}, tiers: {} };

  // ── Departments, shelves, drop spots ──
  const departments = categories.map((c, i) => [q(c.id), q(c.label), q(c.title), q(c.emoji), q(c.kind), i]);
  const shelves = categories.flatMap((c) => c.shelves.map((s, i) => [q(s.id), q(c.id), q(s.label), i]));
  const shelfIds = new Set(categories.flatMap((c) => c.shelves.map((s) => s.id)));
  const spots = [
    ...dropSpots.map((d) => ({ ...d, kind: 'student' })),
    ...officeSpots.filter((d) => !PERSONAL_SPOTS.has(d.id)).map((d) => ({ ...d, kind: 'office' })),
  ].map((d) => [q(d.id), q(campusId), q(d.label), q(d.detail), q(d.kind), q(d.placeId)]);

  // ── Stores ──
  const vendorRows = [];
  const hourRows = [];
  const sectionRows = [];
  const productRows = [];
  vendors.forEach((v, position) => {
    const vid = id('vendor', v.id);
    unique(ids.vendors, v.id, vid, 'stores');
    vendorRows.push([
      q(vid), q(campusId), q(v.id), q(v.name), q(v.tagline), q(v.category), q(v.emoji), q(v.cover), q(v.gradient),
      q(v.placeId), q(v.location), kobo(v.deliveryFee), q(kobo(v.freeDeliveryOver)),
      v.fulfillment.includes('pickup'), v.fulfillment.includes('delivery'), v.prepMins[0], v.prepMins[1], v.deliveryMins,
      true, v.rating, v.reviews, v.verified ? 'now()' : 'null', q(v.promo), position,
    ]);

    // Closed days have no row; open all day is 00:00–24:00; a closing time before the opening
    // time runs past midnight, as in the app.
    const week = hours[v.id];
    if (!week) throw new Error(`No sample hours for ${v.id} (src/data/hours.ts → DEFAULT_HOURS)`);
    for (const [day, d] of Object.entries(week)) {
      if (!d.open) continue;
      hourRows.push([q(vid), DAY_NUMBER[day], q(d.allDay ? '00:00' : clock(d.from)), q(d.allDay ? '24:00' : clock(d.to))]);
    }

    v.menu.forEach((section, sPos) => {
      if (!shelfIds.has(section.shelf)) throw new Error(`${v.id} → "${section.title}" sits on an unknown shelf "${section.shelf}"`);
      const sid = id('section', v.id, section.title);
      unique(ids.sections, `${v.id}/${section.title}`, sid, 'sections');
      sectionRows.push([q(sid), q(vid), q(section.title), q(section.shelf), sPos]);
      section.items.forEach((item, iPos) => {
        const pid = id('product', item.id);
        unique(ids.products, item.id, pid, 'products');
        productRows.push([
          q(pid), q(vid), q(sid), q(item.name), q(item.desc), kobo(item.price), q(kobo(item.oldPrice)), q(item.emoji),
          textArray(item.photos), q(item.brand), q(item.condition), q(item.stock), jsonb(item.specs),
          !!item.popular, !!item.soldOut, iPos,
        ]);
      });
    });
  });

  // ── Events ──
  const eventRows = [];
  const tierRows = [];
  for (const e of events) {
    const eid = id('event', e.id);
    unique(ids.events, e.id, eid, 'events');
    const weekday = e.weekday === 'today' ? 'null' : e.weekday;
    eventRows.push([
      q(eid), q(campusId), q(e.title), q(e.category), q(e.photo), q(e.emoji), q(e.gradient),
      `public.catalogue_next_slot(${q(campusId)}, ${weekday}, ${e.start}, ${e.durationMin})`,
      e.durationMin, q(e.venue), q(e.placeId), e.capacity, q(e.about), textArray(e.highlights), q(e.dressCode),
    ]);
    e.tiers.forEach((t, position) => {
      const tid = id('tier', e.id, t.id);
      unique(ids.tiers, `${e.id}/${t.id}`, tid, 'ticket tiers');
      tierRows.push([q(tid), q(eid), q(t.name), kobo(t.price), q(t.perks), q(t.left), position]);
    });
  }

  const header = (what) => `-- GENERATED by \`npm run seed:build\` (scripts/build-seed.mjs) from src/data. Do not edit by hand:\n-- change the sample data and run it again.\n--\n${what}\n`;

  const campusSql = `${header(`-- The Market's departments and shelves (src/data/vendors.ts → categories) and the delivery spots
-- (src/data/campus.ts). Safe on every project, production included. Run after seed.sql; running it
-- again brings labels in step with the app and changes nothing else.`)}
insert into public.market_departments (id, label, title, emoji, kind, position) values
${values(departments)}
on conflict (id) do update set label = excluded.label, title = excluded.title, emoji = excluded.emoji, kind = excluded.kind, position = excluded.position;

insert into public.market_shelves (id, department, label, position) values
${values(shelves)}
on conflict (id) do update set department = excluded.department, label = excluded.label, position = excluded.position;

insert into public.drop_spots (id, campus_id, label, detail, kind, place_id) values
${values(spots)}
on conflict (id) do update set label = excluded.label, detail = excluded.detail, kind = excluded.kind, place_id = excluded.place_id;
`;

  const sampleSql = `${header(`-- The prototype's SAMPLE stores and events (Iya Basira's Kitchen, Games Night, …) for staging, demos
-- and tests. NEVER run it on the production project: real stores join through the vendor portal.
-- Needs seed.sql and seeds/campus.sql first. Prices are in kobo. Running it again never overwrites
-- an edit: it only adds back sample rows that were deleted, and moves each sample event to its next
-- weekly date (in the campus time zone).`)}
begin;

insert into public.vendors (id, campus_id, slug, name, tagline, category, emoji, cover_url, gradient, place_id, location,
  delivery_fee_kobo, free_delivery_over_kobo, offers_pickup, offers_delivery, prep_min, prep_max, delivery_mins,
  is_open, rating, review_count, verified_at, promo, position) values
${values(vendorRows)}
on conflict (id) do nothing;

insert into public.vendor_hours (vendor_id, weekday, opens, closes) values
${values(hourRows)}
on conflict (vendor_id, weekday) do nothing;

insert into public.product_sections (id, vendor_id, title, shelf, position) values
${values(sectionRows)}
on conflict (id) do nothing;

insert into public.products (id, vendor_id, section_id, name, description, price_kobo, old_price_kobo, emoji, photos,
  brand, condition, stock, specs, popular, sold_out, position) values
${values(productRows)}
on conflict (id) do nothing;

insert into public.events (id, campus_id, title, category, photo_url, emoji, gradient, starts_at, duration_min, venue,
  place_id, capacity, about, highlights, dress_code) values
${values(eventRows)}
on conflict (id) do update set starts_at = excluded.starts_at;

insert into public.ticket_tiers (id, event_id, name, price_kobo, perks, quantity, position) values
${values(tierRows)}
on conflict (id) do nothing;

commit;
`;

  const entries = (map) => Object.entries(map).map(([k, v]) => `    ${JSON.stringify(k)}: '${v}',`).join('\n');
  const idsTs = `// GENERATED by \`npm run seed:build\` (scripts/build-seed.mjs) from src/data. Do not edit by hand.
// Use it through lib/catalogue/ids (dbVendorId, appProductId, …), not directly.

/**
 * Database ids of the sample catalogue in supabase/seeds/sample-catalogue.sql: the UUID v5 of
 * \`<campus>/<kind>/<sample id>\` in \`namespace\`. Sections are keyed \`<store>/<title>\` and ticket
 * tiers \`<event>/<tier>\`, because those sample ids are only unique within their store or event.
 */
export const CATALOGUE_IDS: {
  campus: string;
  namespace: string;
  vendors: Record<string, string>;
  sections: Record<string, string>;
  products: Record<string, string>;
  events: Record<string, string>;
  tiers: Record<string, string>;
} = {
  campus: '${campusId}',
  namespace: '${NAMESPACE}',
  vendors: {
${entries(ids.vendors)}
  },
  sections: {
${entries(ids.sections)}
  },
  products: {
${entries(ids.products)}
  },
  events: {
${entries(ids.events)}
  },
  tiers: {
${entries(ids.tiers)}
  },
};
`;

  return {
    ids,
    files: {
      'supabase/seeds/campus.sql': campusSql,
      'supabase/seeds/sample-catalogue.sql': sampleSql,
      'src/lib/catalogue/ids.generated.ts': idsTs,
    },
    counts: { departments: departments.length, shelves: shelves.length, spots: spots.length, vendors: vendorRows.length, hours: hourRows.length, sections: sectionRows.length, products: productRows.length, events: eventRows.length, tiers: tierRows.length },
  };
}

/** Loads the sample data from src/data (needs the TypeScript hook: see the npm script). */
export async function loadSampleData() {
  const [{ categories, vendors }, { events }, { DEFAULT_HOURS }, { dropSpots, officeSpots }] = await Promise.all([
    import('../src/data/vendors.ts'),
    import('../src/data/events.ts'),
    import('../src/data/hours.ts'),
    import('../src/data/campus.ts'),
  ]);
  return { categories, vendors, events, hours: DEFAULT_HOURS, dropSpots, officeSpots };
}

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// ── Command line ───────────────────────────────────────────────────────────────────────────────
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const check = process.argv.includes('--check');
  const { files, counts } = buildCatalogue(await loadSampleData());
  const stale = [];
  for (const [path, text] of Object.entries(files)) {
    const file = join(ROOT, path);
    let current = null;
    try {
      current = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    } catch {
      // not written yet
    }
    if (current === text) continue;
    if (check) stale.push(path);
    else {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      console.log(`wrote ${path}`);
    }
  }
  if (check && stale.length) {
    console.error(`Out of date with src/data: ${stale.join(', ')}. Run \`npm run seed:build\`.`);
    process.exit(1);
  }
  console.log(
    `Catalogue seed${check ? ' is up to date' : ''}: ${counts.departments} departments, ${counts.shelves} shelves, ${counts.spots} drop spots, ` +
      `${counts.vendors} stores (${counts.hours} opening days, ${counts.sections} sections, ${counts.products} products), ` +
      `${counts.events} events (${counts.tiers} ticket tiers).`,
  );
}
