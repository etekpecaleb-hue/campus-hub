// Library and AI study help checks (migrations 20261207400001–2): filing, who reviews what, search,
// download counts, copyright reports and takedowns, and the AI caches and daily limits.
// Called from run.mjs with its helpers. Test people use ids …00b0–…00bf only.

export async function libraryChecks({ exec, one, rows, as, fails, ok }) {
  const L = {
    lina: '00000000-0000-0000-0000-0000000000b0',    // student at RSU (Computer Science), uploads
    tobi: '00000000-0000-0000-0000-0000000000b1',    // student at RSU, reads and reports
    rep: '00000000-0000-0000-0000-0000000000b2',     // student at RSU, library rep for Computer Science
    physrep: '00000000-0000-0000-0000-0000000000b3', // student at RSU, library rep for Physics
    lect: '00000000-0000-0000-0000-0000000000b4',    // lecturer (staff) at RSU
    team: '00000000-0000-0000-0000-0000000000b5',    // Campus Hub team (ops) at RSU
    away: '00000000-0000-0000-0000-0000000000b6',    // student at another campus
    awayLect: '00000000-0000-0000-0000-0000000000b7',// lecturer at the other campus
    banned: '00000000-0000-0000-0000-0000000000b8',  // RSU student and rep, suspended
    fresh: '00000000-0000-0000-0000-0000000000b9',   // signed up at RSU, not verified (no roles)
    rhea: '00000000-0000-0000-0000-0000000000ba',    // another RSU student, reports too
  };
  const CS = '20000000-0000-0000-0000-000000000001';
  const PHYS = '20000000-0000-0000-0000-000000000002';
  const SCI = '10000000-0000-0000-0000-000000000001';
  const ENG = '10000000-0000-0000-0000-0000000000b1';
  const CIVIL = '20000000-0000-0000-0000-0000000000b1';

  await exec(`
    insert into campuses (id, name, short_name, city, status) values ('sample-l', 'Sample University L', 'SAMPLE L', 'Port Harcourt', 'pilot');
    insert into faculties (id, campus_id, name) values ('${ENG}', 'rsu', 'Faculty of Engineering (sample)');
    insert into departments (id, campus_id, faculty_id, name) values ('${CIVIL}', 'rsu', '${ENG}', 'Civil Engineering (sample)');
    insert into courses (campus_id, code, title, department_id, level) values ('rsu', 'CSC 301', 'Data Structures', '${CS}', '300L');
  `);
  let n = 0;
  for (const [name, id] of Object.entries(L)) {
    const campus = name === 'away' || name === 'awayLect' ? 'sample-l' : 'rsu';
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+23481700000${String(n++).padStart(2, '0')}', '{"campus_id":"${campus}","first_name":"${name}","last_name":"Test"}')`);
  }
  await exec(`
    insert into user_roles (user_id, campus_id, role) values
      ('${L.lina}', 'rsu', 'student'), ('${L.tobi}', 'rsu', 'student'), ('${L.rep}', 'rsu', 'student'), ('${L.physrep}', 'rsu', 'student'),
      ('${L.lect}', 'rsu', 'staff'), ('${L.team}', 'rsu', 'ops'), ('${L.away}', 'sample-l', 'student'), ('${L.awayLect}', 'sample-l', 'staff'),
      ('${L.banned}', 'rsu', 'student'), ('${L.rhea}', 'rsu', 'student');
  `);

  /** Put a file in the library bucket as if the person had uploaded it. */
  const file = async (who, name, campus = 'rsu') => {
    const path = `${campus}/${who}/${name}`;
    await exec(`insert into storage.objects (bucket_id, name, owner_id) values ('library', '${path}', '${who}')`);
    return path;
  };
  /** Submit a document through the API, the way the upload sheet does. */
  const submit = async (who, fields) => {
    const f = { type: 'Lecture notes', level: '300L', role: 'Student', dept: null, ...fields };
    const path = await file(who, `${f.title.replace(/\W+/g, '-').toLowerCase()}.pdf`, f.campus ?? 'rsu');
    return (
      await as(who, () =>
        one(
          `insert into library_docs (campus_id, title, course_code, type, level, department_id, uploader_id, uploader_role, file_path, summary, contents, downloads, verified)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
          [f.campus ?? 'rsu', f.title, f.code, f.type, f.level, f.dept, who, f.role, path, f.summary ?? null, f.contents ?? [], f.downloads ?? 0, f.verified ?? false],
        ),
      )
    ).id;
  };
  const doc = (id) => one(`select * from library_docs where id = $1`, [id]);
  const sees = async (who, id) => (await as(who, () => rows(`select id from library_docs where id = $1`, [id]))).length === 1;
  const sees2 = async (who, id) => (await as(who, () => rows(`select id from library_shelf where id = $1`, [id]))).length === 1;
  const call = (who, sql, params = []) => as(who, () => one(sql, params));
  const alerts = (who) => rows(`select title, body, category, kind, portal, href from notifications where user_id = $1 order by created_at, id`, [who]);
  const asService = async (fn) => {
    await exec(`set role service_role`);
    try {
      return await fn();
    } finally {
      await exec(`reset role`);
    }
  };

  // ── Filing ──
  console.log('\nLibrary · filing');
  const ds = await submit(L.lina, {
    title: 'Data Structures — lecture notes, weeks 1–6', code: 'csc301', role: 'Lecturer', downloads: 999, verified: true,
    summary: 'Stacks, queues, linked lists and trees.', contents: ['Stacks', 'Queues', 'Binary trees'],
  });
  let d = await doc(ds);
  ok('the course code is tidied (csc301 → CSC 301)', d.course_code === 'CSC 301', d.course_code);
  ok('the course list fills the title, department and faculty', d.course_title === 'Data Structures' && d.department_id === CS && d.faculty_id === SCI);
  ok('a student’s upload waits for review', d.status === 'review');
  ok('the phone can’t claim to be a lecturer, or set downloads or the verified mark', d.uploader_role === 'Student' && d.downloads === 0 && d.verified === false);
  ok('a student cannot upload straight to live', await fails(() => as(L.lina, () => exec(`insert into library_docs (campus_id, title, course_code, type, level, uploader_id, uploader_role, file_path, status) values ('rsu', 'Sneaky upload', 'CSC 301', 'Handout', '300L', '${L.lina}', 'Student', 'rsu/${L.lina}/data-structures-lecture-notes-weeks-1-6.pdf', 'live')`))));
  ok('the upload is logged', (await rows(`select action from library_log where doc_id = $1`, [ds])).map((r) => r.action).join() === 'submitted');

  // ── Reps ──
  console.log('\nLibrary · library reps');
  ok('a student cannot name a library rep', await as(L.tobi, () => fails(() => one(`select appoint_library_rep('${L.rep}', '${CS}')`), 'not_allowed')));
  ok('a lecturer names a rep for a department', !!(await call(L.lect, `select appoint_library_rep('${L.rep}', '${CS}') as id`)).id);
  ok('naming the same rep twice is harmless', !!(await call(L.lect, `select appoint_library_rep('${L.rep}', '${CS}') as id`)).id && Number((await one(`select count(*) n from library_reps where user_id = $1`, [L.rep])).n) === 1);
  ok('only the team names campus-wide reps', await as(L.lect, () => fails(() => one(`select appoint_library_rep('${L.physrep}', null)`), 'campus_wide_needs_team')));
  ok('nobody names a rep from another campus', await as(L.lect, () => fails(() => one(`select appoint_library_rep('${L.away}', '${CS}')`), 'person_not_found')));
  ok('the team names reps too', !!(await call(L.team, `select appoint_library_rep('${L.physrep}', '${PHYS}') as id`)).id);
  await call(L.lect, `select appoint_library_rep('${L.banned}', '${CS}') as id`);
  await exec(`insert into account_suspensions (user_id, reason) values ('${L.banned}', 'Uploading other people’s books')`);
  ok('a rep sees their own appointment; other students see none', (await as(L.rep, () => rows(`select * from library_reps`))).length === 1 && (await as(L.tobi, () => rows(`select * from library_reps`))).length === 0);

  // ── Who sees a submission ──
  console.log('\nLibrary · review: who sees a submission');
  ok('the uploader sees it', await sees(L.lina, ds));
  ok('a lecturer and the team see it', (await sees(L.lect, ds)) && (await sees(L.team, ds)));
  ok('the Computer Science rep sees it', await sees(L.rep, ds));
  ok('…and can open its file to check it', (await as(L.rep, () => rows(`select 1 from storage.objects where bucket_id = 'library' and name = $1`, [d.file_path]))).length === 1);
  ok('the Physics rep does not', !(await sees(L.physrep, ds)));
  ok('other students do not', !(await sees(L.tobi, ds)) && !(await sees2(L.tobi, ds)));
  ok('nobody at another campus does, lecturers included', !(await sees(L.away, ds)) && !(await sees(L.awayLect, ds)));

  // ── Who may approve ──
  console.log('\nLibrary · review: approving and declining');
  const stillInReview = async () => (await doc(ds)).status === 'review';
  await as(L.lina, () => exec(`update library_docs set status = 'live' where id = '${ds}'`)).catch(() => {});
  ok('the uploader cannot approve their own upload', await stillInReview());
  await as(L.tobi, () => exec(`update library_docs set status = 'live' where id = '${ds}'`)).catch(() => {});
  ok('another student cannot approve it', await stillInReview());
  await as(L.physrep, () => exec(`update library_docs set status = 'live' where id = '${ds}'`)).catch(() => {});
  ok('a rep for another department cannot approve it', await stillInReview());
  await as(L.banned, () => exec(`update library_docs set status = 'live' where id = '${ds}'`)).catch(() => {});
  ok('a suspended rep cannot approve it', await stillInReview());
  await as(L.awayLect, () => exec(`update library_docs set status = 'live' where id = '${ds}'`)).catch(() => {});
  ok('a lecturer at another campus cannot approve it', await stillInReview());
  ok('a reviewer cannot edit anything but the review', await as(L.lect, () => fails(() => exec(`update library_docs set title = 'Renamed' where id = '${ds}'`))) && await as(L.lect, () => fails(() => exec(`update library_docs set file_path = 'rsu/${L.lect}/x.pdf' where id = '${ds}'`))));
  ok('nobody sets the download count by hand', await as(L.lect, () => fails(() => exec(`update library_docs set downloads = 500 where id = '${ds}'`))));

  ok('the rep declines it with a note', (await call(L.rep, `select review_library_doc($1, false, 'Pages 3–9 are missing') as s`, [ds])).s === 'declined');
  d = await doc(ds);
  ok('…stamped with who and when', d.reviewed_by === L.rep && !!d.reviewed_at && d.review_note === 'Pages 3–9 are missing');
  ok('the rep still sees what they declined', await sees(L.rep, ds));
  let a = await alerts(L.lina);
  ok('the uploader hears why (no file links)', a.length === 1 && a[0].title === 'Your upload wasn’t approved' && a[0].body.includes('Pages 3–9 are missing') && a[0].category === 'account' && a[0].portal === 'student' && !a[0].body.includes('rsu/'), JSON.stringify(a));
  ok('a declined upload cannot be approved later', await as(L.lect, () => fails(() => one(`select review_library_doc($1, true) as s`, [ds]), 'not_in_review')));
  ok('…not even by a direct update', await as(L.lect, () => fails(() => exec(`update library_docs set status = 'live' where id = '${ds}'`))) || (await doc(ds)).status === 'declined');

  const ds2 = await submit(L.lina, {
    title: 'Data Structures — complete notes', code: 'CSC 301', summary: 'Every topic in the course outline.', contents: ['Stacks', 'Heaps', 'Graphs'],
  });
  await as(L.lect, () => exec(`update library_docs set status = 'live', reviewed_by = '${L.team}', reviewed_at = now() - interval '9 days' where id = '${ds2}'`));
  d = await doc(ds2);
  ok('a lecturer approves with a direct update (the staff portal’s way)', d.status === 'live');
  ok('…stamped as the lecturer, whatever the update said', d.reviewed_by === L.lect && Date.now() - new Date(d.reviewed_at).getTime() < 60_000);
  ok('…and marked verified (staff approved it)', d.verified === true);
  a = await alerts(L.lina);
  ok('the uploader hears it’s live, with a link to it', a.at(-1).title === 'Your upload is in the library' && a.at(-1).href === `/library/${ds2}`);
  ok('every student on the campus sees it now', (await sees(L.tobi, ds2)) && (await sees2(L.tobi, ds2)));
  ok('…but not students at another campus', !(await sees(L.away, ds2)));

  const ds3 = await submit(L.tobi, { title: 'CSC 301 past questions 2023/2024', code: 'CSC 301', type: 'Past questions', contents: ['Section A', 'Section B'] });
  ok('the rep approves another student’s past questions', (await call(L.rep, `select review_library_doc($1, true) as s`, [ds3])).s === 'live');
  ok('a rep’s approval is not the staff verified mark', (await doc(ds3)).verified === false);

  const lectDoc = await submit(L.lect, { title: 'Operating Systems handout', code: 'CSC 305', type: 'Handout', dept: CS, contents: ['Processes', 'Scheduling'] });
  d = await doc(lectDoc);
  ok('a lecturer’s upload goes live at once, as in the app', d.status === 'live' && d.verified === true && d.reviewed_by === L.lect && d.uploader_role === 'Lecturer');
  ok('…and they are not told about their own upload', (await alerts(L.lect)).length === 0);
  const repDoc = await submit(L.rep, { title: 'Algorithms tutorial sheet', code: 'CSC 302', type: 'Handout', dept: CS });
  ok('a rep’s upload is labelled Class Rep and still waits for review', (await doc(repDoc)).uploader_role === 'Class Rep' && (await doc(repDoc)).status === 'review');
  ok('a rep cannot approve their own upload', (await as(L.rep, () => rows(`select id from library_queue() where id = $1`, [repDoc]))).length === 0 && await as(L.rep, () => fails(() => one(`select review_library_doc($1, true) as s`, [repDoc]))));
  const civil = await submit(L.lect, { title: 'Soil mechanics past questions', code: 'CVE 311', type: 'Past questions', dept: CIVIL, level: '300L' });
  const sheet = await submit(L.lect, { title: 'Stacks and queues worksheet', code: 'CSC 301', type: 'Handout' });

  // ── Search ──
  console.log('\nLibrary · search and browse');
  const search = async (who, args) => {
    const keys = Object.keys(args);
    const sql = `select id from search_library(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
    return (await as(who, () => rows(sql, Object.values(args)))).map((r) => r.id);
  };
  let found = await search(L.tobi, { p_query: 'data struct' });
  ok('a prefix search finds the notes (“data struct”)', found.includes(ds2), JSON.stringify(found));
  ok('…but never a declined or unreviewed upload', !found.includes(ds) && !(await search(L.tobi, { p_query: 'algorithms tutorial' })).includes(repDoc));
  ok('the course code works with or without its space', (await search(L.tobi, { p_query: 'csc301' })).includes(ds2) && (await search(L.tobi, { p_query: 'CSC 301' })).includes(ds3));
  ok('English stems match (“structure” finds “Structures”)', (await search(L.tobi, { p_query: 'structure notes' })).includes(ds2));
  ok('the contents are searched too (“heaps”)', (await search(L.tobi, { p_query: 'heaps' })).includes(ds2));
  ok('symbols in the query are harmless', Array.isArray(await search(L.tobi, { p_query: `'); drop table library_docs; -- & | ! :*` })));
  ok('filter by course (any spelling)', (await search(L.tobi, { p_course: 'csc-301' })).sort().join() === [ds2, ds3, sheet].sort().join());
  ok('filter by type', (await search(L.tobi, { p_type: 'Past questions' })).sort().join() === [ds3, civil].sort().join());
  ok('filter by faculty', (await search(L.tobi, { p_faculty: ENG })).join() === civil);
  ok('filter by department and level', (await search(L.tobi, { p_department: CS, p_level: '300L' })).length === 4);
  found = await search(L.tobi, { p_query: 'stacks' });
  ok('a title match ranks above a contents-only match', found.join() === [sheet, ds2].join(), JSON.stringify(found));
  ok('another campus finds nothing of RSU’s', (await search(L.away, { p_query: 'data' })).length === 0);
  const courses = await as(L.tobi, () => rows(`select * from library_courses()`));
  const c301 = courses.find((c) => c.course_code === 'CSC 301');
  ok('courses list what is live, with counts', !!c301 && Number(c301.docs) === 3 && Number(c301.past_questions) === 1 && c301.course_title === 'Data Structures', JSON.stringify(c301));
  ok('a guest cannot search the library', await fails(() => as(null, () => rows(`select * from search_library('data')`))));

  // ── Downloads ──
  console.log('\nLibrary · downloads');
  ok('a download is counted', Number((await call(L.tobi, `select record_library_download($1) as n`, [ds2])).n) === 1);
  ok('downloading again counts the person once', Number((await call(L.tobi, `select record_library_download($1, true) as n`, [ds2])).n) === 1 && Number((await doc(ds2)).downloads) === 1);
  ok('…and remembers the offline copy', (await one(`select downloaded from library_progress where doc_id = $1 and user_id = $2`, [ds2, L.tobi]))?.downloaded === true);
  ok('another person makes two', Number((await call(L.rhea, `select record_library_download($1) as n`, [ds2])).n) === 2);
  ok('students see only their own downloads', (await as(L.tobi, () => rows(`select * from library_downloads`))).length === 1);
  ok('another campus cannot download it', await as(L.away, () => fails(() => one(`select record_library_download('${ds2}')`), 'doc_not_found')));
  ok('nobody downloads an upload still in review (except its uploader and reviewers)', await as(L.tobi, () => fails(() => one(`select record_library_download('${repDoc}')`), 'doc_not_found')) && !(await fails(() => call(L.lect, `select record_library_download($1) as n`, [repDoc]))));
  ok('downloads sort the library when there is no query', (await search(L.tobi, {}))[0] === ds2);

  // ── Reports and takedowns ──
  console.log('\nLibrary · copyright reports and takedowns');
  const r1 = (await call(L.tobi, `select report_library_doc($1, 'copyright', 'This is a scan of a published textbook') as id`, [ds2])).id;
  ok('a student reports a document', !!r1);
  ok('reporting twice returns the same report', (await call(L.tobi, `select report_library_doc($1, 'copyright') as id`, [ds2])).id === r1);
  ok('only known reasons', await as(L.tobi, () => fails(() => one(`select report_library_doc('${ds2}', 'boring')`), 'bad_reason')));
  ok('nothing to report on another campus or still in review', await as(L.away, () => fails(() => one(`select report_library_doc('${ds2}', 'spam')`), 'doc_not_found')) && await as(L.tobi, () => fails(() => one(`select report_library_doc('${repDoc}', 'spam')`), 'doc_not_found')));
  ok('the reporter sees their report; the uploader and other students do not', (await as(L.tobi, () => rows(`select * from library_reports`))).length === 1 && (await as(L.lina, () => rows(`select * from library_reports`))).length === 0 && (await as(L.rhea, () => rows(`select * from library_reports`))).length === 0);
  ok('lecturers and the team see it', (await as(L.lect, () => rows(`select * from library_reports`))).length === 1 && (await as(L.team, () => rows(`select * from library_reports`))).length === 1);
  const lq = await as(L.lect, () => rows(`select * from library_queue()`));
  ok('the lecturer’s queue has the reported document and the waiting upload', lq.some((q) => q.id === ds2 && Number(q.open_reports) === 1 && q.report_reasons.includes('copyright')) && lq.some((q) => q.id === repDoc));
  const rq = await as(L.rep, () => rows(`select * from library_queue()`));
  ok('a rep’s queue has uploads to review only (no reports, not their own)', rq.every((q) => q.status === 'review' && q.id !== repDoc));
  ok('a student cannot take a document down', await as(L.tobi, () => fails(() => one(`select take_down_library_doc('${ds2}', 'Copyright')`), 'not_allowed')));
  ok('…nor can a rep', await as(L.rep, () => fails(() => one(`select take_down_library_doc('${ds2}', 'Copyright')`), 'not_allowed')));
  ok('…nor staff at another campus', await as(L.awayLect, () => fails(() => one(`select take_down_library_doc('${ds2}', 'Copyright')`), 'not_allowed')));
  ok('a takedown needs a reason', await as(L.lect, () => fails(() => one(`select take_down_library_doc('${ds2}', ' ')`), 'reason_needed')));

  // A cached AI result and extracted text, to see the takedown forget them.
  await exec(`insert into library_doc_text (doc_id, method, pages, chars, body) values ('${ds2}', 'pdf', 12, 9, 'Stacks...')`);
  await exec(`insert into library_ai_results (doc_id, kind, variant, status, content) values ('${ds2}', 'summary', 'v1/test', 'ready', '{"overview":"x"}')`);
  await call(L.lect, `select take_down_library_doc($1, 'Copyright: a scan of a published textbook') as x`, [ds2]);
  d = await doc(ds2);
  ok('the lecturer takes it down', d.status === 'removed' && d.review_note.startsWith('Copyright') && d.verified === false);
  ok('…the report is upheld', (await one(`select status, handled_by from library_reports where id = $1`, [r1])).status === 'upheld');
  ok('…students no longer see it or its file', !(await sees(L.tobi, ds2)) && (await as(L.tobi, () => rows(`select 1 from storage.objects where name = $1`, [d.file_path]))).length === 0);
  ok('…search no longer finds it', !(await search(L.tobi, { p_query: 'data struct' })).includes(ds2));
  ok('…the AI caches made from it are gone', !(await one(`select 1 x from library_doc_text where doc_id = $1`, [ds2])) && !(await one(`select 1 x from library_ai_results where doc_id = $1`, [ds2])));
  a = await alerts(L.lina);
  ok('…the uploader is told why', a.at(-1).title === 'Your upload was taken down' && a.at(-1).body.includes('Copyright'));
  ok('…and still sees their own upload', await sees(L.lina, ds2));
  ok('a lecturer cannot restore it', await as(L.lect, () => fails(() => one(`select restore_library_doc('${ds2}')`), 'not_allowed')));
  await call(L.team, `select restore_library_doc($1, 'Uploader showed the author’s permission') as x`, [ds2]);
  ok('the team restores it (after an appeal)', (await doc(ds2)).status === 'live' && (await alerts(L.lina)).at(-1).title === 'Your upload is back');
  ok('the log tells the whole story to moderators', (await as(L.team, () => rows(`select action from library_log where doc_id = $1 order by id`, [ds2]))).map((r) => r.action).join() === 'submitted,approved,reported,removed,restored');
  ok('students cannot read the log', (await as(L.tobi, () => rows(`select * from library_log`))).length === 0);
  const r2 = (await call(L.rhea, `select report_library_doc($1, 'wrong_course', 'This is CSC 302 material') as id`, [ds3])).id;
  await call(L.lect, `select dismiss_library_report($1, 'It is CSC 301') as x`, [r2]);
  ok('a lecturer dismisses a report and the document stays', (await one(`select status from library_reports where id = $1`, [r2])).status === 'dismissed' && (await doc(ds3)).status === 'live');

  // ── AI study help (server-only functions) ──
  console.log('\nLibrary · AI study help: caches and daily limits');
  const begin = (user, docId, kind, limit = 10, variant = 'v1/test-model') =>
    one(`select study_ai_begin($1, $2, $3, $4, $5) as r`, [user, docId, kind, variant, limit]).then((x) => x.r);
  ok('the app cannot call the AI functions itself', await as(L.tobi, () => fails(() => one(`select study_ai_begin('${L.tobi}', '${ds3}', 'summary', 'v1', 10)`))));
  ok('the service role can', (await asService(() => begin(L.tobi, ds3, 'summary'))).state === 'generate');
  await exec(`delete from library_ai_results; delete from library_ai_usage;`);

  let r = await begin(L.tobi, ds3, 'summary');
  ok('the first request generates, with the filing and no cached text yet', r.state === 'generate' && r.used === 1 && r.limit === 10 && r.doc.course_code === 'CSC 301' && r.text === null, JSON.stringify(r));
  ok('…the text the server extracts is cached, and the page count filled', (await one(`select study_ai_save_text($1, 'pdf', 4, 'Section A. 1. Define a stack.', 0.75) as ok`, [ds3])).ok === true && (await doc(ds3)).pages === 4);
  ok('while it runs, a second request for the same result waits', (await begin(L.rhea, ds3, 'summary')).state === 'pending');
  ok('the result is stored', (await one(`select study_ai_finish($1, 'summary', 'v1/test-model', '{"overview":"Stacks"}', 'test-model', '{"input_tokens":1200,"output_tokens":300,"cache_read_input_tokens":0}') as ok`, [ds3])).ok === true);
  r = await begin(L.rhea, ds3, 'summary');
  ok('the next student gets the cached result, free', r.state === 'ready' && r.content.overview === 'Stacks');
  ok('…with how much of the document it was made from', Number(r.coverage) === 0.75, JSON.stringify(r.coverage));
  ok('…and it does not count toward their limit', Number((await one(`select count(*) n from library_ai_usage where user_id = $1 and generated`, [L.rhea])).n) === 0);
  const tokens = await one(`select input_tokens, output_tokens, status from library_ai_results where doc_id = $1 and kind = 'summary'`, [ds3]);
  ok('token counts are kept for the cost report', tokens.input_tokens === 1200 && tokens.output_tokens === 300 && tokens.status === 'ready');
  r = await begin(L.tobi, ds3, 'quiz');
  ok('a new kind generates again and gets the cached text', r.state === 'generate' && r.text?.body.startsWith('Section A') && Number(r.text?.coverage) === 0.75 && r.used === 2);
  await one(`select study_ai_fail($1, 'quiz', 'v1/test-model', $2) as x`, [ds3, r.usage_id]);
  ok('a failed call gives the generation back', Number((await one(`select count(*) n from library_ai_usage where user_id = $1 and generated`, [L.tobi])).n) === 1);
  ok('…and frees the slot', (await begin(L.tobi, ds3, 'quiz')).state === 'generate');
  ok('a stale request (over 3 minutes) is taken over', await (async () => {
    await exec(`update library_ai_results set started_at = now() - interval '4 minutes' where doc_id = '${ds3}' and kind = 'quiz'`);
    return (await begin(L.rhea, ds3, 'quiz')).state === 'generate';
  })());
  ok('the daily limit stops the next generation', (await begin(L.tobi, lectDoc, 'flashcards', 2)).state === 'limit');
  ok('…cached results still come through', (await begin(L.tobi, ds3, 'summary', 2)).state === 'ready');
  await exec(`update library_ai_usage set day = day - 1 where user_id = '${L.tobi}'`);
  ok('…and yesterday’s generations don’t count today', (await begin(L.tobi, lectDoc, 'flashcards', 2)).state === 'generate');
  ok('another campus is not allowed', (await begin(L.away, ds3, 'summary')).state === 'not_allowed');
  ok('an account not yet verified is not allowed', (await begin(L.fresh, ds3, 'summary')).state === 'not_allowed');
  ok('a suspended account is not allowed', (await begin(L.banned, ds3, 'summary')).state === 'not_allowed');
  ok('an upload in review is unavailable', (await begin(L.tobi, repDoc, 'summary')).state === 'unavailable');
  ok('only summaries, flashcards and quizzes', await fails(() => begin(L.tobi, ds3, 'essay')));

  const pending = await begin(L.rhea, civil, 'summary');
  await call(L.team, `select take_down_library_doc($1, 'Duplicate of an existing upload') as x`, [civil]);
  ok('a result finished after a takedown is not stored or served', pending.state === 'generate' && (await one(`select study_ai_finish($1, 'summary', 'v1/test-model', '{"overview":"x"}', 'm', '{}') as ok`, [civil])).ok === false && !(await one(`select 1 x from library_ai_results where doc_id = $1`, [civil])));
  ok('…its text is not cached either', (await one(`select study_ai_save_text($1, 'pdf', 2, 'x', 1) as ok`, [civil])).ok === false);
  ok('nobody reads the AI tables from the app', await as(L.tobi, () => fails(() => rows(`select * from library_ai_results`))) && await as(L.lect, () => fails(() => rows(`select * from library_doc_text`))) && await as(L.team, () => fails(() => rows(`select * from library_ai_usage`))));
}
