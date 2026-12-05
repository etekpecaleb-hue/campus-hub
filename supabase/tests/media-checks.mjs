// Media and storage checks (migrations 20261206200001–2): who can upload, read and remove files in
// each bucket, the ID cards the ICTC sees, library files behind review, and Trends uploads.
// Called from run.mjs with its helpers. The Storage API runs every request as the signed-in user
// against storage.objects (tests/storage-stub.sql here), so these inserts, selects and deletes are
// exactly what an upload, a signed link and a removal ask the database.

export async function mediaChecks({ exec, one, rows, as, fails, ok }) {
  const M = {
    mira: '00000000-0000-0000-0000-000000000060',     // student at RSU, owns the files below
    dayo: '00000000-0000-0000-0000-000000000061',     // another student at RSU
    officer: '00000000-0000-0000-0000-000000000062',  // ICTC at RSU
    team: '00000000-0000-0000-0000-000000000063',     // Campus Hub team (ops) at RSU
    kene: '00000000-0000-0000-0000-000000000064',     // student at another campus
    officerM: '00000000-0000-0000-0000-000000000065', // ICTC at the other campus
    shop: '00000000-0000-0000-0000-000000000066',     // store owner at RSU
    cook: '00000000-0000-0000-0000-000000000067',     // the store's kitchen staff
    lecturer: '00000000-0000-0000-0000-000000000068', // staff at RSU
    hq: '00000000-0000-0000-0000-000000000069',       // CaChi HQ
    fresher: '00000000-0000-0000-0000-00000000006a',  // just signed up, not verified yet
    copycat: '00000000-0000-0000-0000-00000000006b',  // just signed up, tries to borrow a card
    banned: '00000000-0000-0000-0000-00000000006c',   // suspended student at RSU
  };
  const STORE = '30000000-0000-0000-0000-000000000060';
  await exec(`insert into campuses (id, name, short_name, city, status) values ('sample-m', 'Sample University M', 'SAMPLE M', 'Port Harcourt', 'pilot')`);
  let n = 0;
  for (const [name, id] of Object.entries(M)) {
    const campus = name === 'kene' || name === 'officerM' ? 'sample-m' : 'rsu';
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+23481600000${String(n++).padStart(2, '0')}', '{"campus_id":"${campus}","first_name":"${name}","last_name":"Test"}')`);
  }
  await exec(`
    insert into user_roles (user_id, campus_id, role) values
      ('${M.mira}', 'rsu', 'student'), ('${M.dayo}', 'rsu', 'student'), ('${M.officer}', 'rsu', 'ictc'), ('${M.team}', 'rsu', 'ops'),
      ('${M.kene}', 'sample-m', 'student'), ('${M.officerM}', 'sample-m', 'ictc'), ('${M.lecturer}', 'rsu', 'staff'),
      ('${M.hq}', 'rsu', 'hq'), ('${M.banned}', 'rsu', 'student');
    insert into vendors (id, campus_id, slug, name, category) values ('${STORE}', 'rsu', 'media-test-store', 'Phone Corner', 'phones');
    insert into vendor_members (vendor_id, user_id, role) values ('${STORE}', '${M.shop}', 'owner'), ('${STORE}', '${M.cook}', 'kitchen');
    insert into account_suspensions (user_id, reason) values ('${M.banned}', 'Repeated scam listings');
  `);

  const put = (who, bucket, name) => as(who, () => exec(`insert into storage.objects (bucket_id, name, owner_id) values ('${bucket}', '${name}', '${who ?? ''}')`));
  const uploads = async (who, bucket, name) => !(await fails(() => put(who, bucket, name)));
  const reads = async (who, bucket, name) => (await as(who, () => rows(`select 1 from storage.objects where bucket_id = '${bucket}' and name = '${name}'`))).length === 1;
  const stored = async (bucket, name) => !!(await one(`select 1 x from storage.objects where bucket_id = $1 and name = $2`, [bucket, name]));
  /** A refused delete removes nothing rather than failing, so look afterwards. */
  const removes = async (who, bucket, name) => {
    await as(who, () => exec(`delete from storage.objects where bucket_id = '${bucket}' and name = '${name}'`)).catch(() => {});
    return !(await stored(bucket, name));
  };

  // ── Buckets ──
  console.log('\nMedia · buckets');
  const buckets = Object.fromEntries((await rows(`select id, public, file_size_limit, allowed_mime_types from storage.buckets`)).map((b) => [b.id, b]));
  ok('every bucket exists', ['avatars', 'products', 'posts', 'listings', 'library', 'id-cards', 'records-imports'].every((b) => buckets[b]), Object.keys(buckets).join(', '));
  ok('only avatars and product photos are public', Object.values(buckets).filter((b) => b.public).map((b) => b.id).sort().join() === 'avatars,products');
  ok('every bucket has a size limit and a list of allowed types', Object.values(buckets).every((b) => Number(b.file_size_limit) > 0 && b.allowed_mime_types?.length > 0));
  ok('ID cards take photos only, up to 5 MB', Number(buckets['id-cards'].file_size_limit) === 5242880 && buckets['id-cards'].allowed_mime_types.every((t) => t.startsWith('image/')));
  ok('library files go up to 25 MB and include PDFs', Number(buckets.library.file_size_limit) === 26214400 && buckets.library.allowed_mime_types.includes('application/pdf'));

  // ── Avatars ──
  console.log('\nMedia · avatars (public)');
  const avatar = `rsu/${M.mira}/avatar-1.jpg`;
  ok('you upload your own avatar', await uploads(M.mira, 'avatars', avatar));
  ok('someone else cannot upload into your folder', !(await uploads(M.dayo, 'avatars', `rsu/${M.mira}/avatar-2.jpg`)));
  ok('you cannot upload into another campus’s folder', !(await uploads(M.mira, 'avatars', `sample-m/${M.mira}/avatar-3.jpg`)));
  ok('a guest cannot upload', !(await uploads(null, 'avatars', `rsu/${M.mira}/avatar-4.jpg`)));
  ok('a suspended account cannot upload', !(await uploads(M.banned, 'avatars', `rsu/${M.banned}/avatar.jpg`)));
  ok('someone else cannot remove your avatar', !(await removes(M.dayo, 'avatars', avatar)));
  ok('you remove your own avatar', await removes(M.mira, 'avatars', avatar));
  await put(M.dayo, 'avatars', `rsu/${M.dayo}/avatar.jpg`);
  ok('the campus team can take an avatar down', await removes(M.team, 'avatars', `rsu/${M.dayo}/avatar.jpg`));

  // ── Feed and student-market photos ──
  console.log('\nMedia · posts and listings (private, campus only)');
  const post = `rsu/${M.mira}/post-1.jpg`;
  const listing = `rsu/${M.mira}/listing-1.jpg`;
  ok('you upload a photo for a post', await uploads(M.mira, 'posts', post));
  ok('…and for a listing', await uploads(M.mira, 'listings', listing));
  ok('a student on your campus can open it (signed link)', (await reads(M.dayo, 'posts', post)) && (await reads(M.dayo, 'listings', listing)));
  ok('lecturers on your campus can too', await reads(M.lecturer, 'posts', post));
  ok('a student at another campus cannot', !(await reads(M.kene, 'posts', post)) && !(await reads(M.kene, 'listings', listing)));
  ok('a guest cannot', !(await reads(null, 'posts', post)));
  ok('nobody uploads into your folder', !(await uploads(M.dayo, 'posts', `rsu/${M.mira}/post-2.jpg`)));
  ok('nobody else removes your photo', !(await removes(M.dayo, 'posts', post)));
  ok('the campus team can take it down', await removes(M.team, 'posts', post));
  ok('the other campus’s team cannot touch yours', !(await removes(M.officerM, 'listings', listing)));
  ok('you remove your own listing photo', await removes(M.mira, 'listings', listing));

  // ── Product photos ──
  console.log('\nMedia · product photos (public, store managers)');
  const product = `rsu/${STORE}/phone-1.jpg`;
  ok('the store owner uploads a product photo', await uploads(M.shop, 'products', product));
  ok('kitchen staff cannot (owners and managers only)', !(await uploads(M.cook, 'products', `rsu/${STORE}/phone-2.jpg`)));
  ok('a student cannot upload into a store’s folder', !(await uploads(M.mira, 'products', `rsu/${STORE}/phone-3.jpg`)));
  ok('the owner cannot file their store under another campus', !(await uploads(M.shop, 'products', `sample-m/${STORE}/phone-4.jpg`)));
  ok('…or under a store that isn’t theirs', !(await uploads(M.shop, 'products', `rsu/30000000-0000-0000-0000-000000000001/x.jpg`)));
  ok('a student cannot remove a product photo', !(await removes(M.mira, 'products', product)));
  ok('the store owner removes it', await removes(M.shop, 'products', product));

  // ── Library ──
  console.log('\nMedia · library (private, reviewed before it goes live)');
  const notes = `rsu/${M.mira}/csc305-notes.pdf`;
  ok('a verified student uploads notes into their folder', await uploads(M.mira, 'library', notes));
  ok('an account not yet verified cannot upload to the library', !(await uploads(M.fresher, 'library', `rsu/${M.fresher}/notes.pdf`)));
  const doc = (who, path) =>
    as(who, () => one(`insert into library_docs (campus_id, title, course_code, type, level, uploader_id, uploader_role, file_path) values ('rsu', 'CSC 305 notes', 'CSC 305', 'Lecture notes', '300L', '${who}', 'Student', '${path}') returning id`));
  ok('a document cannot point at someone else’s file', await fails(() => doc(M.dayo, notes), 'file_not_yours'));
  ok('…or at a file that was never uploaded', await fails(() => doc(M.mira, `rsu/${M.mira}/missing.pdf`), 'file_missing'));
  const docId = (await doc(M.mira, notes)).id;
  ok('in review: the uploader reads it', await reads(M.mira, 'library', notes));
  ok('in review: a lecturer and the team can read it to check it', (await reads(M.lecturer, 'library', notes)) && (await reads(M.team, 'library', notes)));
  ok('in review: other students cannot', !(await reads(M.dayo, 'library', notes)));
  await as(M.lecturer, () => exec(`update library_docs set status = 'live', reviewed_by = '${M.lecturer}', reviewed_at = now() where id = '${docId}'`));
  ok('once live, every student on the campus can download it', await reads(M.dayo, 'library', notes));
  ok('…but not students at another campus', !(await reads(M.kene, 'library', notes)));
  ok('the uploader cannot pull a live document’s file', !(await removes(M.mira, 'library', notes)));
  ok('the campus team can remove it', await removes(M.team, 'library', notes));

  // ── ID cards ──
  console.log('\nMedia · ID cards (the student, the ICTC and the team only)');
  const card = `rsu/${M.fresher}/id-card.jpg`;
  ok('a new student uploads their ID card before they’re verified', await uploads(M.fresher, 'id-cards', card));
  ok('they can see it themselves', await reads(M.fresher, 'id-cards', card));
  ok('another student cannot', !(await reads(M.dayo, 'id-cards', card)));
  ok('the ICTC cannot browse cards that aren’t part of a claim', !(await reads(M.officer, 'id-cards', card)));
  await put(M.copycat, 'id-cards', `rsu/${M.copycat}/blurry.jpg`);
  const claim = (who, path) => as(who, () => one(`select submit_student_claim('matric', 'RSU/2025/MED/0060', null, 'Fresher', 'Test', '100L', 'Physics', ${path ? `'${path}'` : 'null'}) s`));
  ok('a claim cannot carry someone else’s ID card', await fails(() => claim(M.copycat, card), 'id_card_not_yours'));
  ok('…or a card that was never uploaded', await fails(() => claim(M.fresher, `rsu/${M.fresher}/nothing.jpg`), 'id_card_missing'));
  ok('a matric sign-up with its card waits for the ICTC', (await claim(M.fresher, card)).s === 'needs_review');
  const queued = await as(M.officer, () => rows(`select id_card_path from verification_queue where user_id = '${M.fresher}'`));
  ok('the ICTC’s queue shows the card', queued.length === 1 && queued[0].id_card_path === card, JSON.stringify(queued));
  ok('the ICTC on that campus opens it', await reads(M.officer, 'id-cards', card));
  ok('the Campus Hub team on that campus opens it', await reads(M.team, 'id-cards', card));
  ok('the ICTC of another campus cannot', !(await reads(M.officerM, 'id-cards', card)));
  ok('CaChi HQ cannot', !(await reads(M.hq, 'id-cards', card)));
  ok('a lecturer cannot', !(await reads(M.lecturer, 'id-cards', card)));
  ok('a guest cannot', !(await reads(null, 'id-cards', card)));
  ok('the student cannot pull the card while it’s being checked', !(await removes(M.fresher, 'id-cards', card)));
  ok('the ICTC cannot delete it either', !(await removes(M.officer, 'id-cards', card)));
  ok('a student removes a card that isn’t part of a claim', await removes(M.copycat, 'id-cards', `rsu/${M.copycat}/blurry.jpg`));

  // ── Trends uploads (video provider) ──
  console.log('\nMedia · Trends uploads');
  const start = (who, topics = `'{campus}'`) => one(`select video_upload_start('${who}', 'mux', 'Culture night 🔥', ${topics}) as id`);
  ok('students cannot call the upload actions themselves', await as(M.mira, () => fails(() => start(M.mira), 'permission denied')));
  const up = (await start(M.mira)).id;
  ok('a verified student may start an upload', !!up && (await one(`select status from clip_uploads where id = $1`, [up])).status === 'creating');
  ok('an account not yet verified may not', await fails(() => start(M.fresher), 'verified_students_and_staff_only'));
  ok('a suspended account may not', await fails(() => start(M.banned), 'suspended'));
  ok('topics come from the Trends list', await fails(() => start(M.mira, `'{politics}'`), 'bad_topic'));
  await exec(`select video_upload_created('${up}', 'mux-upload-1')`);
  ok('the author sees their upload', (await as(M.mira, () => rows(`select status from clip_uploads where id = '${up}'`)))[0]?.status === 'waiting');
  ok('other students do not', (await as(M.dayo, () => rows(`select * from clip_uploads where id = '${up}'`))).length === 0);
  ok('nobody writes uploads directly', await as(M.mira, () => fails(() => exec(`update clip_uploads set status = 'ready' where id = '${up}'`))));
  ok('a status check only finds your own upload', (await rows(`select * from video_upload_for('${M.dayo}', '${up}')`)).length === 0 && (await rows(`select * from video_upload_for('${M.mira}', '${up}')`)).length === 1);
  await exec(`select video_upload_processing('${up}', 'mux-asset-1')`);
  const found = (sql) => rows(`select id from video_upload_find(${sql})`);
  ok(
    'a webhook finds the upload by our id, or by the provider’s upload or asset id',
    (await found(`'mux', '${up}', null`))[0]?.id === up && (await found(`'mux', null, 'mux-upload-1'`))[0]?.id === up && (await found(`'mux', null, 'mux-asset-1'`))[0]?.id === up,
  );
  ok('but not another provider’s, nor nothing', (await found(`'cloudflare', '${up}', 'mux-asset-1'`)).length === 0 && (await found(`'mux', null, ''`)).length === 0);
  ok('students cannot look uploads up', await as(M.mira, () => fails(() => found(`'mux', '${up}', null`), 'permission denied')));
  const low = 'https://stream.mux.com/pb1/480p.mp4';
  const clipId = (await one(`select video_upload_ready('${up}', 'mux-asset-1', '${low}', 'https://stream.mux.com/pb1/720p.mp4', 'https://image.mux.com/pb1/thumbnail.jpg') as id`)).id;
  ok('a ready video is published as the author’s clip', (await one(`select author_id, video_low, campus_id from clips where id = $1`, [clipId]))?.video_low === low);
  ok('asking again publishes nothing new', (await one(`select video_upload_ready('${up}', 'mux-asset-1', '${low}', 'x', null) as id`)).id === clipId && Number((await one(`select count(*) c from clips where author_id = $1`, [M.mira])).c) === 1);
  ok('the campus sees the new clip', (await as(M.dayo, () => rows(`select 1 from clips where id = '${clipId}'`))).length === 1);
  const bad = (await start(M.dayo)).id;
  await exec(`select video_upload_failed('${bad}', 'too_long')`);
  ok('a failed upload never becomes a clip', await fails(() => one(`select video_upload_ready('${bad}', null, 'a', 'b', null)`), 'upload_failed'));
  for (let i = 0; i < 9; i++) await start(M.dayo);
  ok('ten uploads an hour, then it waits', await fails(() => start(M.dayo), 'too_many_uploads'));
}
