// Feed and Trends checks (migrations 20261207200001–3): posting, likes, polls, comments, follows,
// hashtags and trending, stories, Trends views, reports and the review queue, who sees what
// (campus, blocks, review), and the ranked feeds. Called from run.mjs with its helpers.
//
// Everything happens on sample campuses of its own (sample-f, sample-g, and sample-r for the
// ranking fixtures), so the other checks' posts never get in the way.

export async function feedChecks({ exec, one, rows, as, fails, ok }) {
  const F = {
    ama: '00000000-0000-0000-0000-000000000090',   // student, Computer Science 300L
    bola: '00000000-0000-0000-0000-000000000091',  // student, Computer Science 300L
    chidi: '00000000-0000-0000-0000-000000000092', // student, Physics 200L
    dami: '00000000-0000-0000-0000-000000000093',  // student (Ama blocks them)
    ese: '00000000-0000-0000-0000-000000000094',   // lecturer, Computer Science
    team: '00000000-0000-0000-0000-000000000095',  // Campus Hub team (ops)
    far: '00000000-0000-0000-0000-000000000096',   // student at another campus
    gozie: '00000000-0000-0000-0000-000000000097', // suspended student
    ife: '00000000-0000-0000-0000-000000000098',   // student
    jide: '00000000-0000-0000-0000-000000000099',  // student
    kemi: '00000000-0000-0000-0000-00000000009a',  // student
    lami: '00000000-0000-0000-0000-00000000009b',  // runner, not a student
    mo: '00000000-0000-0000-0000-00000000009c',    // ranking: posts a lot
    nk: '00000000-0000-0000-0000-00000000009d',    // ranking: the reader
    obi: '00000000-0000-0000-0000-00000000009e',   // ranking: Nk follows them, same department
    pat: '00000000-0000-0000-0000-00000000009f',   // ranking: a stranger
  };
  const FAC = '10000000-0000-0000-0000-000000000090';
  const FAC_R = '10000000-0000-0000-0000-000000000091';
  const CS = '20000000-0000-0000-0000-000000000090';
  const PHY = '20000000-0000-0000-0000-000000000091';
  const CS_R = '20000000-0000-0000-0000-000000000092';
  const PHY_R = '20000000-0000-0000-0000-000000000093';

  await exec(`
    insert into campuses (id, name, short_name, city, status) values
      ('sample-f', 'Sample University F', 'SAMPLE F', 'Port Harcourt', 'pilot'),
      ('sample-g', 'Sample University G', 'SAMPLE G', 'Port Harcourt', 'pilot'),
      ('sample-r', 'Sample University R', 'SAMPLE R', 'Port Harcourt', 'pilot');
    insert into faculties (id, campus_id, name) values ('${FAC}', 'sample-f', 'Faculty of Science'), ('${FAC_R}', 'sample-r', 'Faculty of Science');
    insert into departments (id, campus_id, faculty_id, name) values
      ('${CS}', 'sample-f', '${FAC}', 'Computer Science'), ('${PHY}', 'sample-f', '${FAC}', 'Physics'),
      ('${CS_R}', 'sample-r', '${FAC_R}', 'Computer Science'), ('${PHY_R}', 'sample-r', '${FAC_R}', 'Physics');
  `);
  const campusOf = (name) => (name === 'far' ? 'sample-g' : ['mo', 'nk', 'obi', 'pat'].includes(name) ? 'sample-r' : 'sample-f');
  let n = 0;
  for (const [name, id] of Object.entries(F)) {
    const first = name[0].toUpperCase() + name.slice(1);
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+23481900000${String(n++).padStart(2, '0')}', '{"campus_id":"${campusOf(name)}","first_name":"${first}","last_name":"Test"}')`);
  }
  await exec(`
    insert into user_roles (user_id, campus_id, role) values
      ('${F.ama}', 'sample-f', 'student'), ('${F.bola}', 'sample-f', 'student'), ('${F.chidi}', 'sample-f', 'student'),
      ('${F.dami}', 'sample-f', 'student'), ('${F.ese}', 'sample-f', 'staff'), ('${F.team}', 'sample-f', 'ops'),
      ('${F.far}', 'sample-g', 'student'), ('${F.gozie}', 'sample-f', 'student'), ('${F.ife}', 'sample-f', 'student'),
      ('${F.jide}', 'sample-f', 'student'), ('${F.kemi}', 'sample-f', 'student'), ('${F.lami}', 'sample-f', 'runner'),
      ('${F.mo}', 'sample-r', 'student'), ('${F.nk}', 'sample-r', 'student'), ('${F.obi}', 'sample-r', 'student'),
      ('${F.pat}', 'sample-r', 'student');
    insert into student_records (user_id, campus_id, matric_no, level, programme, faculty_id, department_id, verified_at) values
      ('${F.ama}', 'sample-f', 'F/001', '300L', 'undergraduate', '${FAC}', '${CS}', now()),
      ('${F.bola}', 'sample-f', 'F/002', '300L', 'undergraduate', '${FAC}', '${CS}', now()),
      ('${F.chidi}', 'sample-f', 'F/003', '200L', 'undergraduate', '${FAC}', '${PHY}', now()),
      ('${F.nk}', 'sample-r', 'R/001', '300L', 'undergraduate', '${FAC_R}', '${CS_R}', now()),
      ('${F.obi}', 'sample-r', 'R/002', '200L', 'undergraduate', '${FAC_R}', '${CS_R}', now()),
      ('${F.pat}', 'sample-r', 'R/003', '100L', 'undergraduate', '${FAC_R}', '${PHY_R}', now()),
      ('${F.mo}', 'sample-r', 'R/004', '100L', 'undergraduate', '${FAC_R}', '${PHY_R}', now());
    insert into staff_records (user_id, campus_id, staff_no, title, position, department_id, teaches, verified_at) values
      ('${F.ese}', 'sample-f', 'SF/001', 'Dr.', 'Lecturer', '${CS}', true, now());
    insert into account_suspensions (user_id, reason) values ('${F.gozie}', 'Repeated spam posts in the feed');
    update profiles set handle = 'bola_t' where id = '${F.bola}';
    update profiles set handle = 'chidi_c' where id = '${F.chidi}';
    insert into storage.objects (bucket_id, name, owner_id) values
      ('posts', 'sample-f/${F.ama}/a1.jpg', '${F.ama}'), ('posts', 'sample-f/${F.ama}/a2.jpg', '${F.ama}'),
      ('posts', 'sample-f/${F.bola}/b1.jpg', '${F.bola}'), ('posts', 'sample-f/${F.dami}/d1.jpg', '${F.dami}');
  `);

  /** A function's jsonb result, parsed. */
  const json = async (who, sql) => JSON.parse((await as(who, () => one(`select (${sql})::text as j`))).j);
  const id = async (who, sql) => (await as(who, () => one(`select ${sql} as id`))).id;
  const count = async (sql, params = []) => Number((await one(`select count(*) as c from (${sql}) x`, params)).c);
  const sees = async (who, postId) => (await as(who, () => rows(`select 1 from posts where id = '${postId}'`))).length === 1;
  const latest = async (who) => (await json(who, `feed_list('latest', null, 50)`)).items.map((p) => p.id);
  const setting = (key, value) => exec(`update feed_settings set value = ${value} where key = '${key}'`);

  // ── Reading text ──
  console.log('\nFeed · hashtags and mentions in text');
  const tagsIn = async (text) => (await rows(`select tag from hashtags_in($1)`, [text])).map((r) => r.tag).join(',');
  ok('#tags: words, not numbers, not inside words or links', (await tagsIn('Go #Team! #1 a#b http://x.com/#frag #team #Study_Hall')) === 'study_hall,team');
  const handles = async (text) => (await one(`select handles_in($1) h`, [text])).h.slice().sort().join(',');
  ok('@mentions: handles, not email addresses', (await handles('Hi @bola_t and @Chidi_C. Mail ama@school.edu')) === 'bola_t,chidi_c');

  // ── Posting ──
  console.log('\nFeed · posting');
  const p1 = await id(F.ama, `create_post('First week back! #RSUFresh #rsufresh @bola_t')`);
  ok('a verified student posts', !!p1);
  ok('…its hashtags are recorded once, lowercase', (await rows(`select tag from hashtag_uses where post_id = $1`, [p1])).map((r) => r.tag).join() === 'rsufresh');
  ok('…and the person mentioned hears about it', (await count(`select 1 from notifications where user_id = $1 and category = 'social' and title = 'Ama Test mentioned you'`, [F.bola])) === 1);
  ok('a lecturer posts too', !!(await id(F.ese, `create_post('Office hours moved to 2pm')`)));
  ok('a runner who isn’t a student or staff cannot post', await as(F.lami, () => fails(() => one(`select create_post('hello')`), 'verified_students_and_staff_only')));
  ok('a suspended account cannot post', await as(F.gozie, () => fails(() => one(`select create_post('hello')`), 'suspended')));
  ok('a guest cannot post', await as(null, () => fails(() => one(`select create_post('hello')`))));
  ok('nobody writes posts directly', await as(F.ama, () => fails(() => exec(`insert into posts (campus_id, author_id, body) values ('sample-f', '${F.ama}', 'sneaky')`))));
  ok('nobody edits a post directly (counts, promotion, dates)', await as(F.ama, () => fails(() => exec(`update posts set likes_count = 999, promoted = true where id = '${p1}'`))));
  ok('a student cannot post an official announcement', await as(F.ama, () => fails(() => one(`select create_post('Exams are cancelled', p_announcement => true)`), 'admins_only')));
  ok('an empty post is refused', await as(F.ama, () => fails(() => one(`select create_post('   ')`), 'empty_post')));
  const photo = await id(F.ama, `create_post('Library at night', '{"kind":"photo","photos":["posts/sample-f/${F.ama}/a1.jpg"]}')`);
  ok('a post with your own uploaded photo', (await one(`select media->>'kind' k from posts where id = $1`, [photo])).k === 'photo');
  const gallery = await id(F.ama, `create_post('', '{"kind":"photo","photos":["posts/sample-f/${F.ama}/a1.jpg","posts/sample-f/${F.ama}/a2.jpg"]}')`);
  ok('…two photos make a gallery', (await one(`select media->>'kind' k from posts where id = $1`, [gallery])).k === 'gallery');
  ok('someone else’s photo is refused', await as(F.ama, () => fails(() => one(`select create_post('', '{"kind":"photo","photos":["posts/sample-f/${F.bola}/b1.jpg"]}')`), 'photo_not_yours')));
  ok('a photo that was never uploaded is refused', await as(F.ama, () => fails(() => one(`select create_post('', '{"kind":"photo","photos":["posts/sample-f/${F.ama}/nope.jpg"]}')`), 'photo_not_yours')));
  ok('a video needs one of your published Trends clips', await as(F.ama, () => fails(() => one(`select create_post('', '{"kind":"video","clipId":"${p1}"}')`), 'video_needs_clip')));
  ok('a poll needs 2 to 4 options', await as(F.ama, () => fails(() => one(`select create_post('Best spot?', p_poll => '{"options":["Library"]}')`), 'bad_poll')));
  const poll = await id(F.ama, `create_post('Best study spot?', p_poll => '{"question":"Best study spot?","options":["Library","Hostel","Faculty"]}')`);
  ok('a poll is open for a day', (await one(`select (poll->>'ends_at')::timestamptz - now() between interval '23 hours 58 minutes' and interval '1 day 1 minute' as ok from posts where id = $1`, [poll])).ok === true);
  await setting('limit_posts_hour', 0);
  ok('posting has a rate limit', await as(F.ama, () => fails(() => one(`select create_post('one more')`), 'rate_limited')));
  await setting('limit_posts_hour', 10);

  // ── Polls ──
  console.log('\nFeed · polls');
  const v1 = await json(F.bola, `vote_post_poll('${poll}', 1)`);
  ok('a vote counts', v1.total === 1 && v1.mine === 1 && v1.options[1].votes === 1, JSON.stringify(v1));
  const v2 = await json(F.bola, `vote_post_poll('${poll}', 0)`);
  ok('one vote per poll per person: a second vote changes nothing', v2.total === 1 && v2.mine === 1 && v2.options[0].votes === 0, JSON.stringify(v2));
  ok('votes are only cast through vote_post_poll', await as(F.chidi, () => fails(() => exec(`insert into post_poll_votes (post_id, user_id, option_idx) values ('${poll}', '${F.chidi}', 2)`))));
  ok('nobody removes someone else’s vote', await as(F.chidi, () => fails(() => exec(`delete from post_poll_votes where post_id = '${poll}'`))));
  ok('an option that isn’t there is refused', await as(F.chidi, () => fails(() => one(`select vote_post_poll('${poll}', 7)`), 'bad_option')));
  await exec(`update posts set poll = jsonb_set(poll, '{ends_at}', to_jsonb(now() - interval '1 minute')) where id = '${poll}'`);
  ok('a closed poll takes no votes', await as(F.chidi, () => fails(() => one(`select vote_post_poll('${poll}', 0)`), 'poll_closed')));
  const closed = await json(F.chidi, `post_get('${poll}')`);
  ok('…and shows its results as closed', closed.poll.closed === true && closed.poll.total === 1 && closed.poll.mine === undefined);

  // ── Likes and alerts ──
  console.log('\nFeed · likes and alerts');
  await as(F.bola, () => exec(`select set_post_like('${p1}', true); select set_post_like('${p1}', true);`));
  ok('liking twice is one like', (await one(`select likes_count from posts where id = $1`, [p1])).likes_count === 1);
  const likeAlert = `select id, title from notifications where user_id = $1 and category = 'social' and title like '%liked your post'`;
  const a1 = await rows(likeAlert, [F.ama]);
  ok('the author hears about the like', a1.length === 1 && a1[0].title === 'Bola Test liked your post', a1.map((a) => a.title).join(' | '));
  await as(F.chidi, () => exec(`select set_post_like('${p1}', true)`));
  const a2 = await rows(likeAlert, [F.ama]);
  ok('more likes gather into the same alert', a2.length === 1 && a2[0].title === 'Chidi Test and 1 other liked your post', a2.map((a) => a.title).join(' | '));
  ok('…which pushes once', (await count(`select 1 from notification_outbox where notification_id = $1`, [a2[0].id])) === 1);
  await as(F.bola, () => exec(`select set_post_like('${p1}', false)`));
  ok('unliking takes the like back', (await one(`select likes_count from posts where id = $1`, [p1])).likes_count === 1);
  ok('likes are only made through set_post_like', await as(F.dami, () => fails(() => exec(`insert into post_likes (post_id, user_id) values ('${p1}', '${F.dami}')`))));
  ok('nobody removes someone else’s like', await as(F.dami, () => fails(() => exec(`delete from post_likes where post_id = '${p1}'`))));
  ok('who liked a post stays private', (await as(F.ama, () => rows(`select * from post_likes where post_id = '${p1}'`))).length === 0);
  await exec(`update posts set likes_count = 9 where id = '${p1}'`);
  await as(F.ife, () => exec(`select set_post_like('${p1}', true); select set_post_like('${p1}', false); select set_post_like('${p1}', true);`));
  ok('reaching 10 likes is its own alert, once', (await count(`select 1 from notifications where user_id = $1 and title = 'Your post reached 10 likes'`, [F.ama])) === 1);
  await as(F.ama, () => exec(`select set_social_alerts(false)`));
  await as(F.dami, () => exec(`select set_follow('${F.ama}', true)`));
  const muted = await one(`select o.status, o.outcome from notifications n join notification_outbox o on o.notification_id = n.id where n.user_id = $1 and n.title = 'Dami Test started following you'`, [F.ama]);
  ok('with Social alerts off the inbox still gets it, but no push goes out', muted?.status === 'skipped' && muted?.outcome === 'muted', JSON.stringify(muted));
  await as(F.ama, () => exec(`select set_social_alerts(true)`));

  // ── Comments ──
  console.log('\nFeed · comments');
  const c1 = await id(F.bola, `add_comment('${p1}', null, 'Welcome back!')`);
  const r1 = await id(F.ama, `add_comment('${p1}', null, 'Thanks!', '${c1}')`);
  const r2 = await id(F.chidi, `add_comment('${p1}', null, 'Same here', '${r1}')`);
  ok('replies stay one level deep (a reply to a reply answers the first comment)', (await one(`select parent_id from comments where id = $1`, [r2])).parent_id === c1);
  ok('the post counts its comments', (await one(`select comments_count from posts where id = $1`, [p1])).comments_count === 3);
  const commented = await rows(`select title from notifications where user_id = $1 and title like '%commented on your post'`, [F.ama]);
  ok('the author hears about comments, gathered', commented.length === 1 && commented[0].title === 'Chidi Test and 1 other commented on your post', commented.map((a) => a.title).join(' | '));
  const replied = await rows(`select title from notifications where user_id = $1 and title like '%replied to your comment'`, [F.bola]);
  ok('the commenter hears about replies', replied.length === 1 && replied[0].title === 'Chidi Test and 1 other replied to your comment', replied.map((a) => a.title).join(' | '));
  const thread = await json(F.chidi, `comments_for('${p1}')`);
  ok('a thread lists each comment with its replies', thread.length === 3 && thread[0].id === c1 && thread.filter((c) => c.parent_id === c1).length === 2);
  await as(F.ama, () => exec(`select set_comment_like('${c1}', true); select set_comment_like('${c1}', true);`));
  ok('comment likes count once', (await one(`select likes_count from comments where id = $1`, [c1])).likes_count === 1);
  ok('comments are only written through add_comment', await as(F.bola, () => fails(() => exec(`insert into comments (post_id, author_id, body) values ('${p1}', '${F.bola}', 'sneaky')`))));
  await setting('limit_comments_10min', 0);
  ok('commenting has a rate limit', await as(F.bola, () => fails(() => one(`select add_comment('${p1}', null, 'again')`), 'rate_limited')));
  await setting('limit_comments_10min', 30);

  // ── Follows ──
  console.log('\nFeed · follows');
  const bolaPost = await id(F.bola, `create_post('Bola here')`);
  const chidiPost = await id(F.chidi, `create_post('Chidi here')`);
  await as(F.ama, () => exec(`select set_follow('${F.bola}', true); select set_follow('${F.bola}', true);`));
  ok('following someone on your campus', (await count(`select 1 from follows where follower_id = $1 and followee_id = $2`, [F.ama, F.bola])) === 1);
  ok('…tells them', (await count(`select 1 from notifications where user_id = $1 and title = 'Ama Test started following you'`, [F.bola])) === 1);
  ok('you cannot follow yourself', await as(F.ama, () => fails(() => one(`select set_follow('${F.ama}', true)`), 'cannot_follow_yourself')));
  ok('you cannot follow someone at another campus', await as(F.ama, () => fails(() => one(`select set_follow('${F.far}', true)`), 'not_found')));
  ok('follows are only made through set_follow', await as(F.ama, () => fails(() => exec(`insert into follows (follower_id, followee_id) values ('${F.ama}', '${F.chidi}')`))));
  const fol = (await json(F.ama, `feed_list('following', null, 50)`)).items.map((p) => p.id);
  ok('Following shows people you follow and you', fol.includes(bolaPost) && fol.includes(p1) && !fol.includes(chidiPost));

  // ── Blocks ──
  console.log('\nFeed · blocks');
  await as(F.ama, () => exec(`select set_follow('${F.dami}', true)`));
  const damiPost = await id(F.dami, `create_post('Dami here')`);
  const damiComment = await id(F.dami, `add_comment('${bolaPost}', null, 'Nice one')`);
  await exec(`insert into blocks (blocker_id, blocked_id) values ('${F.ama}', '${F.dami}')`);
  ok('blocking ends the follows, both ways', (await count(`select 1 from follows where (follower_id = $1 and followee_id = $2) or (follower_id = $2 and followee_id = $1)`, [F.ama, F.dami])) === 0);
  ok('the blocked person no longer sees your posts', !(await sees(F.dami, p1)));
  ok('…and you no longer see theirs', !(await sees(F.ama, damiPost)));
  ok('…in any feed', !(await latest(F.dami)).includes(p1) && !(await latest(F.ama)).includes(damiPost));
  ok('they cannot comment on your post or like it', await as(F.dami, () => fails(() => one(`select add_comment('${p1}', null, 'hey')`), 'not_found')) && await as(F.dami, () => fails(() => one(`select set_post_like('${p1}', true)`), 'not_found')));
  ok('their comments leave your view of other threads', !(await json(F.ama, `comments_for('${bolaPost}')`)).some((c) => c.id === damiComment) && (await json(F.chidi, `comments_for('${bolaPost}')`)).some((c) => c.id === damiComment));
  ok('a blocked person cannot follow you again', await as(F.dami, () => fails(() => one(`select set_follow('${F.ama}', true)`), 'not_found')));

  // ── Campus ──
  console.log('\nFeed · campus');
  const farPost = await id(F.far, `create_post('Hello from G')`);
  ok('a student at another campus cannot see a post', !(await sees(F.far, p1)));
  ok('…open it by link, or like it', await as(F.far, () => fails(() => one(`select post_get('${p1}')`), 'not_found')) && await as(F.far, () => fails(() => one(`select set_post_like('${p1}', true)`), 'not_found')));
  ok('every feed stays on your campus', (await latest(F.far)).join() === farPost && !(await latest(F.ama)).includes(farPost));

  // ── Stories ──
  console.log('\nFeed · stories');
  const s1 = await id(F.ama, `post_story('posts/sample-f/${F.ama}/a1.jpg', 'Library')`);
  ok('a story lasts 24 hours', (await one(`select expires_at - created_at = interval '24 hours' as ok from stories where id = $1`, [s1])).ok === true);
  ok('people on your campus see it', (await json(F.bola, `stories_for()`)).some((g) => g.author.id === F.ama && g.stories[0].id === s1));
  ok('someone else’s photo cannot be your story', await as(F.bola, () => fails(() => one(`select post_story('posts/sample-f/${F.ama}/a1.jpg')`), 'photo_not_yours')));
  ok('stories are only posted through post_story', await as(F.ama, () => fails(() => exec(`insert into stories (campus_id, author_id, photo_url) values ('sample-f', '${F.ama}', 'x')`))));
  await as(F.bola, () => exec(`select view_story('${s1}')`));
  ok('…its author sees who watched', (await as(F.ama, () => rows(`select user_id from story_views where story_id = '${s1}'`))).map((r) => r.user_id).join() === F.bola);
  await as(F.dami, () => exec(`select post_story('posts/sample-f/${F.dami}/d1.jpg')`));
  ok('a blocked person’s stories are hidden', !(await json(F.ama, `stories_for()`)).some((g) => g.author.id === F.dami));
  await exec(`update stories set created_at = now() - interval '25 hours', expires_at = now() - interval '1 hour' where id = '${s1}'`);
  ok('after 24 hours it’s gone for everyone else', !(await json(F.bola, `stories_for()`)).some((g) => g.author.id === F.ama) && (await as(F.bola, () => rows(`select 1 from stories where id = '${s1}'`))).length === 0);
  ok('…and nobody can view it any more', await as(F.chidi, () => fails(() => one(`select view_story('${s1}')`), 'not_found')));

  // ── Trending hashtags ──
  console.log('\nFeed · trending hashtags');
  const decay = async (hours) => Number((await one(`select hashtag_score(8, now() - interval '${hours} hours') s`)).s);
  ok('a hashtag’s score halves every 6 hours', Math.abs((await decay(6)) - 4) < 0.001 && Math.abs((await decay(12)) - 2) < 0.001);
  await exec(`
    insert into posts (campus_id, author_id, body, created_at) values
      ('sample-f', '${F.ife}', 'Old #OldNews one', now() - interval '24 hours'),
      ('sample-f', '${F.jide}', 'Old #OldNews two', now() - interval '24 hours'),
      ('sample-f', '${F.kemi}', 'Old #OldNews three', now() - interval '24 hours'),
      ('sample-f', '${F.ife}', 'Old #OldNews four', now() - interval '23 hours'),
      ('sample-f', '${F.ife}', 'Now #FreshTalk', now() - interval '10 minutes'),
      ('sample-f', '${F.jide}', 'Now #FreshTalk too', now() - interval '5 minutes'),
      ('sample-f', '${F.kemi}', 'Me #SoloTag', now()), ('sample-f', '${F.kemi}', 'Me #SoloTag again', now());
  `);
  const tags = await json(F.ama, `trending_hashtags(10)`);
  const at = (t) => tags.findIndex((x) => x.tag === t);
  ok('fresh tags outrank older, busier ones', at('#FreshTalk') === 0 && at('#OldNews') > 0, JSON.stringify(tags));
  ok('a tag needs two people to trend', at('#SoloTag') === -1 && at('#RSUFresh') === -1);
  ok('the same person repeating a tag counts a quarter', Number((await one(`select weight from hashtag_uses where tag = 'oldnews' and author_id = $1 order by created_at desc limit 1`, [F.ife])).weight) === 0.25);
  const fresh = async () => Number((await one(`select hashtag_score(score, score_at) s from hashtags where campus_id = 'sample-f' and tag = 'freshtalk'`)).s);
  const before = await fresh();
  await exec(`update posts set hidden_at = now() where body = 'Now #FreshTalk too'`);
  ok('a post taken down stops pushing its tag', (await fresh()) < before - 0.9, `${before} → ${await fresh()}`);
  ok('only your campus’s tags', (await as(F.far, () => rows(`select tag from hashtags`))).every((t) => t.tag !== 'freshtalk'));

  // ── Trends: views and completion ──
  console.log('\nTrends · views and completion');
  const K = '50000000-0000-0000-0000-000000000090';
  await exec(`insert into clips (id, campus_id, author_id, caption, video_low, video_high, topics) values ('${K}', 'sample-f', '${F.bola}', 'Jollof review #FoodFriday', 'mock/low.mp4', 'mock/high.mp4', '{food}')`);
  const clip = async () => one(`select views_count v, completions_count c, shares_count s, likes_count l from clips where id = $1`, [K]);
  await as(F.ama, () => exec(`select record_clip_view('${K}', 5000, 20000)`));
  let k = await clip();
  ok('a view counts', k.v === 1 && k.c === 0);
  await as(F.ama, () => exec(`select record_clip_view('${K}', 19000, 20000); select record_clip_view('${K}', 20000, 20000);`));
  k = await clip();
  ok('watching to the end counts one completion, not another view', k.v === 1 && k.c === 1, JSON.stringify(k));
  await as(F.bola, () => exec(`select record_clip_view('${K}', 20000, 20000)`));
  ok('the author’s own plays don’t count', (await clip()).v === 1);
  await as(F.chidi, () => exec(`select record_clip_share('${K}'); select record_clip_share('${K}');`));
  k = await clip();
  ok('a share counts once', k.s === 1 && k.v === 2, JSON.stringify(k));
  await as(F.ama, () => exec(`select set_clip_like('${K}', true)`));
  ok('clip likes count and tell the author', (await clip()).l === 1 && (await count(`select 1 from notifications where user_id = $1 and title = 'Ama Test liked your video'`, [F.bola])) === 1);
  ok('clips are only published by the video pipeline', await as(F.bola, () => fails(() => exec(`insert into clips (campus_id, author_id, video_low, video_high) values ('sample-f', '${F.bola}', 'x', 'y')`))));
  ok('a clip comment counts on the clip', !!(await id(F.ama, `add_comment(null, '${K}', 'Looks good')`)) && (await one(`select comments_count from clips where id = $1`, [K])).comments_count === 1);

  // ── Reports and the review queue ──
  console.log('\nFeed · reports and review');
  const bad = await id(F.chidi, `create_post('Buy followers cheap!!!')`);
  await as(F.ife, () => exec(`select report_content('post', '${bad}', 'Spam or scam'); select report_content('post', '${bad}', 'Spam or scam');`));
  ok('the reporter stops seeing it at once', !(await latest(F.ife)).includes(bad));
  ok('everyone else still sees it, for now', await sees(F.bola, bad));
  ok('reporting twice counts once', (await one(`select reports from moderation_queue where target_id = $1`, [bad])).reports === 1);
  ok('you cannot report your own post', await as(F.chidi, () => fails(() => one(`select report_content('post', '${bad}', 'Spam or scam')`), 'own_content')));
  await as(F.jide, () => exec(`select report_content('post', '${bad}', 'Spam or scam')`));
  await as(F.kemi, () => exec(`select report_content('post', '${bad}', 'Harassment or bullying')`));
  const q = await one(`select id, state, reports from moderation_queue where target_id = $1`, [bad]);
  ok('three people reporting hide it until the team reviews it', q.state === 'hidden' && q.reports === 3 && !(await sees(F.bola, bad)));
  ok('…except from its author, who sees it is under review', (await json(F.chidi, `post_get('${bad}')`)).under_review === true);
  ok('…and is told', (await count(`select 1 from notifications where user_id = $1 and category = 'account' and title = 'Your post is being reviewed'`, [F.chidi])) === 1);
  ok('the queue is for the campus team', (await as(F.team, () => rows(`select id from moderation_queue`))).length >= 1 && (await as(F.ama, () => rows(`select id from moderation_queue`))).length === 0);
  ok('only the campus team decides', await as(F.ama, () => fails(() => one(`select moderation_decide('${q.id}', 'clear')`), 'not_found')));
  await as(F.team, () => exec(`select moderation_decide('${q.id}', 'clear', 'Looks fine')`));
  ok('clearing it shows it again and closes the reports', (await sees(F.bola, bad)) && (await count(`select 1 from reports where target_id = $1 and status = 'dismissed'`, [bad])) === 3);
  const worse = await id(F.chidi, `create_post('You will regret this')`);
  await as(F.ife, () => exec(`select report_content('post', '${worse}', 'Violence or threats')`));
  await as(F.jide, () => exec(`select report_content('post', '${worse}', 'Violence or threats')`));
  ok('two reports of violence or threats are enough to hide it', (await one(`select state from moderation_queue where target_id = $1`, [worse])).state === 'hidden');
  const wq = (await one(`select id from moderation_queue where target_id = $1`, [worse])).id;
  await as(F.team, () => exec(`select moderation_decide('${wq}', 'remove', 'Threat')`));
  ok('removing it takes it down for good and tells its author', (await one(`select removed_at is not null r from posts where id = $1`, [worse])).r === true && (await count(`select 1 from notifications where user_id = $1 and title = 'Your post was taken down'`, [F.chidi])) === 1);
  const badComment = await id(F.dami, `add_comment('${chidiPost}', null, 'Rubbish')`);
  const commentsBefore = (await one(`select comments_count from posts where id = $1`, [chidiPost])).comments_count;
  for (const who of [F.ife, F.jide, F.kemi]) await as(who, () => exec(`select report_content('comment', '${badComment}', 'Harassment or bullying')`));
  ok('comments are reviewed the same way (and leave the count while hidden)', !(await json(F.bola, `comments_for('${chidiPost}')`)).some((c) => c.id === badComment) && (await one(`select comments_count from posts where id = $1`, [chidiPost])).comments_count === commentsBefore - 1);

  // ── Switched off ──
  console.log('\nFeed · switched off by CaChi HQ');
  await exec(`insert into feature_flags (campus_id, key, enabled) values ('sample-f', 'feed', false)`);
  ok('posting stops', await as(F.ama, () => fails(() => one(`select create_post('hello')`), 'feature_off')));
  const off = await json(F.ama, `feed_for(null, 5)`);
  ok('the feed answers empty and says why', off.off === true && off.items.length === 0);
  await exec(`delete from feature_flags where campus_id = 'sample-f' and key = 'feed'`);
  ok('students cannot change the feed’s weights', await (async () => { await as(F.ama, () => exec(`update feed_settings set value = 0 where key = 'w_following'`)); return Number((await one(`select value from feed_settings where key = 'w_following'`)).value) === 3; })());

  // ── For you: ranking on fixtures ──
  console.log('\nFeed · For you ranking');
  const P = (k) => `60000000-0000-0000-0000-0000000000${k}`;
  const [P1, P2, P3, P4, P5] = ['01', '02', '03', '04', '05'].map(P);
  await exec(`
    insert into posts (id, campus_id, author_id, body, created_at, likes_count) values
      ('${P1}', 'sample-r', '${F.obi}', 'Followed, same department', now() - interval '10 hours', 0),
      ('${P2}', 'sample-r', '${F.pat}', 'Fresh', now() - interval '1 hour', 0),
      ('${P3}', 'sample-r', '${F.pat}', 'Loved yesterday', now() - interval '30 hours', 500),
      ('${P4}', 'sample-r', '${F.pat}', 'Three days old', now() - interval '72 hours', 0),
      ('${P5}', 'sample-r', '${F.obi}', 'Older than the window', now() - interval '20 days', 0),
      ('${P('11')}', 'sample-r', '${F.mo}', 'Mo 1', now() - interval '2 hours', 0),
      ('${P('12')}', 'sample-r', '${F.mo}', 'Mo 2', now() - interval '2 hours', 0),
      ('${P('13')}', 'sample-r', '${F.mo}', 'Mo 3', now() - interval '2 hours', 0),
      ('${P('14')}', 'sample-r', '${F.mo}', 'Mo 4', now() - interval '2 hours', 0),
      ('${P('15')}', 'sample-r', '${F.mo}', 'Mo 5', now() - interval '2 hours', 0);
  `);
  await as(F.nk, () => exec(`select set_follow('${F.obi}', true)`));
  await setting('page_size', 4);
  const name = { [F.obi]: 'obi', [F.pat]: 'pat', [F.mo]: 'mo' };
  const who = (page) => page.items.map((p) => name[p.author.id]).join(',');
  const page1 = await json(F.nk, `feed_for(null, 4)`);
  ok('For you ranks by the explained score', page1.items[0]?.id === P1 && page1.items[1]?.id === P2, who(page1));
  ok('…and explains it', page1.items[0]?.reasons.following === 3 && page1.items[0]?.reasons.department === 0.8 && page1.items[0]?.reasons.recency > 2, JSON.stringify(page1.items[0]?.reasons));
  ok('one author fills at most two places on a page', who(page1) === 'obi,pat,mo,mo', who(page1));
  await exec(`update posts set likes_count = 10000 where id = '${P4}'`);
  const page2 = await json(F.nk, `feed_for('${page1.next}', 4)`);
  ok('the next page keeps the ranked order while likes move', who(page2) === 'mo,mo,pat,pat' && page2.items[2]?.id === P3 && page2.items[3]?.id === P4, who(page2));
  ok('…and the campus’s top trending post carries its rank', page2.items[2]?.trending_rank === 1);
  const page3 = await json(F.nk, `feed_for('${page2.next}', 4)`);
  ok('after the ranked posts, older ones follow by time, then the end', who(page3) === 'mo,obi' && page3.items[1]?.id === P5 && page3.next === null, `${who(page3)} next=${page3.next}`);
  const all = [page1, page2, page3].flatMap((p) => p.items.map((i) => i.id));
  ok('no post shows twice and none is skipped', all.length === 10 && new Set(all).size === 10);
  ok('someone else’s cursor is refused', await as(F.obi, () => fails(() => one(`select feed_for('${page1.next}', 4)`), 'cursor_expired')));
  ok('a broken cursor is refused', await as(F.nk, () => fails(() => one(`select feed_for('r|nonsense|4', 4)`), 'bad_cursor')));
  ok('ranking snapshots are private', await as(F.nk, () => fails(() => rows(`select * from feed_snapshots`))));
  await setting('page_size', 20);
  await as(F.nk, () => exec(`select set_post_hidden('${P2}', true); select set_mute('${F.mo}', true);`));
  const tidy = (await json(F.nk, `feed_for(null, 20)`)).items.map((p) => p.id);
  ok('“Not interested” and mute take posts out', !tidy.includes(P2) && tidy.every((p) => !p.startsWith('60000000-0000-0000-0000-00000000001')));
  await as(F.nk, () => exec(`select set_post_hidden('${P2}', false); select set_mute('${F.mo}', false);`));
  ok('…and Undo brings them back', (await json(F.nk, `feed_for(null, 20)`)).items.some((p) => p.id === P2));
  const f1 = await json(F.nk, `feed_list('following', null, 1)`);
  const f2 = await json(F.nk, `feed_list('following', '${f1.next}', 1)`);
  const f3 = await json(F.nk, `feed_list('following', '${f2.next}', 1)`);
  ok('Following pages newest first, to the end', f1.items[0]?.id === P1 && f2.items[0]?.id === P5 && f3.items.length === 0 && f3.next === null);
  ok('Latest is newest first', (await json(F.nk, `feed_list('latest', null, 1)`)).items[0]?.id === P2);
  const trending = await json(F.nk, `feed_list('trending')`);
  ok('Trending lists the hottest posts of the last two days, ranked', trending.items.length === 1 && trending.items[0].id === P3 && trending.items[0].trending_rank === 1, JSON.stringify(trending.items.map((p) => p.id)));
  await exec(`update feed_snapshots set created_at = now() - interval '7 hours' where user_id = '${F.nk}'; select feed_housekeeping();`);
  ok('old snapshots are cleared out', (await count(`select 1 from feed_snapshots where user_id = $1`, [F.nk])) === 0);

  // ── Trends: ranking on fixtures ──
  console.log('\nTrends · ranking');
  const C = (k) => `70000000-0000-0000-0000-0000000000${k}`;
  const [C1, C2, C3, C4] = ['01', '02', '03', '04'].map(C);
  await exec(`
    insert into clips (id, campus_id, author_id, caption, video_low, video_high, topics, views_count, completions_count, created_at) values
      ('${C1}', 'sample-r', '${F.pat}', 'Suya spot', 'v/l', 'v/h', '{food}', 100, 90, now() - interval '2 hours'),
      ('${C2}', 'sample-r', '${F.mo}', 'Campus walk', 'v/l', 'v/h', '{campus}', 100, 10, now() - interval '2 hours'),
      ('${C3}', 'sample-r', '${F.obi}', 'Study hack', 'v/l', 'v/h', '{study}', 0, 0, now() - interval '2 hours'),
      ('${C4}', 'sample-r', '${F.pat}', 'Hostel tour', 'v/l', 'v/h', '{campus}', 100, 90, now() - interval '2 hours');
    insert into clip_views (clip_id, user_id, watched_ms, duration_ms, completed) values ('${C4}', '${F.nk}', 20000, 20000, true);
  `);
  const tr = await json(F.nk, `trends_for(null, 10)`);
  ok('Trends ranks by completion and freshness, people you follow a little higher', tr.items.map((c) => c.id).join() === [C1, C3, C2, C4].join(), JSON.stringify(tr.items.map((c) => [c.id.slice(-2), c.score])));
  ok('…and clips you already watched sink', tr.items[3]?.reasons.seen === 0.25);
  ok('a topic shows only its clips', (await json(F.nk, `trends_for(null, 10, 'food')`)).items.map((c) => c.id).join() === C1);
  ok('Following shows the people you follow', (await json(F.nk, `trends_for(null, 10, 'following')`)).items.map((c) => c.id).join() === C3);
  const t1 = await json(F.nk, `trends_for(null, 2)`);
  const t2 = await json(F.nk, `trends_for('${t1.next}', 2)`);
  const t3 = await json(F.nk, `trends_for('${t2.next}', 2)`);
  const seen = [t1, t2, t3].flatMap((p) => p.items.map((c) => c.id));
  ok('Trends pages never repeat a clip', seen.length === 4 && new Set(seen).size === 4 && t3.next === null);
  ok('a student at another campus sees none of these clips', (await json(F.far, `trends_for(null, 10)`)).items.length === 0);
}
