// Student records (from the ICTC), student verification and sign-in access.
// Called from run.mjs after the core checks, with its helpers.

import { readFileSync } from 'node:fs';

const SCIENCE = '10000000-0000-0000-0000-000000000001';
const CSC = '20000000-0000-0000-0000-000000000001';
const PHYSICS = '20000000-0000-0000-0000-000000000002';

const P = {
  tobi: '00000000-0000-0000-0000-000000000101',     // matric + matching name → verified at once
  blessing: '00000000-0000-0000-0000-000000000102', // name differs → queue → ICTC approves
  ibrahim: '00000000-0000-0000-0000-000000000103',  // matric not in the records → ICTC approves with details
  imposter: '00000000-0000-0000-0000-000000000104', // someone else's matric → queue → rejected
  grad: '00000000-0000-0000-0000-000000000105',     // graduated record → queue
  ngozi: '00000000-0000-0000-0000-000000000106',    // school email
  grace: '00000000-0000-0000-0000-000000000107',    // fresher: matched by the next nightly sync
  kemi: '00000000-0000-0000-0000-000000000108',     // campus requires a person to check matric sign-ups
  nobody: '00000000-0000-0000-0000-000000000109',   // signed up, never claimed
};

const row = (o) => ({ programme: 'undergraduate', status: 'active', faculty: 'Faculty of Science', department: 'Computer Science', level: '300L', ...o });

