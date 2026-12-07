// Chat engine checks (migrations 20261207100001–05): spaces that fill themselves from records and
// hostels, who reads and writes what (members, strangers, blocked and removed people), message
// requests, rate limits, edits and deletes, reactions, polls, pins, read state, alerts, files,
// reports and who may listen on live channels.
//
// People made here live in the 00000000-0000-0000-0000-00000000008x range.

import { randomUUID } from 'node:crypto';

export async function chatChecks({ exec, one, rows, as, fails, ok, U }) {
  const C = {
    amaka: '00000000-0000-0000-0000-000000000080', // CS 300L, Hostel A
    bola: '00000000-0000-0000-0000-000000000081', //  CS 300L, Hostel B
    chidi: '00000000-0000-0000-0000-000000000082', // Physics 200L
    dayo: '00000000-0000-0000-0000-000000000083', //  CS 300L, not verified yet
    efe: '00000000-0000-0000-0000-000000000084', //   lecturer, Computer Science
    femi: '00000000-0000-0000-0000-000000000085', //  CS 300L, class rep
    gift: '00000000-0000-0000-0000-000000000086', //  runner, not a student
    ops: '00000000-0000-0000-0000-000000000087', //   Campus Hub team
    hana: '00000000-0000-0000-0000-000000000088', //  CS 300L
    ike: '00000000-0000-0000-0000-000000000089', //   CS 300L
    rate: '00000000-0000-0000-0000-00000000008a', //  Physics 100L, for rate limits
  };
  const SCIENCE = '10000000-0000-0000-0000-000000000001';
  const CS = '20000000-0000-0000-0000-000000000001';
  const PHYSICS = '20000000-0000-0000-0000-000000000002';

  let n = 0;
  for (const [name, id] of Object.entries(C)) {
    const first = name[0].toUpperCase() + name.slice(1);
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+2348100000${String(n++).padStart(2, '0')}', '{"campus_id":"rsu","first_name":"${first}","last_name":"Test"}')`);
  }
  await exec(`
    update profiles set hostel_place_id = 'hostel-a' where id = '${C.amaka}';
    update profiles set hostel_place_id = 'hostel-b' where id = '${C.bola}';
    insert into user_roles (user_id, campus_id, role) values
      ('${C.amaka}', 'rsu', 'student'), ('${C.bola}', 'rsu', 'student'), ('${C.chidi}', 'rsu', 'student'), ('${C.dayo}', 'rsu', 'student'),
      ('${C.efe}', 'rsu', 'staff'), ('${C.femi}', 'rsu', 'student'), ('${C.gift}', 'rsu', 'runner'), ('${C.ops}', 'rsu', 'ops'),
      ('${C.hana}', 'rsu', 'student'), ('${C.ike}', 'rsu', 'student'), ('${C.rate}', 'rsu', 'student');
    insert into student_records (user_id, campus_id, matric_no, level, programme, faculty_id, department_id, verified_at) values
      ('${C.amaka}', 'rsu', 'RSU/C80', '300L', 'undergraduate', '${SCIENCE}', '${CS}', now()),
      ('${C.bola}', 'rsu', 'RSU/C81', '300L', 'undergraduate', '${SCIENCE}', '${CS}', now()),
      ('${C.chidi}', 'rsu', 'RSU/C82', '200L', 'undergraduate', '${SCIENCE}', '${PHYSICS}', now()),
      ('${C.dayo}', 'rsu', 'RSU/C83', '300L', 'undergraduate', '${SCIENCE}', '${CS}', null),
      ('${C.femi}', 'rsu', 'RSU/C85', '300L', 'undergraduate', '${SCIENCE}', '${CS}', now()),
      ('${C.hana}', 'rsu', 'RSU/C88', '300L', 'undergraduate', '${SCIENCE}', '${CS}', now()),
      ('${C.ike}', 'rsu', 'RSU/C89', '300L', 'undergraduate', '${SCIENCE}', '${CS}', now()),
      ('${C.rate}', 'rsu', 'RSU/C8A', '100L', 'undergraduate', '${SCIENCE}', '${PHYSICS}', now());
    insert into staff_records (user_id, campus_id, staff_no, title, department_id, teaches, verified_at) values
      ('${C.efe}', 'rsu', 'STF/C84', 'Dr.', '${CS}', true, now());
  `);

  const arr = (ids = []) => `{${ids.join(',')}}`;
  const call = (who, sql, params = []) => as(who, async () => (await one(sql, params)).r);
  async function send(who, chat, body, opts = {}) {
    return as(who, async () => (await one(
      `select send_message($1, $2, $3::message_kind, $4, $5::jsonb, $6, $7::uuid[]) as m`,
      [chat, opts.id ?? randomUUID(), opts.kind ?? 'text', body, opts.payload ? JSON.stringify(opts.payload) : null, opts.replyTo ?? null, arr(opts.mentions)],
    )).m);
  }
  const member = async (chat, user) => (await one(`select role, left_reason, auto, admin from chat_members where chat_id = $1 and user_id = $2`, [chat, user])) ?? null;
  const active = async (chat, user) => {
    const m = await member(chat, user);
    return !!m && m.left_reason === null;
  };
  const space = async (key) => (await one(`select id from chats where space_key = $1`, [key]))?.id;
  const bodies = (who, chat) => as(who, async () => (await rows(`select body from messages where chat_id = $1 and kind <> 'system' order by created_at`, [chat])).map((r) => r.body));
  const allowed = (who, topic, extension, sending) => call(who, `select chat_topic_allowed($1, $2, $3) as r`, [topic, extension, sending]);
  const alerts = (who, chat) => rows(`select title, body, category, dedupe_key, read_at from notifications where user_id = $1 and href = $2 order by created_at, id`, [who, `/chat/${chat}`]);

  // ── Spaces ───────────────────────────────────────────────────────────────────────────────────
  console.log('\nChats · spaces from records');
  ok('only the ICTC or the team makes spaces from the records', await as(C.amaka, () => fails(() => one(`select ensure_record_spaces()`), 'ictc_only')));
  const made = await call(U.ictc, `select ensure_record_spaces() as r`);
  ok('a community per faculty, its announcement channel, department and class groups', made.communities >= 1 && made.channels === made.communities && made.departments >= 2 && made.classes >= 4
    && !!(await one(`select 1 x from communities where space_key = $1`, [`faculty:${SCIENCE}`])), JSON.stringify(made));
  ok('running it again makes nothing new', Object.values(await call(U.ictc, `select ensure_record_spaces() as r`)).every((v) => v === 0));
  const cs300 = await space(`class:${CS}:300L`);
  const scienceNews = await space(`faculty:${SCIENCE}:announcements`);
  const csDept = await space(`department:${CS}`);
  ok('verified CS 300L students are in their class group', (await member(cs300, C.amaka))?.auto === true && (await active(cs300, U.ada)) && (await active(cs300, C.femi)));
  ok('…and their department and faculty', (await active(csDept, C.amaka)) && (await active(scienceNews, C.chidi)));
  ok('a student from another department isn’t', !(await member(cs300, C.chidi)));
  ok('an unverified student isn’t (yet)', !(await member(cs300, C.dayo)));
  ok('the department’s lecturer joins the faculty channel as a moderator', (await member(scienceNews, C.efe))?.role === 'moderator' && !(await member(cs300, C.efe)));
  ok('a space keeps count of its members', Number((await one(`select member_count from chats where id = $1`, [cs300])).member_count)
    === Number((await one(`select count(*) c from chat_members where chat_id = $1 and left_at is null`, [cs300])).c));

  await exec(`update student_records set level = '400L' where user_id = '${C.bola}'`);
  ok('a new level moves a student out of last session’s class', (await member(cs300, C.bola))?.left_reason === 'moved');
  ok('…and into the new one once it exists', (await call(U.ictc, `select ensure_record_spaces() as r`)).classes === 1 && (await active(await space(`class:${CS}:400L`), C.bola)));
  await exec(`update student_records set level = '300L' where user_id = '${C.bola}'`);
  ok('…and back if the records change back', (await active(cs300, C.bola)) && (await member(await space(`class:${CS}:400L`), C.bola))?.left_reason === 'moved');

  const hostel = await call(U.ictc, `select create_space_community('Hostel A', '{"hostel_place_id": "hostel-a"}') as r`);
  const inCommunity = async (co, user) => !!(await one(`select 1 x from community_members where community_id = $1 and user_id = $2`, [co, user]));
  ok('a hostel space takes the students who live there', (await inCommunity(hostel.id, C.amaka)) && (await active(hostel.announcements, C.amaka)) && !(await inCommunity(hostel.id, C.bola)));
  await as(C.bola, () => exec(`update profiles set hostel_place_id = 'hostel-a' where id = '${C.bola}'`));
  ok('moving in (on your profile) joins it', (await inCommunity(hostel.id, C.bola)) && (await active(hostel.announcements, C.bola)));
  await as(C.bola, () => exec(`update profiles set hostel_place_id = 'hostel-b' where id = '${C.bola}'`));
  ok('…and moving out leaves it', !(await inCommunity(hostel.id, C.bola)) && (await member(hostel.announcements, C.bola))?.left_reason === 'moved');
  ok('nobody leaves a community their records or hostel put them in', await as(C.amaka, () => fails(() => one(`select leave_community('${hostel.id}')`), 'auto_space')));
  ok('…or joins an official one by hand', await as(C.chidi, () => fails(() => one(`select join_community('${hostel.id}')`), 'auto_space')));
  ok('a space rule must make sense', await as(U.ictc, () => fails(() => one(`select create_space('Odd', '{"shoe_size": 42}')`), 'bad_rule')));

  await as(C.ike, () => one(`select leave_chat('${cs300}')`));
  await exec(`update student_records set level = '300L' where user_id = '${C.ike}'`);
  await exec(`select sync_space('${cs300}')`);
  ok('someone who left a class group isn’t pulled back in', (await member(cs300, C.ike))?.left_reason === 'left');
  ok('…but can join again', (await call(C.ike, `select join_group('${cs300}') as r`)).status === 'joined' && (await active(cs300, C.ike)));

  // ── Roles ────────────────────────────────────────────────────────────────────────────────────
  console.log('\nChats · roles and announcement channels');
  ok('a lecturer (moderator) posts in the faculty channel', !!(await send(C.efe, scienceNews, 'Lab moved to Room 2')));
  ok('students read it but can’t post there', (await bodies(C.amaka, scienceNews)).includes('Lab moved to Room 2') && (await fails(() => send(C.amaka, scienceNews, 'ok'), 'admins_only')));
  ok('only admins (or the ICTC, for spaces) set roles', await as(C.amaka, () => fails(() => one(`select set_member_role('${cs300}', '${C.femi}', 'admin')`), 'admins_only')));
  await as(U.ictc, () => one(`select set_member_role('${cs300}', '${C.femi}', 'admin')`));
  ok('the ICTC makes the class rep an admin (the old admin flag follows)', (await member(cs300, C.femi))?.admin === true);
  await as(C.femi, () => one(`select set_group_settings('${cs300}', '{"send": "admins"}')`));
  ok('with "only admins can send", members can’t post', await fails(() => send(C.amaka, cs300, 'hi'), 'admins_only'));
  await as(C.femi, () => one(`select set_member_role('${cs300}', '${C.hana}', 'moderator')`));
  ok('…moderators can', !!(await send(C.hana, cs300, 'Assignment due Friday')));
  ok('a moderator can’t remove an admin', await as(C.hana, () => fails(() => one(`select remove_member('${cs300}', '${C.femi}')`), 'admins_only')));
  ok('group settings take only known values', await as(C.femi, () => fails(() => one(`select set_group_settings('${cs300}', '{"send": "everyone"}')`), 'bad_setting')));
  await as(C.femi, () => one(`select set_group_settings('${cs300}', '{"send": "all"}')`));
  await exec(`update student_records set verified_at = now() where user_id = '${C.dayo}'`);
  ok('a newly verified student joins and sees the space’s history', (await active(cs300, C.dayo)) && (await bodies(C.dayo, cs300)).includes('Assignment due Friday'));

  // ── Who reads and writes ─────────────────────────────────────────────────────────────────────
  console.log('\nChats · who reads and writes');
  const group = (await call(C.amaka, `select create_group('Study buddies', $1::uuid[]) as r`, [arr([C.bola, C.hana])])).chat.id;
  ok('the maker is the group’s admin, with the people picked', (await member(group, C.amaka))?.role === 'admin' && (await active(group, C.bola)) && (await active(group, C.hana)));
  ok('a runner who isn’t a student or staff can’t make groups', await as(C.gift, () => fails(() => one(`select create_group('Riders')`), 'verified_students_and_staff_only')));
  const chosen = randomUUID();
  const made1 = await call(C.bola, `select create_group('Quiz night', '{}'::uuid[], null, null, null, false, null, $1) as r`, [chosen]);
  const made2 = await call(C.bola, `select create_group('Quiz night', '{}'::uuid[], null, null, null, false, null, $1) as r`, [chosen]);
  ok('a group can take the id the app chose; sending it again doesn’t make two', made1.chat.id === chosen && made2.chat.id === chosen
    && Number((await one(`select count(*) c from chats where id = $1`, [chosen])).c) === 1);
  ok('…and nobody else can take that id', await as(C.amaka, () => fails(() => one(`select create_group('Mine', '{}'::uuid[], null, null, null, false, null, '${chosen}')`), 'id_taken')));
  const first = await send(C.amaka, group, 'First');
  ok('members read the group', (await bodies(C.bola, group)).includes('First'));
  ok('strangers can’t read it', (await bodies(C.chidi, group)).length === 0 && (await as(C.chidi, () => fails(() => one(`select chat_history('${group}')`), 'not_a_member'))));
  ok('…or send to it', await fails(() => send(C.chidi, group, 'let me in'), 'not_a_member'));
  ok('nobody writes chats, members or messages directly', await as(C.amaka, async () =>
    (await fails(() => exec(`update messages set body = 'changed' where id = '${first.id}'`)))
    && (await fails(() => exec(`insert into chat_members (chat_id, user_id) values ('${group}', '${C.chidi}')`)))
    && (await fails(() => exec(`insert into chats (campus_id, kind, title, created_by) values ('rsu', 'group', 'x', '${C.amaka}')`)))
    && (await fails(() => exec(`update chat_members set role = 'admin' where chat_id = '${group}'`)))));
  ok('members see who’s in and their role…', (await as(C.bola, () => rows(`select user_id, role from chat_members where chat_id = $1`, [group]))).length === 3);
  ok('…never each other’s mutes or read times', await as(C.bola, () => fails(() => rows(`select muted, last_read_at from chat_members where chat_id = '${group}'`))));
  await as(C.amaka, () => one(`select add_members('${group}', '${arr([C.femi])}')`));
  ok('someone added to a group later doesn’t see what was said before', !(await bodies(C.femi, group)).includes('First'));

  await send(C.bola, group, 'Before you go');
  await as(C.amaka, () => one(`select remove_member('${group}', '${C.hana}')`));
  await send(C.bola, group, 'After');
  const hanaSees = await bodies(C.hana, group);
  ok('someone removed keeps what was said before, nothing after', hanaSees.includes('Before you go') && !hanaSees.includes('After'), hanaSees.join(' | '));
  ok('…can’t send', await fails(() => send(C.hana, group, 'wait'), 'not_a_member'));
  ok('…can’t listen live', !(await allowed(C.hana, `chat:${group}`, 'broadcast', false)));
  ok('…and can’t walk back in', await as(C.hana, () => fails(() => one(`select join_group('${group}')`), 'removed_by_admin')));
  ok('a plain group is invite-only', await as(C.chidi, () => fails(() => one(`select join_group('${group}')`), 'invite_only')));
  const code = await call(C.amaka, `select chat_invite_code('${group}') as r`);
  ok('…its invite link lets people in', (await call(C.chidi, `select join_group(null, $1) as r`, [code])).status === 'joined');
  await as(C.amaka, () => one(`select remove_member('${group}', '${C.chidi}')`));

  // ── Direct messages ──────────────────────────────────────────────────────────────────────────
  console.log('\nChats · direct messages, requests and blocks');
  const dm = (await call(C.amaka, `select start_dm('${C.chidi}') as r`)).id;
  const chidiIn = () => one(`select request, hidden from chat_members where chat_id = $1 and user_id = $2`, [dm, C.chidi]);
  ok('a chat with a stranger is a request, out of sight until its first message', (await chidiIn()).request === true && (await chidiIn()).hidden === true);
  await send(C.amaka, dm, 'Hi Chidi');
  ok('…which brings it into their Requests', (await chidiIn()).hidden === false);
  ok('…and tells their phone on their inbox channel', !!(await one(`select 1 x from realtime.messages where topic = $1 and event = 'chat' and payload ->> 'chat_id' = $2`, [`chat-inbox:${C.chidi}`, dm])));
  await send(C.amaka, dm, 'Are you in Physics?');
  await send(C.amaka, dm, 'It’s about the lab');
  ok('until it’s accepted, three messages at most', await fails(() => send(C.amaka, dm, 'Hello?'), 'wait_for_accept'));
  ok('opening it again finds the same chat', (await call(C.amaka, `select start_dm('${C.chidi}') as r`)).id === dm);
  await send(C.chidi, dm, 'Yes, what’s up?');
  ok('replying accepts the request', (await chidiIn()).request === false && !!(await send(C.amaka, dm, 'Great')));
  await as(C.dayo, () => one(`select set_chat_privacy(p_requests_from => 'nobody')`));
  ok('someone who takes no requests can’t be messaged by strangers', await as(C.gift, () => fails(() => one(`select start_dm('${C.dayo}')`), 'requests_closed')));
  await as(C.dayo, () => one(`select set_chat_privacy(p_requests_from => 'verified')`));
  ok('…or only by verified students and staff', (await as(C.gift, () => fails(() => one(`select start_dm('${C.dayo}')`), 'requests_closed'))) && !!(await call(C.bola, `select start_dm('${C.dayo}') as r`)).id);

  const ikeDm = (await call(C.amaka, `select start_dm('${C.ike}') as r`)).id;
  await send(C.amaka, ikeDm, 'Hey Ike');
  await as(C.ike, () => one(`select set_block('${C.amaka}', true)`));
  ok('someone you blocked can’t message you', await fails(() => send(C.amaka, ikeDm, 'Hello?'), 'blocked'));
  ok('…or open a chat with you', await as(C.amaka, () => fails(() => one(`select start_dm('${C.ike}')`), 'blocked')));
  ok('…or add you to a group', (await call(C.amaka, `select add_members('${group}', '${arr([C.ike])}') as r`)).skipped.includes(C.ike));
  ok('…or send you typing', !(await allowed(C.amaka, `chat:${ikeDm}`, 'broadcast', true)));
  ok('…and you can’t message them while they’re blocked', await fails(() => send(C.ike, ikeDm, 'x'), 'blocked'));
  await as(C.ike, () => one(`select set_block('${C.amaka}', false)`));
  ok('unblocking lets messages through again', !!(await send(C.amaka, ikeDm, 'Hello again')));
  await as(C.chidi, () => one(`select set_chat_privacy(p_add_to_groups => 'contacts')`));
  ok('people who only let contacts add them are skipped by others', (await call(C.bola, `select add_members('${group}', '${arr([C.chidi])}') as r`)).skipped.includes(C.chidi));
  ok('…but not by someone they chat with', (await call(C.amaka, `select add_members('${group}', '${arr([C.chidi])}') as r`)).added.includes(C.chidi));

  // ── Rate limits ──────────────────────────────────────────────────────────────────────────────
  console.log('\nChats · rate limits');
  const notes = (await call(C.rate, `select create_group('Notes to self') as r`)).chat.id;
  await as(C.rate, () => exec(`select send_message('${notes}', gen_random_uuid(), 'text', 'note ' || g) from generate_series(1, 30) g`));
  ok('30 messages a minute go through', Number((await one(`select count(*) c from messages where chat_id = $1 and kind = 'text'`, [notes])).c) === 30);
  ok('the next is refused: slow down', await fails(() => send(C.rate, notes, 'one more'), 'slow_down'));
  await as(C.rate, () => exec(`select create_group('Group ' || g) from generate_series(2, 10) g`));
  ok('ten new groups a day, then slow down', await as(C.rate, () => fails(() => one(`select create_group('Eleven')`), 'slow_down')));
  const retry = randomUUID();
  const sent1 = await send(C.amaka, group, 'Sent once', { id: retry });
  const sent2 = await send(C.amaka, group, 'Sent once', { id: retry });
  ok('a resend with the same id doesn’t send twice', sent1.id === sent2.id && Number((await one(`select count(*) c from messages where id = $1`, [retry])).c) === 1);
  ok('…and nobody can reuse someone else’s message id', await fails(() => send(C.bola, group, 'mine', { id: retry }), 'id_taken'));

  // ── Edits and deletes ────────────────────────────────────────────────────────────────────────
  console.log('\nChats · edits and deletes');
  const exam = await send(C.bola, cs300, 'Exam is on Monday');
  ok('you can edit your own message', !!(await call(C.bola, `select edit_message('${exam.id}', 'Exam is on Tuesday') as r`)).edited_at && (await bodies(C.amaka, cs300)).includes('Exam is on Tuesday'));
  ok('…not someone else’s', await as(C.amaka, () => fails(() => one(`select edit_message('${exam.id}', 'hacked')`), 'not_your_message')));
  await exec(`update messages set created_at = now() - interval '20 minutes' where id = '${exam.id}'`);
  ok('…and only for 15 minutes', await as(C.bola, () => fails(() => one(`select edit_message('${exam.id}', 'again')`), 'too_late')));
  const oops = await send(C.amaka, cs300, 'Wrong group, sorry');
  await as(C.bola, () => one(`select react('${oops.id}', '😂')`));
  ok('members can’t delete other people’s messages', await as(C.bola, () => fails(() => one(`select delete_message('${oops.id}')`), 'not_your_message')));
  await as(C.amaka, () => one(`select delete_message('${oops.id}')`));
  const tomb = await as(C.bola, () => one(`select body, payload, deleted_at from messages where id = $1`, [oops.id]));
  ok('delete for everyone leaves a tombstone, nothing else', tomb.body === null && tomb.payload === null && !!tomb.deleted_at
    && Number((await one(`select count(*) c from message_reactions where message_id = $1`, [oops.id])).c) === 0);
  await exec(`update messages set created_at = now() - interval '2 hours' where id = '${exam.id}'`);
  ok('your own messages, within an hour', await as(C.bola, () => fails(() => one(`select delete_message('${exam.id}')`), 'too_late')));
  ok('admins and moderators delete anyone’s (moderation)', !!(await call(C.femi, `select delete_message('${exam.id}') as r`)).deleted_at);
  const mine = await send(C.amaka, cs300, 'Only Bola hides this');
  await as(C.bola, () => one(`select hide_message('${mine.id}')`));
  ok('delete for me hides it only for you', !(await bodies(C.bola, cs300)).includes('Only Bola hides this') && (await bodies(C.amaka, cs300)).includes('Only Bola hides this'));
  await as(C.bola, () => one(`select hide_message('${mine.id}', false)`));
  ok('…and undo brings it back', (await bodies(C.bola, cs300)).includes('Only Bola hides this'));

  // ── Reactions, polls, pins ───────────────────────────────────────────────────────────────────
  console.log('\nChats · reactions, polls and pins');
  const pic = await send(C.amaka, group, 'React to me');
  await as(C.bola, () => one(`select react('${pic.id}', '🔥')`));
  await as(C.bola, () => one(`select react('${pic.id}', '❤️')`));
  const reacts = await one(`select count(*) c, max(emoji) e from message_reactions where message_id = $1`, [pic.id]);
  ok('one reaction each; a new one replaces it', Number(reacts.c) === 1 && reacts.e === '❤️');
  await as(C.bola, () => one(`select react('${pic.id}', null)`));
  ok('…and none takes it away', Number((await one(`select count(*) c from message_reactions where message_id = $1`, [pic.id])).c) === 0);
  ok('reactions are emoji', await as(C.bola, () => fails(() => one(`select react('${pic.id}', 'lol')`), 'bad_emoji')));
  const poll = await send(C.amaka, group, null, { kind: 'poll', payload: { poll: { question: 'Meet when?', options: [{ id: 'a', text: 'Mon', votes: ['x'] }, { id: 'b', text: 'Tue' }], multi: false } } });
  ok('votes never travel inside a poll', !JSON.stringify(poll.payload).includes('votes') && poll.payload.poll.options.length === 2);
  ok('one option in a single-choice poll', await as(C.bola, () => fails(() => one(`select vote_poll('${poll.id}', '{a,b}')`), 'one_option_only')));
  await as(C.bola, () => one(`select vote_poll('${poll.id}', '{b}')`));
  const voted = (await call(C.amaka, `select chat_history('${group}', null, null, 5) as r`)).find((m) => m.id === poll.id);
  ok('a vote counts, for real options only', voted?.votes?.b?.includes(C.bola) && (await as(C.bola, () => fails(() => one(`select vote_poll('${poll.id}', '{z}')`), 'bad_option'))));
  ok('a poll needs a question and two options', await fails(() => send(C.amaka, group, null, { kind: 'poll', payload: { poll: { question: 'Only one?', options: [{ id: 'a', text: 'Yes' }] } } }), 'bad_poll'));
  ok('in a group only admins pin (unless members may edit its info)', await as(C.bola, () => fails(() => one(`select pin_message('${group}', '${pic.id}')`), 'admins_only')));
  await as(C.amaka, () => one(`select pin_message('${group}', '${pic.id}')`));
  ok('admins pin for everyone', (await one(`select pinned_message_id from chats where id = $1`, [group])).pinned_message_id === pic.id);
  ok('either person pins in a direct chat', !!(await as(C.chidi, () => one(`select pin_message('${dm}', null) as r`))));

  // ── Read state ───────────────────────────────────────────────────────────────────────────────
  console.log('\nChats · read state and presence');
  const inbox = async (who) => (await call(who, `select my_chats() as r`)).chats;
  ok('the inbox counts what others sent since you last read', ((await inbox(C.bola)).find((c) => c.id === group)?.unread ?? 0) >= 1);
  await as(C.bola, () => one(`select mark_read('${group}', false)`));
  ok('reading clears it', (await inbox(C.bola)).find((c) => c.id === group)?.unread === 0);
  const listed = await inbox(C.bola);
  ok('the list says who made a group (never for direct chats)', listed.find((c) => c.id === group)?.created_by === C.amaka
    && listed.filter((c) => c.kind === 'dm').every((c) => c.created_by == null));
  const at = (await call(C.bola, `select my_chats() as r`)).at;
  await send(C.amaka, group, 'New since then');
  const delta = (await call(C.bola, `select my_chats($1) as r`, [at])).chats;
  ok('…and can fetch only what changed since its last look', delta.some((c) => c.id === group) && !delta.some((c) => c.id === csDept));
  const page1 = await call(C.amaka, `select chat_history('${group}', null, null, 2) as r`);
  const page2 = await call(C.amaka, `select chat_history($1, $2, $3, 2) as r`, [group, page1[1].created_at, page1[1].id]);
  ok('history pages back from a cursor, newest first', page1.length === 2 && page2.length === 2
    && Date.parse(page2[0].created_at) <= Date.parse(page1[1].created_at) && !page2.some((m) => page1.some((p) => p.id === m.id)));
  await as(C.chidi, () => one(`select mark_read('${dm}', false)`));
  ok('read receipts show in a direct chat', !!(await call(C.amaka, `select chat_receipts('${dm}') as r`))[0]?.read_at);
  await as(C.chidi, () => one(`select set_chat_privacy(p_read_receipts => false)`));
  const receipt = (await call(C.amaka, `select chat_receipts('${dm}') as r`))[0];
  ok('…not when they’ve turned read receipts off (delivered still shows)', !receipt?.read_at && !!receipt?.delivered_at);
  await as(C.chidi, () => one(`select set_chat_privacy(p_read_receipts => true)`));
  await as(C.chidi, () => one(`select chat_heartbeat()`));
  ok('people you chat with see you online', (await call(C.amaka, `select chat_presence('${arr([C.chidi])}') as r`))[0]?.online === true);
  ok('strangers don’t', (await call(C.gift, `select chat_presence('${arr([C.chidi])}') as r`)).length === 0);
  await as(C.chidi, () => one(`select set_chat_privacy(p_last_seen => 'nobody', p_online => 'same')`));
  const hidden = (await call(C.amaka, `select chat_presence('${arr([C.chidi])}') as r`))[0];
  ok('…and nobody does once you hide it', !!hidden && !('online' in hidden) && !('last_seen_at' in hidden));
  await as(C.chidi, () => one(`select set_chat_privacy(p_last_seen => 'everyone', p_online => 'everyone')`));

  // ── Alerts ───────────────────────────────────────────────────────────────────────────────────
  console.log('\nChats · alerts');
  await send(C.chidi, dm, 'My pickup code is 2041 and the seal is ABC-123, room 4821');
  const a1 = (await alerts(C.amaka, dm)).at(-1);
  ok('a direct message alerts the other person (chats)', a1?.category === 'chats' && a1.title.startsWith('Chidi'));
  ok('…with no codes in the preview', !!a1 && !/2041|ABC-123|4821/.test(a1.body), a1?.body);
  const count = async () => (await alerts(C.amaka, dm)).length;
  const base = await count();
  await as(C.amaka, () => one(`select set_chat_prefs('${dm}', p_muted => true)`));
  await send(C.chidi, dm, 'Muted?');
  ok('a muted chat doesn’t alert', (await count()) === base);
  await as(C.amaka, () => one(`select set_chat_prefs('${dm}', p_muted => false)`));
  await as(C.amaka, () => one(`select mark_read('${dm}', true)`));
  await send(C.chidi, dm, 'You there?');
  ok('…nor one open on your screen', (await count()) === base);
  await as(C.amaka, () => one(`select mark_read('${dm}', false)`));
  await send(C.chidi, dm, 'Now?');
  ok('…until you leave it', (await count()) === base + 1);
  await as(C.amaka, () => one(`select mark_read('${dm}', false)`));
  ok('reading the chat marks its alerts read, so their pushes are skipped', (await alerts(C.amaka, dm)).every((a) => a.read_at));
  const groupAlerts = async () => (await alerts(C.bola, group)).length;
  await as(C.bola, () => one(`select mark_read('${group}', false)`));
  const gBase = await groupAlerts();
  await send(C.amaka, group, 'one');
  await send(C.amaka, group, 'two');
  ok('a group alerts once per unread streak', (await groupAlerts()) === gBase + 1);
  await send(C.amaka, group, 'hey Bola', { mentions: [C.bola] });
  ok('…and when you’re mentioned', (await groupAlerts()) === gBase + 2);
  await as(C.bola, () => one(`select mark_read('${group}', false)`));
  await send(C.amaka, group, 'three');
  ok('…and again once you’ve read it', (await groupAlerts()) === gBase + 3);
  const req = (await call(C.femi, `select start_dm('${C.amaka}') as r`)).id;
  await send(C.femi, req, 'Hi, I’m the class rep');
  await send(C.femi, req, 'About the trip');
  const reqAlerts = await alerts(C.amaka, req);
  ok('a message request alerts once, without the message', reqAlerts.length === 1 && !reqAlerts[0].body.includes('class rep'));
  await as(C.amaka, () => one(`select mark_read('${cs300}', false)`));
  await exec(`update chats set member_count = 1000 where id = '${cs300}'`);
  const big = await send(C.femi, cs300, 'Big news for everyone');
  ok('a big chat’s alerts are queued', !!(await one(`select 1 x from chat_alert_jobs where message_id = $1 and status = 'queued'`, [big.id])));
  await exec(`select expand_chat_alerts()`);
  ok('…and sent by the scheduled job', (await one(`select status from chat_alert_jobs where message_id = $1`, [big.id])).status === 'done'
    && (await alerts(C.amaka, cs300)).some((a) => a.body.includes('Big news')));
  await exec(`update chats c set member_count = (select count(*) from chat_members m where m.chat_id = c.id and m.left_at is null) where id = '${cs300}'`);

  // ── Live channels ────────────────────────────────────────────────────────────────────────────
  console.log('\nChats · live channels');
  ok('members may listen on their chat’s channel', await allowed(C.bola, `chat:${group}`, 'broadcast', false));
  ok('strangers may not', !(await allowed(C.gift, `chat:${group}`, 'broadcast', false)));
  ok('members may send typing and presence there', (await allowed(C.bola, `chat:${group}`, 'broadcast', true)) && (await allowed(C.bola, `chat:${group}`, 'presence', true)));
  ok('your inbox channel is yours alone, and only the server sends on it',
    (await allowed(C.bola, `chat-inbox:${C.bola}`, 'broadcast', false)) && !(await allowed(C.amaka, `chat-inbox:${C.bola}`, 'broadcast', false)) && !(await allowed(C.bola, `chat-inbox:${C.bola}`, 'broadcast', true)));
  ok('other channels aren’t the chat rules’ to allow', !(await allowed(C.bola, 'orders:anything', 'broadcast', false)));
  const three = (await call(C.bola, `select chat_history('${group}', null, null, 1) as r`))[0];
  const live = await one(`select payload from realtime.messages where topic = $1 and event = 'message' and payload ->> 'id' = $2`, [`chat:${group}`, three.id]);
  ok('a new message goes out live on its chat’s channel', live?.payload?.body === 'three');
  const listen = (who, topic) => as(who, async () => {
    await exec(`select set_config('realtime.topic', '${topic}', false)`);
    try {
      return (await rows(`select 1 from realtime.messages limit 1`)).length;
    } finally {
      await exec(`select set_config('realtime.topic', '', false)`);
    }
  });
  ok('the rules sit on realtime.messages (Realtime Authorization)', (await listen(C.bola, `chat:${group}`)) === 1 && (await listen(C.gift, `chat:${group}`)) === 0);

  // ── Files ────────────────────────────────────────────────────────────────────────────────────
  console.log('\nChats · photos, files and voice notes');
  const path = `rsu/${C.amaka}/${randomUUID()}.jpg`;
  const upload = (who, name) => as(who, () => exec(`insert into storage.objects (bucket_id, name, owner_id) values ('chats', '${name}', '${who}')`));
  await upload(C.amaka, path);
  ok('you upload into your own folder of the chats bucket', !!(await one(`select 1 x from storage.objects where bucket_id = 'chats' and name = $1`, [path])));
  ok('…not into someone else’s', await fails(() => upload(C.bola, `rsu/${C.amaka}/${randomUUID()}.jpg`)));
  const photo = await send(C.amaka, group, 'Look', { kind: 'image', payload: { attachments: [{ ref: `chats/${path}`, kind: 'image', mime: 'image/jpeg', bytes: 1000 }] } });
  ok('a photo message carries its file', photo.payload.attachments[0].ref === `chats/${path}` && !!(await one(`select 1 x from message_attachments where message_id = $1 and path = $2`, [photo.id, path])));
  const reads = (who, name) => as(who, async () => (await rows(`select 1 from storage.objects where bucket_id = 'chats' and name = $1`, [name])).length === 1);
  ok('the chat’s members can read it', await reads(C.bola, path));
  ok('nobody else can', !(await reads(C.gift, path)));
  ok('a photo message needs a photo', await fails(() => send(C.amaka, group, 'where?', { kind: 'image' }), 'attachment_required'));
  ok('nobody can attach someone else’s file', await fails(() => send(C.ike, ikeDm, 'mine now', { kind: 'image', payload: { attachments: [{ ref: `chats/${path}`, kind: 'image' }] } }), 'attachment_not_yours'));
  await as(C.amaka, () => one(`select delete_message('${photo.id}')`));
  ok('deleting the message for everyone takes the file away', !(await reads(C.bola, path)) && (await reads(C.amaka, path)));
  const voice = `rsu/${C.bola}/${randomUUID()}.m4a`;
  await upload(C.bola, voice);
  const note = await send(C.bola, group, null, { kind: 'voice', payload: { duration: '0:07', attachments: [{ ref: `chats/${voice}`, kind: 'voice', mime: 'audio/mp4', duration_ms: 7000 }] } });
  ok('voice notes carry their recording', note.payload.duration === '0:07' && note.payload.attachments[0].duration_ms === 7000);
  ok('forwarding a file you can read works', !!(await send(C.bola, cs300, null, { kind: 'voice', payload: { attachments: [{ ref: `chats/${voice}`, kind: 'voice' }] } })) && (await reads(C.dayo, voice)));
  const bucket = await one(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'chats'`);
  ok('the chats bucket is private, 100 MB, photos, documents and audio', bucket.public === false && Number(bucket.file_size_limit) === 104857600
    && ['image/jpeg', 'application/pdf', 'audio/mp4'].every((t) => bucket.allowed_mime_types.includes(t)));

  // ── Reports ──────────────────────────────────────────────────────────────────────────────────
  console.log('\nChats · reports, leaving and communities');
  const scam = await send(C.chidi, dm, 'Send me 5000 naira or else');
  const reportId = await call(C.amaka, `select report_message('${scam.id}', 'Scam or fraud') as r`);
  const report = await one(`select target_type, snapshot from reports where id = $1`, [reportId]);
  ok('reporting a message keeps what was said, for the team', report.target_type === 'message' && report.snapshot.message.body === 'Send me 5000 naira or else' && report.snapshot.context.length > 0);
  await as(C.chidi, () => one(`select delete_message('${scam.id}')`));
  ok('…even after the sender deletes it', (await one(`select snapshot from reports where id = $1`, [reportId])).snapshot.message.body.includes('5000'));
  ok('you can only report messages you can read', await as(C.bola, () => fails(() => one(`select report_message('${scam.id}', 'Spam')`), 'message_not_found')));
  await as(C.amaka, () => exec(`insert into reports (campus_id, reporter_id, target_type, target_id, reason, snapshot) values ('rsu', '${C.amaka}', 'person', '${C.chidi}', 'Spam', '{"message": {"body": "made up"}}')`));
  ok('nobody can file a made-up snapshot', (await one(`select snapshot from reports where reporter_id = $1 and reason = 'Spam' order by created_at desc limit 1`, [C.amaka])).snapshot === null);
  ok('reporting a person from a chat brings their last messages', (await one(`select snapshot from reports where id = $1`, [await call(C.amaka, `select report_person('${C.chidi}', 'Harassment', null, '${dm}') as r`)])).snapshot.context.every((m) => m.sender_id === C.chidi));

  const tiny = (await call(C.femi, `select create_group('Tiny', '${arr([C.hana])}') as r`)).chat.id;
  await as(C.femi, () => one(`select leave_chat('${tiny}')`));
  ok('the last admin leaving hands the group over', (await member(tiny, C.hana))?.role === 'admin' && (await member(tiny, C.femi))?.left_reason === 'left');
  ok('a community’s channel goes with the community', await as(C.amaka, () => fails(() => one(`select leave_chat('${hostel.announcements}')`), 'leave_the_community')));
  ok('direct chats can’t be left (delete them instead)', await as(C.amaka, () => fails(() => one(`select leave_chat('${dm}')`), 'not_a_group')));
  const [clubId, newsId, generalId] = [randomUUID(), randomUUID(), randomUUID()];
  const club = await call(C.bola, `select create_community('Chess Club', 'Interest', '♟️', null, $1, $2, $3) as r`, [clubId, newsId, generalId]);
  ok('a community can take the ids the app chose (so it shows at once)', club.id === clubId && club.announcements === newsId && club.general === generalId);
  ok('…sending it again returns the same community', (await call(C.bola, `select create_community('Chess Club', 'Interest', '♟️', null, $1, $2, $3) as r`, [clubId, newsId, generalId])).general === generalId);
  ok('…named as the app names them', (await one(`select string_agg(title, ' | ' order by kind desc) t from chats where community_id = $1`, [clubId])).t === 'Announcements | Chess Club · General');
  await as(C.amaka, () => one(`select join_community('${club.id}')`));
  ok('joining a community brings its announcements', (await member(club.announcements, C.amaka))?.role === 'member');
  ok('…and its groups are open to members', (await call(C.amaka, `select join_group('${club.general}') as r`)).status === 'joined');
  ok('the directory lists communities with their groups', (await call(C.amaka, `select community_directory() as r`)).some((x) => x.id === club.id && x.member && x.groups.length === 2));
  await as(C.amaka, () => one(`select leave_community('${club.id}')`));
  ok('leaving a community leaves its chats', (await member(club.general, C.amaka))?.left_reason === 'left' && (await member(club.announcements, C.amaka))?.left_reason === 'left');
}
