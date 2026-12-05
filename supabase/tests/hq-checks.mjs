// CaChi HQ checks (migrations 20261205200001–2): who can change flags, settings, campuses, roles
// and suspensions, and that every change lands in the append-only audit log.
// Called from run.mjs with its helpers, after the core checks.

export async function hqChecks({ exec, one, rows, as, fails, ok, U }) {
  const H = {
    hq: '00000000-0000-0000-0000-000000000020',     // CaChi HQ admin (role on RSU, counts everywhere)
    ops: '00000000-0000-0000-0000-000000000021',    // Campus Hub team at RSU
    chidi: '00000000-0000-0000-0000-000000000022',  // student at UNIPORT
  };
  await exec(`insert into campuses (id, name, short_name, city, status) values ('uniport', 'University of Port Harcourt', 'UNIPORT', 'Port Harcourt', 'pilot')`);
  for (const [name, id] of Object.entries(H)) {
    const campus = name === 'chidi' ? 'uniport' : 'rsu';
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+2348100000${Object.keys(H).indexOf(name)}0', '{"campus_id":"${campus}","first_name":"${name}","last_name":"Test"}')`);
  }
  await exec(`insert into user_roles (user_id, campus_id, role) values ('${H.hq}', 'rsu', 'hq'), ('${H.ops}', 'rsu', 'ops'), ('${H.chidi}', 'uniport', 'student')`);
  const audits = async (section) => Number((await one(`select count(*) c from admin_audit_log where section = $1`, [section])).c);

  // ── Feature flags ──
  console.log('\nCaChi HQ · feature flags');
  ok('there is an hq role', (await one(`select 'hq' = any (enum_range(null::app_role)::text[]) as yes`)).yes === true);
  const flagAudits = await audits('flags');
  await as(H.hq, () => exec(`insert into feature_flags (campus_id, key, enabled, rollout_pct, note) values ('rsu', 'trends', true, 100, ''), ('rsu', 'market', true, 100, ''), ('uniport', 'trends', false, 100, 'Waiting for the union guidelines')`));
  ok('HQ switches features on any campus', Number((await one(`select count(*) c from feature_flags`)).c) === 3);
  ok('a student cannot change a flag', await as(U.ada, () => fails(() => exec(`insert into feature_flags (campus_id, key, enabled) values ('rsu', 'feed', false)`), 'row-level security')));
  ok('the campus ops team cannot change a flag', await as(H.ops, () => fails(() => exec(`insert into feature_flags (campus_id, key, enabled) values ('rsu', 'feed', false)`), 'row-level security')));
  // Row-level security turns a forbidden update into one that changes nothing.
  await as(U.ictc, () => exec(`update feature_flags set enabled = false where key = 'trends'`).catch(() => {}));
  ok('the ICTC cannot change a flag', (await one(`select enabled from feature_flags where campus_id = 'rsu' and key = 'trends'`)).enabled === true);
  ok('a rollout over 100% is rejected', await as(H.hq, () => fails(() => exec(`update feature_flags set rollout_pct = 150 where campus_id = 'rsu' and key = 'trends'`), 'check constraint')));
  await as(H.hq, () => exec(`update feature_flags set enabled = false, note = 'Paused while uploads are fixed' where campus_id = 'rsu' and key = 'trends'`));
  ok('a flag records who changed it', (await one(`select updated_by from feature_flags where campus_id = 'rsu' and key = 'trends'`)).updated_by === H.hq);
  ok('every flag change writes an audit entry', (await audits('flags')) === flagAudits + 4);
  ok('a student reads their own campus’s flags', (await as(U.ada, () => rows(`select * from feature_flags where campus_id = 'rsu'`))).length === 2);
  ok('…but not another campus’s', (await as(U.ada, () => rows(`select * from feature_flags where campus_id = 'uniport'`))).length === 0);
  ok('HQ reads every campus’s flags', (await as(H.hq, () => rows(`select * from feature_flags`))).length === 3);
  const guestFlags = await as(null, () => rows(`select * from campus_flags('rsu')`));
  ok('guests see what’s on, without HQ’s notes', guestFlags.length === 2 && !('note' in guestFlags[0]));

  // ── Platform settings ──
  console.log('\nCaChi HQ · platform settings');
  const v1 = await as(U.ada, () => one(`select * from current_platform_settings`));
  ok('the apps read the current settings (v1)', v1?.version === 1 && Number(v1.commission) === 0.06);
  const same = await one(`
    select bool_and(service_fee_with(s, x) = service_fee_kobo(x)) as fees,
           (s.runner_share ->> 'gold')::numeric = runner_share('gold') and (s.runner_share ->> 'trusted')::numeric = runner_share('trusted') as shares,
           s.commission = commission_rate() as commission
    from platform_settings s, unnest(array[0, 150000, 199999, 200000, 450000, 500000, 2000000]::bigint[]) x
    where s.version = 1 group by s.service_fee, s.runner_share, s.commission`);
  ok('v1 is exactly what the database charges today', same.fees && same.shares && same.commission, JSON.stringify(same));
  const fees = `'[{"under_kobo": 200000, "fee_kobo": 5000}, {"under_kobo": 500000, "fee_kobo": 10000}, {"under_kobo": null, "fee_kobo": 15000}]'`;
  const shares = (gold) => `'{"new": 0.85, "trusted": 0.85, "gold": ${gold}, "legend": 0.90}'`;
  ok('only HQ can publish settings', await as(U.ada, () => fails(() => one(`select hq_publish_settings(${fees}, 0.06, ${shares(0.89)}, 15000, 'Gold keeps more')`), 'hq_only')));
  ok('the ops team cannot publish settings either', await as(H.ops, () => fails(() => one(`select hq_publish_settings(${fees}, 0.06, ${shares(0.89)}, 15000, 'Gold keeps more')`), 'hq_only')));
  ok('a commission over 20% is rejected', await as(H.hq, () => fails(() => one(`select hq_publish_settings(${fees}, 0.25, ${shares(0.88)}, 15000, 'Too greedy')`), 'invalid_commission')));
  ok('a higher badge can’t keep less than the one below', await as(H.hq, () => fails(() => one(`select hq_publish_settings(${fees}, 0.06, ${shares(0.8)}, 15000, 'Gold keeps less')`), 'invalid_runner_share')));
  ok('fee bands must go up', await as(H.hq, () => fails(() => one(`select hq_publish_settings('[{"under_kobo": 500000, "fee_kobo": 5000}, {"under_kobo": 200000, "fee_kobo": 10000}, {"under_kobo": null, "fee_kobo": 15000}]', 0.06, ${shares(0.88)}, 15000, 'Bands out of order')`), 'invalid_service_fee')));
  const moneyAudits = await audits('money');
  const v2 = (await as(H.hq, () => one(`select hq_publish_settings(${fees}, 0.06, ${shares(0.89)}, 15000, 'Gold runners keep more in exam week') as v`))).v;
  ok('HQ publishes v2', v2 === 2 && (await as(U.ada, () => one(`select version from current_platform_settings`))).version === 2);
  ok('…and the history keeps v1', Number((await one(`select count(*) c from platform_settings`)).c) === 2);
  ok('publishing writes an audit entry', (await audits('money')) === moneyAudits + 1);
  ok('a rollback publishes v1 again as v3', (await as(H.hq, () => one(`select hq_rollback_settings(1, 'Back to launch values') as v`))).v === 3 && Number((await one(`select commission from current_platform_settings`)).commission) === 0.06 && (await one(`select runner_share ->> 'gold' g from current_platform_settings`)).g === '0.88');
  ok('nobody can edit a settings version, HQ included', await as(H.hq, () => fails(() => exec(`update platform_settings set commission = 0.1 where version = 1`), 'permission denied')));
  ok('not even the server can rewrite the history', await fails(() => exec(`update platform_settings set commission = 0.1 where version = 1`), 'append_only'));

  // ── Campuses ──
  console.log('\nCaChi HQ · campuses');
  ok('a student cannot add a campus', await as(U.ada, () => fails(() => exec(`insert into campuses (id, name, short_name, city, status) values ('fake', 'Fake University', 'FAKE', 'Nowhere', 'draft')`), 'hq_only')));
  await as(H.hq, () => exec(`insert into campuses (id, name, short_name, city, status) values ('iaue', 'Ignatius Ajuru University of Education', 'IAUE', 'Port Harcourt', 'draft')`));
  ok('HQ adds a chapter as a draft', (await one(`select status from campuses where id = 'iaue'`)).status === 'draft');
  ok('the campus team cannot change its campus’s status', await as(H.ops, () => fails(() => exec(`update campuses set status = 'paused', pause_reason = 'Testing' where id = 'rsu'`), 'hq_only')));
  ok('pausing a campus needs a reason', await as(H.hq, () => fails(() => exec(`update campuses set status = 'paused' where id = 'uniport'`), 'reason_required')));
  await as(H.hq, () => exec(`update campuses set status = 'paused', pause_reason = 'Payment outage at our provider' where id = 'uniport'`));
  const paused = await one(`select status, paused, resume_to from campuses where id = 'uniport'`);
  ok('a paused campus stops taking orders and remembers where it was', paused.status === 'paused' && paused.paused === true && paused.resume_to === 'pilot', JSON.stringify(paused));
  await as(H.hq, () => exec(`update campuses set status = 'pilot' where id = 'uniport'`));
  const resumed = await one(`select status, paused, pause_reason from campuses where id = 'uniport'`);
  ok('resuming opens it again', resumed.status === 'pilot' && resumed.paused === false && resumed.pause_reason === null);
  ok('chapter changes are in the audit log', Number((await one(`select count(*) c from admin_audit_log where section = 'chapters' and actor_id = $1`, [H.hq])).c) === 3);

  // ── Access and suspensions ──
  console.log('\nCaChi HQ · access');
  ok('a student cannot give themselves a role', await as(U.ada, () => fails(() => exec(`insert into user_roles (user_id, campus_id, role) values ('${U.ada}', 'rsu', 'ictc')`), 'row-level security')));
  ok('the ops team cannot grant HQ access', await as(H.ops, () => fails(() => exec(`insert into user_roles (user_id, campus_id, role) values ('${H.ops}', 'rsu', 'hq')`), 'row-level security')));
  await as(H.hq, () => exec(`insert into user_roles (user_id, campus_id, role) values ('${H.chidi}', 'uniport', 'ictc')`));
  ok('HQ grants ICTC access on another campus', !!(await one(`select 1 x from user_roles where user_id = $1 and role = 'ictc'`, [H.chidi])));
  ok('HQ cannot hand out ordinary roles (only console access)', await as(H.hq, () => fails(() => exec(`insert into user_roles (user_id, campus_id, role) values ('${H.chidi}', 'uniport', 'runner')`), 'row-level security')));
  ok('HQ cannot remove the last HQ admin', await as(H.hq, () => fails(() => exec(`delete from user_roles where user_id = '${H.hq}' and role = 'hq'`), 'last_hq_admin')));
  ok('role changes are in the audit log', Number((await one(`select count(*) c from admin_audit_log where section = 'people' and action = 'role.grant' and actor_id = $1`, [H.hq])).c) === 1);
  ok('a student cannot suspend anyone', await as(U.ada, () => fails(() => exec(`insert into account_suspensions (user_id, reason) values ('${U.bayo}', 'Not allowed to do this')`), 'row-level security')));
  await as(H.hq, () => exec(`insert into account_suspensions (user_id, reason) values ('${H.chidi}', 'Repeated scam listings in the student market')`));
  ok('the suspended person can read why', (await as(H.chidi, () => rows(`select reason from account_suspensions`))).length === 1);
  ok('…and nobody else can', (await as(U.ada, () => rows(`select * from account_suspensions`))).length === 0);

  // ── The audit log itself ──
  console.log('\nCaChi HQ · audit log');
  ok('students cannot read the audit log', (await as(U.ada, () => rows(`select * from admin_audit_log`))).length === 0);
  ok('the ops team cannot read it either', (await as(H.ops, () => rows(`select * from admin_audit_log`))).length === 0);
  ok('HQ reads the whole log', (await as(H.hq, () => rows(`select * from admin_audit_log`))).length >= 10);
  ok('HQ cannot write an entry in someone else’s name', await as(H.hq, () => fails(() => exec(`insert into admin_audit_log (actor_id, section, action, target) values ('${U.ada}', 'safety', 'fake', 'fake')`), 'row-level security')));
  await as(H.hq, () => exec(`select hq_log('safety', 'post.remove', 'Scam listing', 'rsu', '{"reason": "Scam or fraud"}')`));
  ok('console actions without a table of their own are logged with hq_log', Number((await one(`select count(*) c from admin_audit_log where section = 'safety' and actor_id = $1`, [H.hq])).c) === 1);
  ok('only HQ can use hq_log', await as(U.ada, () => fails(() => exec(`select hq_log('safety', 'post.remove', 'x')`), 'hq_only')));
  ok('nobody can delete an entry, HQ included', await as(H.hq, () => fails(() => exec(`delete from admin_audit_log`), 'permission denied')));
  ok('not even the server can delete or edit one', (await fails(() => exec(`delete from admin_audit_log`), 'append_only')) && (await fails(() => exec(`update admin_audit_log set action = 'x'`), 'append_only')));
}