export async function testRecords({ exec, one, rows, as, fails, ok, U }) {
  /** Run `fn` as Campus Hub's own server (the records-sync function uses the service role). */
  const asServer = async (fn) => {
    await exec(`set role service_role`);
    try {
      return await fn();
    } finally {
      await exec(`reset role`);
    }
  };
  const access = async (id) => (await as(id, () => one(`select my_access() a`))).a;
  const claim = (id, sql) => as(id, async () => (await one(`select ${sql} s`)).s);
  const rolesOf = async (id) => (await rows(`select role from user_roles where user_id = $1 order by role`, [id])).map((r) => r.role);

  await exec(`update campuses set email_domain = 'student.rsu.edu.ng' where id = 'rsu'`);
  for (const [name, id] of Object.entries(P)) {
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+2348100000${Object.keys(P).indexOf(name)}', '{"campus_id":"rsu","first_name":"${name}","last_name":"New"}')`);
  }

  // ── Importing the records ──────────────────────────────────────────────────────────────────
  console.log('\nStudent records');
  ok('a student cannot import records', await as(U.ada, () => fails(() => exec(`select records_sync_start('rsu', 'csv', 'me')`))));
  ok('the ICTC portal cannot write records directly either', await as(U.ictc, () => fails(() => exec(`select records_upsert(gen_random_uuid(), '[]')`))));
  ok('nobody can insert into the roster by hand', await as(U.ictc, () => fails(() => exec(`insert into records_roster (campus_id, matric_no, first_name, last_name, level, programme, faculty_id, department_id) values ('rsu', 'X', 'A', 'B', '100L', 'undergraduate', '${SCIENCE}', '${CSC}')`))));

  const run1 = (await asServer(() => one(`select records_sync_start('rsu', 'csv', 'test') id`))).id;
  const batch = [
    row({ matric_no: 'RSU/2023/CSC/0142', first_name: 'Tobi', last_name: 'Adeyemi' }),
    row({ matric_no: 'RSU/2023/CSC/0412', first_name: 'Blessing', last_name: 'Amadi', other_names: 'Chioma', level: '200L' }),
    row({ matric_no: 'RSU/2019/PHY/0007', first_name: 'Grad', last_name: 'New', department: 'Physics', status: 'graduated' }),
    row({ matric_no: 'RSU/2022/MEE/0031', first_name: 'Ngozi', last_name: 'Eze', faculty: 'Faculty of Engineering', department: 'Mechanical Engineering', email: 'Ngozi.Eze@student.rsu.edu.ng' }),
    row({ matric_no: 'RSU/2024/CSC/0300', first_name: 'Kemi', last_name: 'New', level: '100L' }),
    row({ matric_no: 'RSU/001', first_name: 'Ada', last_name: 'Test', status: 'suspended' }), // Ada is already a verified student
    row({ matric_no: 'RSU/BAD/1', first_name: 'No', last_name: 'Department', department: '' }),
    row({ matric_no: 'RSU/BAD/2', first_name: 'Bad', last_name: 'Programme', programme: 'diploma' }),
  ];
  const r1 = (await asServer(() => one(`select records_upsert($1, $2) r`, [run1, JSON.stringify(batch)]))).r;
  ok('the server imports a batch of records', r1.received === 8 && r1.added === 6, JSON.stringify(r1));
  ok('new faculties and departments come from the records', r1.faculties_added === 1 && r1.departments_added === 1, JSON.stringify(r1));
  ok('…and exist afterwards', (await rows(`select 1 from departments d join faculties f on f.id = d.faculty_id where d.name = 'Mechanical Engineering' and f.name = 'Faculty of Engineering'`)).length === 1);
  ok('bad rows are reported with their row number and skipped', r1.rejected.length === 2 && r1.rejected[0].row === 7 && r1.rejected[1].row === 8, JSON.stringify(r1.rejected));
  ok('matric numbers and emails are normalised', (await one(`select email from records_roster where matric_no = 'RSU/2022/MEE/0031'`)).email === 'ngozi.eze@student.rsu.edu.ng');
  ok('a linked student whose record says suspended loses the student role', r1.revoked === 1 && !(await rolesOf(U.ada)).includes('student'), JSON.stringify(r1));
  const again = (await asServer(() => one(`select records_upsert($1, $2) r`, [run1, JSON.stringify(batch.slice(0, 1))]))).r;
  ok('importing the same record again updates it instead of duplicating it', again.added === 0 && again.updated === 1, JSON.stringify(again));
  await asServer(() => exec(`select records_sync_finish('${run1}')`));
  ok('a finished import is recorded', (await one(`select status, received, added from records_sync_runs where id = $1`, [run1])).status === 'done');
  ok('a finished import cannot take more rows', await asServer(() => fails(() => exec(`select records_upsert('${run1}', '[]')`), 'run_not_running')));

  // ── Claims ─────────────────────────────────────────────────────────────────────────────────
  console.log('\nStudent verification');
  ok('the given name may be one of the record’s other names', (await one(`select names_match('Chioma', 'Amadi', r) m from records_roster r where matric_no = 'RSU/2023/CSC/0412'`)).m === true);
  ok('surname-first names match too', (await one(`select names_match('Adeyemi', 'Tobi', r) m from records_roster r where matric_no = 'RSU/2023/CSC/0142'`)).m === true);
  ok('a different surname does not match', (await one(`select names_match('Blessing', 'Okoro', r) m from records_roster r where matric_no = 'RSU/2023/CSC/0412'`)).m === false);

  ok('a matching matric number and name verifies at once', (await claim(P.tobi, `submit_student_claim('matric', ' rsu/2023/csc/0142 ', null, 'Tobi', 'Adeyemi', '300L', 'Computer Science')`)) === 'matched');
  ok('…grants the student role', (await rolesOf(P.tobi)).includes('student'));
  ok('…and links the university’s record', (await one(`select level, department_id from student_records where user_id = $1`, [P.tobi])).department_id === CSC);
  const tobi = await access(P.tobi);
  ok('my_access shows the student role and the matched claim', JSON.stringify(tobi.roles) === '["student"]' && tobi.claim === 'matched' && tobi.campus_id === 'rsu', JSON.stringify(tobi));

  ok('a name that differs goes to the queue', (await claim(P.blessing, `submit_student_claim('matric', 'RSU/2023/CSC/0412', null, 'Blessing', 'Okoro')`)) === 'needs_review');
  ok('a matric number not in the records goes to the queue', (await claim(P.ibrahim, `submit_student_claim('matric', 'RSU/2021/MEE/0098', null, 'Ibrahim', 'Musa')`)) === 'needs_review');
  ok('someone else’s matric number goes to the queue', (await claim(P.imposter, `submit_student_claim('matric', 'RSU/2023/CSC/0142', null, 'Tobi', 'Adeyemi')`)) === 'needs_review');
  ok('…without the student role', !(await rolesOf(P.imposter)).includes('student'));
  ok('a graduated record goes to the queue', (await claim(P.grad, `submit_student_claim('matric', 'RSU/2019/PHY/0007', null, 'Grad', 'New')`)) === 'needs_review');
  ok('a student waiting in the queue can still sign in, unverified', (await access(P.ibrahim)).claim === 'needs_review');

  ok('a personal email is not a school email', await as(P.ngozi, () => fails(() => exec(`select submit_student_claim('email', null, 'ngozi@gmail.com')`), 'not_school_email')));
  ok('a school email waits until its link is tapped', (await claim(P.ngozi, `submit_student_claim('email', null, 'ngozi.eze@student.rsu.edu.ng')`)) === 'pending');
  await exec(`update auth.users set email = 'ngozi.eze@student.rsu.edu.ng', email_confirmed_at = now() where id = '${P.ngozi}'`);
  ok('…and verifies once it is tapped', (await claim(P.ngozi, `recheck_my_claim()`)) === 'matched' && (await rolesOf(P.ngozi)).includes('student'));

  // Privacy: the queue never leaks the records to students.
  const mine = await as(P.imposter, () => rows(`select * from student_claims`));
  ok('a student sees only their own claim', mine.length === 1);
  ok('…whose reason never repeats another student’s details', !/tobi|adeyemi/i.test(mine[0].reason ?? ''), mine[0].reason);
  ok('students cannot read the records', (await as(P.imposter, () => rows(`select * from records_roster`))).length === 0);
  ok('the queue view shows a student only their own claim, without the record', await as(P.imposter, async () => { const q = await rows(`select * from verification_queue`); return q.length === 1 && q[0].record_status === null; }));
  ok('a student cannot mark their own claim verified', await as(P.imposter, () => fails(() => exec(`update student_claims set status = 'approved' where user_id = '${P.imposter}'`))));
  ok('a student cannot grant themself the student role', await as(P.imposter, () => fails(() => exec(`insert into user_roles (user_id, campus_id, role) values ('${P.imposter}', 'rsu', 'student')`))));
  ok('a student cannot call the matcher directly', await as(P.imposter, () => fails(() => exec(`select match_claim(id) from student_claims`))));

  // ── The ICTC decides ───────────────────────────────────────────────────────────────────────
  const queue = await as(U.ictc, () => rows(`select * from verification_queue where status = 'needs_review' order by created_at`));
  ok('the ICTC sees the four students waiting', queue.length === 4, `got ${queue.length}`);
  ok('…with each reason', queue.find((q) => q.matric_no === 'RSU/2021/MEE/0098')?.reason === 'Matric number not found in this session’s records');
  ok('…and the record’s status when there is one', queue.find((q) => q.matric_no === 'RSU/2019/PHY/0007')?.record_status === 'graduated');
  ok('the ICTC reads the roster', (await as(U.ictc, () => rows(`select * from records_roster`))).length === 6);
  ok('the ICTC sees the import history', (await as(U.ictc, () => rows(`select * from records_sync_runs`))).length === 1);
  const overview = await as(U.ictc, async () => (await one(`select records_overview() o`)).o);
  ok('the console overview counts the roster, matches and queue', overview.roster === 6 && overview.waiting === 4 && overview.last_run?.status === 'done', JSON.stringify(overview));
  ok('a student cannot open the console overview', await as(U.ada, () => fails(() => exec(`select records_overview()`), 'not_allowed')));
  ok('a students’ union cannot decide verifications', await as(U.sugug, () => fails(() => exec(`select decide_student_claim('${queue[0].id}', 'approved')`), 'not_allowed')));
  ok('a student cannot decide verifications', await as(U.ada, () => fails(() => exec(`select decide_student_claim('${queue[0].id}', 'approved')`), 'not_allowed')));

  const id = (who) => queue.find((q) => q.user_id === who).id;
  ok('approving links the record', (await claim(U.ictc, `decide_student_claim('${id(P.blessing)}', 'approved', 'Middle name on the ID card')`)) === 'approved');
  ok('…grants the student role', (await rolesOf(P.blessing)).includes('student'));
  ok('…records who decided', (await one(`select decided_by from student_claims where id = $1`, [id(P.blessing)])).decided_by === U.ictc);
  ok('…and tells the student', Number((await one(`select count(*) c from notifications where user_id = $1 and title = 'You’re a verified student'`, [P.blessing])).c) === 1);
  ok('a student not in the records needs a level, programme and department', await as(U.ictc, () => fails(() => exec(`select decide_student_claim('${id(P.ibrahim)}', 'approved')`), 'record_details_required')));
  ok('…which the ICTC gives', (await claim(U.ictc, `decide_student_claim('${id(P.ibrahim)}', 'approved', null, '400L', 'undergraduate', '${PHYSICS}')`)) === 'approved');
  ok('…and the record uses them', (await one(`select level, department_id, faculty_id from student_records where user_id = $1`, [P.ibrahim])).department_id === PHYSICS);
  ok('approving someone else’s matric number is refused', await as(U.ictc, () => fails(() => exec(`select decide_student_claim('${id(P.imposter)}', 'approved')`), 'matric_taken')));
  ok('rejecting leaves them unverified', (await claim(U.ictc, `decide_student_claim('${id(P.imposter)}', 'rejected')`)) === 'rejected' && !(await rolesOf(P.imposter)).includes('student'));
  ok('…and tells them', Number((await one(`select count(*) c from notifications where user_id = $1 and title = 'Student verification not approved'`, [P.imposter])).c) === 1);
  ok('a decision cannot be made twice', await as(U.ictc, () => fails(() => exec(`select decide_student_claim('${id(P.imposter)}', 'approved')`), 'already_decided')));
  ok('a rejected student cannot open the student portal', (await access(P.imposter)).claim === 'rejected');

  // ── The next nightly sync ──────────────────────────────────────────────────────────────────
  ok('a fresher not in the records yet waits in the queue', (await claim(P.grace, `submit_student_claim('matric', 'RSU/2026/ACC/0231', null, 'Grace', 'Ekpo', '100L', 'Accountancy')`)) === 'needs_review');
  const run2 = (await asServer(() => one(`select records_sync_start('rsu', 'api', 'schedule') id`))).id;
  const r2 = (await asServer(() => one(`select records_upsert($1, $2) r`, [run2, JSON.stringify([
    row({ matric_no: 'RSU/2026/ACC/0231', first_name: 'Grace', last_name: 'Ekpo', faculty: 'Faculty of Management Sciences', department: 'Accountancy', level: '100L' }),
    row({ matric_no: 'RSU/001', first_name: 'Ada', last_name: 'Test' }),
  ])]))).r;
  ok('a student whose record is active again gets the student role back', r2.restored === 1 && (await rolesOf(U.ada)).includes('student'), JSON.stringify(r2));
  const done = (await asServer(() => one(`select records_sync_finish('${run2}') r`))).r;
  ok('the sync re-checks the queue and verifies the fresher', done.matched === 1 && (await rolesOf(P.grace)).includes('student'), JSON.stringify(done));
  ok('…tells them', Number((await one(`select count(*) c from notifications where user_id = $1`, [P.grace])).c) === 1);
  ok('…and leaves the graduate waiting for a person', done.queued === 1 && (await one(`select status from student_claims where user_id = $1`, [P.grad])).status === 'needs_review');
  ok('a failed import is recorded with its error', await asServer(async () => { const f = await one(`select records_sync_start('rsu', 'api', 'schedule') id`); const r = (await one(`select records_sync_finish('${f.id}', 'records API timed out') r`)).r; return r.status === 'failed' && r.error === 'records API timed out'; }));

  // ── A campus that wants a person to check every matric sign-up ─────────────────────────────
  await exec(`update campuses set matric_auto_verify = false where id = 'rsu'`);
  ok('with auto-verify off, even a matching matric number waits for the ICTC', (await claim(P.kemi, `submit_student_claim('matric', 'RSU/2024/CSC/0300', null, 'Kemi', 'New')`)) === 'needs_review' && !(await rolesOf(P.kemi)).includes('student'));
  await exec(`update campuses set matric_auto_verify = true where id = 'rsu'`);

  // ── The nightly CSV, through the real server function ─────────────────────────────────────
  console.log('\nNightly CSV through records-sync');
  if (!process.features?.typescript) {
    console.log('  – skipped: loading the server function needs Node 22.18 or newer');
  } else {
    const { handleRecordsSync } = await import('../functions/records-sync/handler.ts');
    const sample = readFileSync(new URL('../functions/records-sync/sample.csv', import.meta.url), 'utf8');
    // The function's database calls, made as the service role against this test database.
    const rpc = (fn, args) =>
      asServer(async () => {
        const names = Object.keys(args);
        const values = names.map((n) => (args[n] !== null && typeof args[n] === 'object' ? JSON.stringify(args[n]) : args[n]));
        try {
          return { data: (await one(`select ${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, values)).r, error: null };
        } catch (e) {
          return { data: null, error: { message: e.message } };
        }
      });
    const deps = { env: (n) => ({ RECORDS_SYNC_SECRET: 'db-test-secret' })[n], rpc, fetch, readFile: async () => null, newestFile: async () => null };
    const req = new Request('https://example.test/functions/v1/records-sync?campus=rsu', {
      method: 'POST',
      body: sample,
      headers: { 'content-type': 'text/csv', 'x-records-sync-secret': 'db-test-secret', 'x-triggered-by': 'ictc-push' },
    });
    const res = await handleRecordsSync(req, deps);
    const body = await res.json();
    ok('the ICTC’s CSV export imports through the function', res.status === 200 && body.received === 6 && body.rejected_count === 1, JSON.stringify(body));
    ok('…adding new students and updating known ones', body.added === 4 && body.updated === 1, JSON.stringify(body));
    ok('…creating the faculties it names', (await rows(`select 1 from faculties where name = 'Faculty of Social Sciences'`)).length === 1);
    ok('…reading UG / PG and bare levels', (await one(`select programme, level from records_roster where matric_no = 'RSU/PG/2024/ECO/017'`)).programme === 'postgraduate' && (await one(`select level from records_roster where matric_no = 'RSU/2023/CSC/0142'`)).level === '300L');
    const last = await one(`select * from records_sync_runs where id = $1`, [body.run_id]);
    ok('…and the run keeps the refused line with its line number', last.status === 'done' && last.triggered_by === 'ictc-push' && last.rejected.some((r) => r.row === 7 && r.matric_no === 'RSU/2022/LAW/0045'), JSON.stringify(last.rejected));
    ok('…and re-checks the queue: the student held for an ID check is matched now that auto-verify is back on', body.matched >= 1 && (await rolesOf(P.kemi)).includes('student'), JSON.stringify(body));
    ok('a call without the secret imports nothing', (await handleRecordsSync(new Request('https://example.test/', { method: 'POST', body: sample, headers: { 'content-type': 'text/csv' } }), deps)).status === 401);
  }

  // ── Sign-in access ─────────────────────────────────────────────────────────────────────────
  console.log('\nSign-in access');
  const emeka = await access(U.emeka);
  ok('a student runner has both roles', JSON.stringify(emeka.roles) === '["student","runner"]', JSON.stringify(emeka.roles));
  ok('a store owner has their store', JSON.stringify((await access(U.owner)).vendor_ids) === '["30000000-0000-0000-0000-000000000001"]');
  ok('the ICTC has the ictc role and no stores', await (async () => { const a = await access(U.ictc); return JSON.stringify(a.roles) === '["ictc"]' && a.vendor_ids.length === 0 && a.claim === 'none'; })());
  ok('the postgraduate union has sug_pg', JSON.stringify((await access(U.sugpg)).roles) === '["sug_pg"]');
  ok('a new account has no roles and no claim', await (async () => { const a = await access(P.nobody); return a.roles.length === 0 && a.claim === 'none'; })());
  ok('a guest cannot ask for access', await as(null, () => fails(() => exec(`select my_access()`))));
  ok('someone cannot read another person’s roles', (await as(U.ada, () => rows(`select * from user_roles where user_id <> '${U.ada}'`))).length === 0);
}
