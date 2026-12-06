// Catalogue checks (migration 20261206100001 and the generated seeds in supabase/seeds): the sample
// catalogue loads with the ids the app maps to, store staff edit only what their role allows,
// opening hours hold at order time, and orders and tickets bought with seeded ids are priced by the
// server. Called from run.mjs with its helpers, after the other checks.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { uuidv5 } from '../../scripts/build-seed.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The app's id map (src/lib/catalogue/ids.generated.ts), read as text. */
function generatedIds() {
  const text = readFileSync(join(root, 'src', 'lib', 'catalogue', 'ids.generated.ts'), 'utf8').replace(/\r\n/g, '\n');
  const block = (name) => {
    const m = text.match(new RegExp(`\\n  ${name}: \\{\\n([\\s\\S]*?)\\n  \\},`));
    if (!m) throw new Error(`ids.generated.ts has no ${name} block`);
    return Object.fromEntries([...m[1].matchAll(/"([^"]+)": '([0-9a-f-]{36})'/g)].map((x) => [x[1], x[2]]));
  };
  return { vendors: block('vendors'), sections: block('sections'), products: block('products'), events: block('events'), tiers: block('tiers') };
}

export async function catalogueChecks({ exec, one, rows, as, fails, ok, U }) {
  const campusSql = readFileSync(join(root, 'supabase', 'seeds', 'campus.sql'), 'utf8');
  const sampleSql = readFileSync(join(root, 'supabase', 'seeds', 'sample-catalogue.sql'), 'utf8');
  const ids = generatedIds();
  const count = async (sql, params = []) => Number((await one(sql, params)).c);

  // ── Seed integrity ──
  console.log('\nCatalogue · the sample seed');
  ok('the campus seed applies (departments, shelves, drop spots)', !(await fails(() => exec(campusSql))));
  ok('the sample catalogue applies', !(await fails(() => exec(sampleSql))));
  const before = await rows(`select (select count(*) from vendors) v, (select count(*) from products) p, (select count(*) from product_sections) s,
    (select count(*) from vendor_hours) h, (select count(*) from events) e, (select count(*) from ticket_tiers) t, (select count(*) from market_shelves) m`);
  await exec(campusSql);
  await exec(sampleSql);
  const again = await rows(`select (select count(*) from vendors) v, (select count(*) from products) p, (select count(*) from product_sections) s,
    (select count(*) from vendor_hours) h, (select count(*) from events) e, (select count(*) from ticket_tiers) t, (select count(*) from market_shelves) m`);
  ok('running the seeds again adds nothing', JSON.stringify(before) === JSON.stringify(again), JSON.stringify({ before, again }));

  const V = ids.vendors;
  const P = ids.products;
  ok('ids are UUID v5 of the sample ids', V['iya-basira'] === uuidv5('rsu/vendor/iya-basira') && P['ib-jollof'] === uuidv5('rsu/product/ib-jollof') && ids.tiers['nacoss-dinner/vip'] === uuidv5('rsu/tier/nacoss-dinner/vip'));
  ok('every sample store is in the database under its mapped id', (await count(`select count(*) c from vendors where id = any($1::uuid[])`, [Object.values(V)])) === Object.keys(V).length && Object.keys(V).length === 12);
  ok('…with its sample id as the slug', (await one(`select slug from vendors where id = $1`, [V['grill-masters']])).slug === 'grill-masters');
  ok('every sample product is in the database under its mapped id', (await count(`select count(*) c from products where id = any($1::uuid[])`, [Object.values(P)])) === Object.keys(P).length);
  ok('every sample section and event is in under its mapped id',
    (await count(`select count(*) c from product_sections where id = any($1::uuid[])`, [Object.values(ids.sections)])) === Object.keys(ids.sections).length
    && (await count(`select count(*) c from events where id = any($1::uuid[])`, [Object.values(ids.events)])) === 7
    && (await count(`select count(*) c from ticket_tiers where id = any($1::uuid[])`, [Object.values(ids.tiers)])) === Object.keys(ids.tiers).length);
  ok('every product sits in a section of its own store', (await count(`select count(*) c from products p join product_sections s on s.id = p.section_id where s.vendor_id <> p.vendor_id`)) === 0);
  ok('every sample product has a section', (await count(`select count(*) c from products where id = any($1::uuid[]) and section_id is null`, [Object.values(P)])) === 0);
  ok('prices are in kobo (Jollof Rice & Chicken ₦2,500)', Number((await one(`select price_kobo from products where id = $1`, [P['ib-jollof']])).price_kobo) === 250000);
  ok('a discount keeps its old price', (await count(`select count(*) c from products where old_price_kobo is not null`)) > 0);
  ok('a sold-out sample stays sold out (Eba & Okra Soup)', (await one(`select sold_out from products where id = $1`, [P['ib-eba']])).sold_out === true);
  ok('counted goods keep their stock, cooked food is not counted',
    (await one(`select stock from products where id = $1`, [P['ib-jollof']])).stock === null && (await count(`select count(*) c from products where stock is not null`)) > 0);
  ok('Iya Basira opens 8 AM–9 PM on Mondays and 1–8 PM on Sundays', await (async () => {
    const h = Object.fromEntries((await rows(`select weekday, opens::text o, closes::text c from vendor_hours where vendor_id = $1`, [V['iya-basira']])).map((r) => [r.weekday, `${r.o}-${r.c}`]));
    return h[1] === '08:00:00-21:00:00' && h[0] === '13:00:00-20:00:00';
  })());
  ok('FreshMart is open all day (00:00–24:00), every day', (await count(`select count(*) c from vendor_hours where vendor_id = $1 and opens = '00:00' and closes = '24:00'`, [V.freshmart])) === 7);
  ok('Grill Masters runs past midnight (4 PM–2 AM)', (await one(`select opens::text o, closes::text c from vendor_hours where vendor_id = $1 and weekday = 5`, [V['grill-masters']])).c === '02:00:00');
  ok('closed days have no hours (Bookworm on weekends)', (await count(`select count(*) c from vendor_hours where vendor_id = $1 and weekday in (0, 6)`, [V.bookworm])) === 0);
  ok('every sample event is still to come or happening now', (await count(`select count(*) c from events where id = any($1::uuid[]) and starts_at + make_interval(mins => duration_min) <= now()`, [Object.values(ids.events)])) === 0);
  ok('a tier with a limit keeps it (NACOSS VIP: 14)', (await one(`select quantity from ticket_tiers where id = $1`, [ids.tiers['nacoss-dinner/vip']])).quantity === 14);
  ok('a section must sit on a real shelf', await fails(() => exec(`insert into product_sections (vendor_id, title, shelf) values ('${V['iya-basira']}', 'Mystery', 'food.nothing')`), 'foreign key'));
  ok('guests browse the catalogue (stores, shelves, products, events, tiers)', await as(null, async () =>
    (await rows(`select id from vendors`)).length >= 12 && (await rows(`select id from market_shelves`)).length > 0
    && (await rows(`select id from products`)).length >= Object.keys(P).length && (await rows(`select id from events`)).length >= 7
    && (await rows(`select id from ticket_tiers`)).length >= Object.keys(ids.tiers).length));
  ok('guests cannot change the shelves', await as(null, () => fails(() => exec(`update market_shelves set label = 'x'`))));
  ok('signed-in users cannot change the shelves', await as(U.ada, () => fails(() => exec(`insert into market_shelves (id, department, label) values ('food.x', 'food', 'X')`))));

  // ── Store staff ──
  const S = {
    owner: '00000000-0000-0000-0000-000000000050',      // Iya Basira's owner
    manager: '00000000-0000-0000-0000-000000000051',
    cashier: '00000000-0000-0000-0000-000000000052',
    kitchen: '00000000-0000-0000-0000-000000000053',
    stranger: '00000000-0000-0000-0000-000000000054',   // a student with no store
    other: '00000000-0000-0000-0000-000000000055',      // Grill Masters' owner
  };
  for (const [name, id] of Object.entries(S)) {
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+2348200000${Object.keys(S).indexOf(name)}5', '{"campus_id":"rsu","first_name":"${name}","last_name":"Test"}')`);
  }
  await exec(`
    insert into user_roles (user_id, campus_id, role) values ('${S.stranger}', 'rsu', 'student');
    insert into vendor_members (vendor_id, user_id, role) values
      ('${V['iya-basira']}', '${S.owner}', 'owner'), ('${V['iya-basira']}', '${S.manager}', 'manager'),
      ('${V['iya-basira']}', '${S.cashier}', 'cashier'), ('${V['iya-basira']}', '${S.kitchen}', 'kitchen'),
      ('${V['grill-masters']}', '${S.other}', 'owner');
  `);
  const IB = V['iya-basira'];
  const store = () => one(`select * from vendors where id = $1`, [IB]);
  const tryAs = (who, sql) => as(who, () => exec(sql).catch(() => {}));

  console.log('\nCatalogue · who edits a store');
  await as(S.owner, () => exec(`update vendors set tagline = 'Owner’s tagline', promo = 'Free delivery all week', is_open = false where id = '${IB}'`));
  ok('the owner edits the storefront and pauses the store', await (async () => { const v = await store(); return v.tagline === 'Owner’s tagline' && v.is_open === false; })());
  await as(S.manager, () => exec(`update vendors set delivery_fee_kobo = 40000, is_open = true, delivery_mins = 30 where id = '${IB}'`));
  ok('the manager changes the delivery fee and reopens', await (async () => { const v = await store(); return Number(v.delivery_fee_kobo) === 40000 && v.is_open === true && v.delivery_mins === 30; })());
  await tryAs(S.cashier, `update vendors set tagline = 'Cashier was here' where id = '${IB}'`);
  await tryAs(S.kitchen, `update vendors set tagline = 'Kitchen was here' where id = '${IB}'`);
  await tryAs(S.other, `update vendors set tagline = 'Rival was here' where id = '${IB}'`);
  await tryAs(S.stranger, `update vendors set tagline = 'Stranger was here' where id = '${IB}'`);
  ok('the cashier, the kitchen, another store and a stranger cannot edit it', (await store()).tagline === 'Owner’s tagline');
  ok('the owner cannot set the store’s rating', await as(S.owner, () => fails(() => exec(`update vendors set rating = 5.0 where id = '${IB}'`), 'permission denied')));
  ok('…verify the store', await as(S.owner, () => fails(() => exec(`update vendors set verified_at = now() where id = '${IB}'`), 'permission denied')));
  ok('…or rename it', await as(S.owner, () => fails(() => exec(`update vendors set name = 'Iya Basira Ltd' where id = '${IB}'`), 'permission denied')));
  ok('guests cannot edit stores at all', await as(null, () => fails(() => exec(`update vendors set tagline = 'x' where id = '${IB}'`))));

  console.log('\nCatalogue · menu and stock');
  const jollof = P['ib-jollof'];
  const product = (id) => one(`select * from products where id = $1`, [id]);
  await as(S.kitchen, () => exec(`update products set sold_out = true where id = '${jollof}'`));
  ok('the kitchen marks an item sold out', (await product(jollof)).sold_out === true);
  await as(S.kitchen, () => exec(`update products set sold_out = false where id = '${jollof}'`));
  await as(S.owner, () => exec(`update products set price_kobo = 260000, old_price_kobo = 280000 where id = '${jollof}'`));
  ok('the owner changes a price', Number((await product(jollof)).price_kobo) === 260000);
  await tryAs(S.cashier, `update products set price_kobo = 100 where id = '${jollof}'`);
  await tryAs(S.other, `update products set price_kobo = 100 where id = '${jollof}'`);
  await tryAs(S.stranger, `update products set price_kobo = 100 where id = '${jollof}'`);
  ok('the cashier, another store and a stranger cannot change prices', Number((await product(jollof)).price_kobo) === 260000);
  const upload = `products/rsu/${IB}/0b9e2c41.jpg`;
  await as(S.kitchen, () => exec(`update products set photos = array['${upload}'] where id = '${jollof}'`));
  ok('the kitchen saves an uploaded photo’s reference on an item', (await product(jollof)).photos?.[0] === upload);
  await tryAs(S.cashier, `update products set photos = '{}' where id = '${jollof}'`);
  await tryAs(S.other, `update products set photos = '{}' where id = '${jollof}'`);
  ok('the cashier and another store cannot change its photos', (await product(jollof)).photos?.[0] === upload);
  const rice = ids.sections['iya-basira/Rice'];
  await as(S.manager, () => exec(`insert into products (vendor_id, section_id, name, price_kobo, emoji) values ('${IB}', '${rice}', 'Coconut Rice', 270000, '🥥')`));
  ok('the manager adds an item to a section', (await count(`select count(*) c from products where vendor_id = $1 and name = 'Coconut Rice' and section_id = $2`, [IB, rice])) === 1);
  ok('another store cannot add items to it', await as(S.other, () => fails(() => exec(`insert into products (vendor_id, name, price_kobo) values ('${IB}', 'Fake', 100)`), 'row-level security')));
  ok('an item cannot go into another store’s section', await as(S.other, () => fails(() => exec(`insert into products (vendor_id, section_id, name, price_kobo) values ('${V['grill-masters']}', '${rice}', 'Sneaky', 100)`), 'section_not_in_this_store')));
  ok('the cashier cannot add items', await as(S.cashier, () => fails(() => exec(`insert into products (vendor_id, name, price_kobo) values ('${IB}', 'Cashier special', 100)`), 'row-level security')));

  await as(S.manager, () => exec(`update product_sections set shelf = 'food.snacks' where id = '${ids.sections['iya-basira/Extras']}'`));
  ok('the manager moves a section to another shelf', (await one(`select shelf from product_sections where id = $1`, [ids.sections['iya-basira/Extras']])).shelf === 'food.snacks');
  await tryAs(S.kitchen, `update product_sections set shelf = 'food.grills' where id = '${ids.sections['iya-basira/Extras']}'`);
  await tryAs(S.cashier, `update product_sections set shelf = 'food.grills' where id = '${ids.sections['iya-basira/Extras']}'`);
  ok('the kitchen and the cashier cannot move sections', (await one(`select shelf from product_sections where id = $1`, [ids.sections['iya-basira/Extras']])).shelf === 'food.snacks');
  ok('a section cannot move to a shelf that doesn’t exist', await as(S.manager, () => fails(() => exec(`update product_sections set shelf = 'food.nothing' where id = '${rice}'`), 'foreign key')));

  console.log('\nCatalogue · opening hours');
  await as(S.manager, () => exec(`update vendor_hours set opens = '14:00', closes = '19:00' where vendor_id = '${IB}' and weekday = 0`));
  ok('the manager changes Sunday’s hours', (await one(`select opens::text o from vendor_hours where vendor_id = $1 and weekday = 0`, [IB])).o === '14:00:00');
  await tryAs(S.cashier, `delete from vendor_hours where vendor_id = '${IB}'`);
  await tryAs(S.kitchen, `update vendor_hours set opens = '01:00' where vendor_id = '${IB}'`);
  await tryAs(S.other, `delete from vendor_hours where vendor_id = '${IB}'`);
  ok('the cashier, the kitchen and another store cannot change the hours', (await count(`select count(*) c from vendor_hours where vendor_id = $1 and opens <> '01:00'`, [IB])) === 7);
  const openAt = async (vendor, at) => (await one(`select vendor_open_at($1, $2::timestamptz) as open`, [vendor, at])).open;
  ok('a late-night shift is open after midnight (Grill Masters, Saturday 1 AM)', (await openAt(V['grill-masters'], '2026-12-05 01:00+01')) === true);
  ok('…and closed in the morning (Saturday 10 AM)', (await openAt(V['grill-masters'], '2026-12-05 10:00+01')) === false);
  ok('an all-day store is open at 3:30 AM (FreshMart)', (await openAt(V.freshmart, '2026-12-06 03:30+01')) === true);
  ok('a weekday store is closed on Saturday (Bookworm)', (await openAt(V.bookworm, '2026-12-05 12:00+01')) === false);
  ok('a store is open at noon on a weekday (Bookworm, Friday)', (await openAt(V.bookworm, '2026-12-04 12:00+01')) === true);

  // Bookworm, closed right now: only one opening day, three days from today (campus time).
  const dow = Number((await one(`select extract(dow from now() at time zone 'Africa/Lagos')::int d`)).d);
  await exec(`delete from vendor_hours where vendor_id = '${V.bookworm}'; insert into vendor_hours (vendor_id, weekday, opens, closes) values ('${V.bookworm}', ${(dow + 3) % 7}, '08:00', '18:00');`);
  const bookLines = JSON.stringify([{ product_id: Object.entries(P).find(([k]) => k.startsWith('bw-'))[1], qty: 1 }]);
  ok('an ASAP order is refused while the store is closed by its hours', await as(U.ada, () => fails(() => one(`select place_order('${V.bookworm}', '${bookLines}', 'pickup', null, 'ASAP', 'card')`), 'store_closed')));
  ok('…but it can be scheduled for when it opens', await as(U.ada, async () => !!(await one(`select place_order('${V.bookworm}', '${bookLines}', 'pickup', null, 'When they open · Tue 8:00 AM', 'card') as id`)).id));
  await exec(`delete from vendor_hours where vendor_id = '${V.bookworm}'`);
  await exec(sampleSql); // puts the sample hours back

  // ── Orders with seeded ids ──
  console.log('\nCatalogue · ordering from a seeded store');
  // Iya Basira, scheduled (works at any hour): 2 × Jollof (now ₦2,600) + 1 × Dodo (₦500) = ₦5,700.
  // Free delivery from ₦5,000; service ₦150 (₦5,000 and over) → ₦5,850. The phone's own "price" is ignored.
  const ibLines = JSON.stringify([{ product_id: jollof, qty: 2, price: 1 }, { product_id: P['ib-dodo'], qty: 1, price: 1 }]);
  const o = (await as(U.ada, () => one(`select place_order('${IB}', '${ibLines}', 'delivery', 'hostel-a-gate', '2:30 PM', 'card') as id`))).id;
  const order = await one(`select * from orders where id = $1`, [o]);
  ok('the server prices it from the database (₦5,700 + free delivery + ₦150 = ₦5,850)', Number(order.total_kobo) === 585000 && Number(order.subtotal_kobo) === 570000, `got ${order.total_kobo}`);
  ok('…with the free-delivery promo and the store’s delivery fee on record', order.promo_free_delivery === true && Number(order.delivery_kobo) === 0 && Number(order.delivery_base_kobo) === 40000);
  ok('…and food marked edible', order.edible === true);
  ok('the order lines carry the database’s names and prices', await (async () => {
    const l = await rows(`select name, unit_price_kobo, qty from order_lines where order_id = $1 order by line_no`, [o]);
    return l.length === 2 && l[0].name === 'Jollof Rice & Chicken' && Number(l[0].unit_price_kobo) === 260000 && Number(l[1].unit_price_kobo) === 50000;
  })());
  ok('one order is one store: another store’s item is refused', await as(U.ada, () => fails(() => one(`select place_order('${IB}', '${JSON.stringify([{ product_id: Object.entries(P).find(([k]) => k.startsWith('gm-'))[1], qty: 1 }])}', 'pickup', null, '2:30 PM', 'card')`), 'item_not_in_this_store')));
  ok('a sold-out item is refused', await as(U.ada, () => fails(() => one(`select place_order('${IB}', '${JSON.stringify([{ product_id: P['ib-eba'], qty: 1 }])}', 'pickup', null, '2:30 PM', 'card')`), 'sold_out')));
  ok('a sample id instead of the database id is refused', await as(U.ada, () => fails(() => one(`select place_order('${IB}', '${JSON.stringify([{ product_id: 'ib-jollof', qty: 1 }])}', 'pickup', null, '2:30 PM', 'card')`))));

  // FreshMart is open all day, so ASAP always works: a counted item leaves stock when paid.
  const fmItem = Object.entries(P).find(([k]) => k.startsWith('fm-'))[1];
  const fmStock = (await product(fmItem)).stock;
  const fm = (await as(U.ada, () => one(`select place_order('${V.freshmart}', '${JSON.stringify([{ product_id: fmItem, qty: 1 }])}', 'pickup', null, 'ASAP', 'transfer') as id`))).id;
  await exec(`select create_payment('order', '${fm}', 'PSK-CAT-1'); select record_payment('PSK-CAT-1', ${Number((await one(`select total_kobo from orders where id = $1`, [fm])).total_kobo)});`);
  ok('an ASAP order from an all-day store goes through and is paid', (await one(`select status from orders where id = $1`, [fm])).status === 'placed');
  ok('…and the item leaves stock', fmStock == null || (await product(fmItem)).stock === fmStock - 1);
  await exec(`select create_payment('order', '${o}', 'PSK-CAT-2'); select record_payment('PSK-CAT-2', 585000);`);
  await as(S.cashier, () => exec(`select vendor_update_order('${o}', 'accepted'); select vendor_update_order('${o}', 'preparing'); select vendor_update_order('${o}', 'ready', 'SEAL-CAT-1');`));
  ok('the cashier takes the order from placed to sealed and ready', (await one(`select status, seal_no from orders where id = $1`, [o])).seal_no === 'SEAL-CAT-1');
  ok('the store’s whole team sees its orders, other stores do not', (await as(S.kitchen, () => rows(`select id from orders where id = '${o}'`))).length === 1 && (await as(S.other, () => rows(`select id from orders where id = '${o}'`))).length === 0);
  ok('the store still cannot read the pickup code', (await as(S.owner, () => rows(`select * from order_secrets where order_id = '${fm}'`))).length === 0);

  // ── Tickets with seeded tiers ──
  console.log('\nCatalogue · tickets for seeded events');
  const vip = ids.tiers['nacoss-dinner/vip'];
  const t1 = (await as(U.ada, () => one(`select reserve_tickets('${vip}', 2) as id`))).id;
  const ticket = await one(`select * from tickets where id = $1`, [t1]);
  ok('the server prices tickets from the tier (2 × ₦12,000 + ₦150 service)', Number(ticket.total_kobo) === 2415000 && ticket.status === 'pending_payment', `got ${ticket.total_kobo}`);
  const free = (await as(U.ada, () => one(`select reserve_tickets('${ids.tiers['careers-fair/free']}', 1) as id`))).id;
  ok('a free pass is valid at once', (await one(`select status from tickets where id = $1`, [free])).status === 'valid');
  const counts = await as(null, () => rows(`select * from catalogue_event_counts('rsu')`));
  ok('guests see tickets sold and held per tier, nobody’s tickets themselves', counts.some((c) => c.tier_id === vip && Number(c.held) === 2) && counts.some((c) => c.tier_id === ids.tiers['careers-fair/free'] && Number(c.sold) === 1) && (await as(null, () => fails(() => rows(`select * from tickets`)))));
  ok('a tier cannot sell past its limit (photo walk: 8 spots)', await as(U.ada, () => fails(() => one(`select reserve_tickets('${ids.tiers['photo-walk/free']}', 9)`), 'sold_out')));
}
