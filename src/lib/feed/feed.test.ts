import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clips } from '../../data/clips';
import { following, posts, type Post } from '../../data/feed';
import { createFeedApi, FeedError, feedErrorText } from './api';
import { isMine, mockClipList, mockFeedList, pollTally, withMine } from './mock';
import { explain, initials, pollEndsIn, toAuthor, toClip, toComment, toPost, toStories, toTag, type RowContext } from './rows';
import type { ClipRow, PostRow, StoryGroupRow } from './types';

// ── Mock mode: the prototype's rules, unchanged ───────────────────────────────────────────────

const feed = (over: Partial<Parameters<typeof mockFeedList>[0]> = {}) =>
  mockFeedList({ mine: [], posts, muted: {}, removed: {}, saved: {}, savedOnly: false, tab: 'foryou', following, ...over });

test('For you shows your posts first, then every sample post, in order', () => {
  const mine: Post = { id: 'p-me-1', authorId: 'me', time: 'now', text: 'Hello campus', likes: 0, comments: 0, reposts: 0 };
  const list = feed({ mine: [mine] });
  assert.equal(list[0].id, 'p-me-1');
  assert.deepEqual(
    list.slice(1).map((p) => p.id),
    posts.map((p) => p.id),
  );
});

test('muted people and posts the team took down leave the feed', () => {
  const someone = posts[0];
  assert.ok(!feed({ muted: { [someone.authorId]: true } }).some((p) => p.authorId === someone.authorId));
  assert.ok(!feed({ removed: { [someone.id]: true } }).some((p) => p.id === someone.id));
});

test('Trending lists only ranked posts, by rank; Spaces and Following narrow the feed', () => {
  const trending = feed({ tab: 'trending' });
  assert.ok(trending.length > 0);
  assert.ok(trending.every((p, i) => p.trendingRank && (i === 0 || trending[i - 1].trendingRank! < p.trendingRank)));
  assert.ok(feed({ tab: 'spaces' }).every((p) => p.space));
  const followed = feed({ tab: 'following' });
  assert.ok(followed.length > 0 && followed.every((p) => following.has(p.authorId)));
});

test('a hashtag matches the post text, ignoring case; Saved shows bookmarks whatever the tab', () => {
  const tagged = feed({ tag: '#campusmoments' });
  assert.ok(tagged.length > 0 && tagged.every((p) => p.text.toLowerCase().includes('#campusmoments')));
  const saved = feed({ savedOnly: true, saved: { [posts[1].id]: true }, tab: 'trending', tag: '#nothing-matches' });
  assert.deepEqual(
    saved.map((p) => p.id),
    [posts[1].id],
  );
});

test('Trends: hidden and removed clips go; topics filter; Following counts people you followed here too', () => {
  const reel = (over: Partial<Parameters<typeof mockClipList>[0]> = {}) =>
    mockClipList({ mine: [], clips, hidden: {}, removed: {}, follows: {}, following, topic: 'all', ...over });
  assert.equal(reel().length, clips.length);
  assert.equal(reel({ hidden: { [clips[0].id]: true } }).length, clips.length - 1);
  assert.equal(reel({ removed: { [clips[0].id]: true } }).length, clips.length - 1);
  assert.ok(reel({ topic: 'food' }).every((c) => c.topics.includes('food')));
  const stranger = clips.find((c) => !following.has(c.authorId));
  assert.ok(stranger, 'a sample clip from someone you don’t follow yet');
  assert.ok(!reel({ topic: 'following' }).some((c) => c.id === stranger.id));
  assert.ok(reel({ topic: 'following', follows: { [stranger.authorId]: true } }).some((c) => c.id === stranger.id));
});

test('likes and votes: sample counts add your tap; live counts already include you', () => {
  // Sample posts (never counted): the prototype's `likes + (liked ? 1 : 0)`.
  assert.equal(withMine(10, undefined, false), 10);
  assert.equal(withMine(10, undefined, true), 11);
  // Live posts you liked arrive counted: unliking takes you off, liking again puts you back.
  assert.equal(withMine(11, true, true), 11);
  assert.equal(withMine(11, true, false), 10);
  assert.equal(withMine(0, true, false), 0, 'never below zero');

  const options = [{ votes: 3 }, { votes: 1 }];
  assert.deepEqual(pollTally(options, undefined, null), { votes: [3, 1], total: 4 });
  assert.deepEqual(pollTally(options, undefined, 1), { votes: [3, 2], total: 5 }, 'the prototype adds your vote');
  assert.deepEqual(pollTally(options, 0, 0), { votes: [3, 1], total: 4 }, 'a live vote is already counted');
});

test('yours: the prototype says "me", live rows say mine', () => {
  assert.equal(isMine({ authorId: 'me' }), true);
  assert.equal(isMine({ authorId: '9b1d…', mine: true }), true);
  assert.equal(isMine({ authorId: 'amaka' }), false);
});

// ── Live rows → the cards' types ──────────────────────────────────────────────────────────────

const NOW = Date.parse('2026-12-06T12:00:00.000Z');
const ctx: RowContext = { toDeviceMs: (ms) => ms - 2_000, now: NOW, when: (ms) => `when:${new Date(ms).toISOString()}` };

const author = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Ama Owusu', handle: '@ama', avatar: 'avatars/rsu/a1/me.jpg', meta: 'Computer Science · 300' };

const postRow = (over: Partial<PostRow> = {}): PostRow => ({
  id: '60000000-0000-4000-8000-000000000001',
  author,
  created_at: '2026-12-06T11:00:00.000Z',
  body: 'Library is packed #ExamSeason',
  likes: 4,
  comments: 2,
  reposts: 0,
  liked: true,
  saved: false,
  reposted: false,
  mine: false,
  ...over,
});

test('a live post reads like a sample post, with its time in device ms and money in naira', () => {
  const p = toPost(
    postRow({
      media: { kind: 'gallery', photos: ['posts/rsu/a1/1.jpg', 'posts/rsu/a1/2.jpg'], filter: 'golden' },
      event: { id: 'e1', title: 'Hackathon', starts_at: '2026-12-12T08:00:00Z', venue: 'Main hall', price_kobo: 150000, going: 12 },
      listing: { id: 'l1', title: 'Desk lamp', price_kobo: 450000, condition: 'Used' },
      trending_rank: 2,
      top_comment: { author: { id: 'u2', name: 'Bola' }, body: 'Same here' },
      under_review: true,
      kind: 'announcement',
      space: 'CSC 300L',
    }),
    ctx,
  );
  assert.equal(p.authorId, author.id);
  assert.equal(p.at, Date.parse('2026-12-06T11:00:00.000Z') - 2_000);
  assert.equal(p.time, '');
  assert.equal(p.text, 'Library is packed #ExamSeason');
  assert.deepEqual(p.media, { kind: 'gallery', photos: ['posts/rsu/a1/1.jpg', 'posts/rsu/a1/2.jpg'], filter: 'golden' });
  assert.deepEqual(p.event, { id: 'e1', title: 'Hackathon', when: 'when:2026-12-12T08:00:00.000Z', where: 'Main hall', price: 1500, going: 12 });
  assert.deepEqual(p.listing, { id: 'l1', title: 'Desk lamp', price: 4500, condition: 'Used' });
  assert.equal(p.trendingRank, 2);
  assert.deepEqual(p.topComment, { authorId: 'u2', text: 'Same here' });
  assert.equal(p.liked, true);
  assert.equal(p.underReview, true);
  assert.equal(p.kind, 'announcement');
  assert.equal(p.space, 'CSC 300L');
});

test('a video post shows its clip’s poster and opens the clip; empty fields stay out', () => {
  const p = toPost(postRow({ media: { kind: 'video', photos: [], clipId: 'c1', poster: 'https://stream.example/c1.jpg', views: 900 } }), ctx);
  assert.deepEqual(p.media, { kind: 'video', photos: ['https://stream.example/c1.jpg'], clipId: 'c1' });
  assert.equal(p.views, 900);
  const plain = toPost(postRow(), ctx);
  for (const key of ['media', 'poll', 'event', 'listing', 'vendorId', 'promoted', 'trendingRank', 'topComment', 'underReview', 'views', 'space', 'kind']) {
    assert.equal(key in plain, false, `${key} stays out`);
  }
});

test('polls: counts, your vote, and how long is left', () => {
  const p = toPost(postRow({ poll: { question: 'Best spot?', options: [{ label: 'Library', votes: 5 }, { label: 'Hostel', votes: 2 }], ends_at: '2026-12-08T12:00:00Z', total: 7, mine: 1 } }), ctx);
  assert.deepEqual(p.poll, { question: 'Best spot?', options: [{ label: 'Library', votes: 5 }, { label: 'Hostel', votes: 2 }], endsIn: '2 days left', mine: 1 });
  assert.equal(pollEndsIn('2026-12-06T12:20:00Z', NOW), '20 min left');
  assert.equal(pollEndsIn('2026-12-06T13:00:00Z', NOW), '1 hour left');
  assert.equal(pollEndsIn('2026-12-06T17:00:00Z', NOW), '5 hours left');
  assert.equal(pollEndsIn('2026-12-07T12:00:00Z', NOW), '1 day left');
  assert.equal(pollEndsIn('2026-12-06T11:00:00Z', NOW), 'Final results');
  assert.equal(pollEndsIn('2026-12-09T11:00:00Z', NOW, true), 'Final results');
  const closed = toPost(postRow({ poll: { options: [{ label: 'A', votes: 1 }, { label: 'B', votes: 0 }], ends_at: '2026-12-06T10:00:00Z' } }), ctx);
  assert.equal(closed.poll?.closed, true);
  assert.equal(closed.poll?.endsIn, 'Final results');
});

test('people: initials, handles and badges', () => {
  assert.equal(initials('Ama Owusu'), 'AO');
  assert.equal(initials('Chidinma Grace Eze'), 'CE');
  assert.equal(initials('Bola'), 'B');
  assert.equal(initials('  '), '?');
  assert.deepEqual(toAuthor({ id: 'u3', name: 'Grill Masters', badge: 'vendor' }), { id: 'u3', name: 'Grill Masters', handle: '', initials: 'GM', badge: 'vendor', meta: '' });
  assert.deepEqual(toAuthor(author), { id: author.id, name: 'Ama Owusu', handle: '@ama', initials: 'AO', avatar: 'avatars/rsu/a1/me.jpg', meta: 'Computer Science · 300' });
});

test('clips keep known topics only and default the sound to the author’s', () => {
  const row: ClipRow = {
    id: 'c1',
    author,
    created_at: '2026-12-06T10:00:00Z',
    caption: 'Jollof wars',
    video: { low: 'https://stream.example/c1/low.m3u8', high: 'https://stream.example/c1/high.m3u8' },
    topics: ['food', 'mystery'],
    likes: 3,
    comments: 1,
    shares: 0,
    views: 40,
    saved: true,
  };
  const c = toClip(row, ctx);
  assert.deepEqual(c.topics, ['food']);
  assert.equal(c.sound, 'Original sound — Ama Owusu');
  assert.equal(c.saved, true);
  assert.equal(c.liked, false);
  assert.equal(c.at, Date.parse('2026-12-06T10:00:00Z') - 2_000);
});

test('comments sit on whichever post or clip they’re on; replies name their parent', () => {
  const c = toComment({ id: 'k2', parent_id: 'k1', author, body: 'Agreed', created_at: '2026-12-06T11:30:00Z', likes: 1, mine: true }, 'post-1', ctx);
  assert.deepEqual(c, { id: 'k2', postId: 'post-1', authorId: author.id, text: 'Agreed', at: Date.parse('2026-12-06T11:30:00Z') - 2_000, likes: 1, parentId: 'k1', liked: false, mine: true });
});

test('stories: one bubble per person, every story in the viewer from the first unseen; yours on the Add tile', () => {
  const groups: StoryGroupRow[] = [
    { author: { id: 'me1', name: 'Ama Owusu' }, mine: true, seen: true, stories: [{ id: 's1', photo: 'posts/rsu/me1/s1.jpg', created_at: '', expires_at: '', seen: true }] },
    {
      author: { id: 'u2', name: 'Bola Ade' },
      mine: false,
      seen: false,
      stories: [
        { id: 's2', photo: 'posts/rsu/u2/s2.jpg', created_at: '', expires_at: '', seen: true },
        { id: 's3', photo: 'posts/rsu/u2/s3.jpg', label: 'Match day', created_at: '', expires_at: '' },
      ],
    },
    { author: { id: 'u3', name: 'Chidi' }, mine: false, seen: false, stories: [{ id: 's4', created_at: '', expires_at: '' }] },
    { author: { id: 'u4', name: 'Dami Cole' }, mine: false, seen: true, stories: [{ id: 's5', photo: 'posts/rsu/u4/s5.jpg', created_at: '', expires_at: '', seen: true }] },
  ];
  const { bubbles, all, start, mine } = toStories(groups);
  assert.deepEqual(mine, { id: 's1', authorId: 'me1', label: 'Your story', photo: 'posts/rsu/me1/s1.jpg' });
  assert.deepEqual(
    bubbles.map((b) => [b.id, b.label, !!b.seen]),
    [
      ['s3', 'Bola', false],
      ['s5', 'Dami', true],
    ],
    'a story with no photo is skipped',
  );
  assert.deepEqual(
    all.map((s) => [s.id, s.label]),
    [
      ['s2', 'Bola'],
      ['s3', 'Match day'],
      ['s5', 'Dami'],
    ],
  );
  assert.deepEqual(start, [1, 2], 'Bola opens at the story you haven’t seen; Dami (all seen) from the start');
});

test('For you says why a post is there, strongest reason first', () => {
  assert.deepEqual(explain({ following: 3, recency: 1.4, engagement: 2.2, department: 0 }), ['You follow them', 'Popular on campus', 'Posted recently']);
  assert.deepEqual(explain({ mystery: 9 }), []);
  assert.deepEqual(toPost(postRow({ reasons: { space: 2, level: 0.5 } }), ctx).why, ['From a space you’re in', 'From your level']);
  assert.equal('why' in toPost(postRow({ reasons: {} }), ctx), false);
});

test('trending hashtags keep the card’s shape', () => {
  assert.deepEqual(toTag({ tag: '#ExamSeason', posts: 41, score: 12.5 }), { tag: '#ExamSeason', posts: 41, context: 'Trending on campus' });
});

// ── The HTTP calls (PostgREST) ────────────────────────────────────────────────────────────────

type Seen = { url: string; method: string; headers: Headers; body: unknown };

// A token whose `sub` is the signed-in person (the server checks the signature; the app only reads it).
const TOKEN = `x.${Buffer.from(JSON.stringify({ sub: '00000000-0000-4000-8000-0000000000a1' })).toString('base64url')}.sig`;

function api({ token = TOKEN as string | null, reply = (_: Seen) => Response.json(null) } = {}) {
  const seen: Seen[] = [];
  const doFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const s: Seen = { url: String(input).replace('https://db.example', ''), method: init?.method ?? 'GET', headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    seen.push(s);
    return reply(s);
  }) as typeof fetch;
  return { seen, feed: createFeedApi({ url: 'https://db.example/', anonKey: 'sb_publishable_test', fetch: doFetch, token: () => token }) };
}

test('reads go through the ranking functions, as the signed-in account', async () => {
  const { seen, feed } = api({ reply: () => Response.json({ items: [postRow()], next: 'r|snap|20' }) });
  const page = await feed.forYou();
  assert.equal(page.items.length, 1);
  assert.equal(page.next, 'r|snap|20');
  await feed.list('tag', 'k|2026-12-06T11:00:00.000000Z|x', '#ExamSeason');
  await feed.trends('food');
  assert.deepEqual(
    seen.map((s) => [s.method, s.url, s.body]),
    [
      ['POST', '/rest/v1/rpc/feed_for', { p_cursor: null, p_limit: 20 }],
      ['POST', '/rest/v1/rpc/feed_list', { p_mode: 'tag', p_cursor: 'k|2026-12-06T11:00:00.000000Z|x', p_limit: 20, p_tag: '#ExamSeason' }],
      ['POST', '/rest/v1/rpc/trends_for', { p_cursor: null, p_limit: 10, p_topic: 'food' }],
    ],
  );
  assert.equal(seen[0].headers.get('authorization'), `Bearer ${TOKEN}`);
  assert.equal(seen[0].headers.get('apikey'), 'sb_publishable_test');
});

test('a feature HQ switched off comes back as an empty page that says so', async () => {
  const { feed } = api({ reply: () => Response.json({ items: [], next: null, off: true }) });
  assert.deepEqual(await feed.forYou(), { items: [], next: null, off: true });
});

test('posting sends media refs (never links), a poll, and where it goes', async () => {
  const { seen, feed } = api({ reply: () => Response.json('60000000-0000-4000-8000-000000000009') });
  await feed.createPost({ text: 'Two photos', photos: ['posts/rsu/a1/1.jpg', 'posts/rsu/a1/2.jpg'], filter: 'golden' });
  await feed.createPost({ text: 'Lunch?', poll: { options: ['Suya', 'Jollof'], hours: 6 } });
  await feed.createPost({ text: '', photos: ['posts/rsu/a1/3.jpg'], filter: 'none' });
  assert.deepEqual(seen[0].body, {
    p_body: 'Two photos',
    p_media: { kind: 'gallery', photos: ['posts/rsu/a1/1.jpg', 'posts/rsu/a1/2.jpg'], filter: 'golden' },
    p_poll: null,
    p_community: null,
    p_event: null,
    p_listing: null,
    p_vendor: null,
    p_announcement: false,
  });
  assert.deepEqual((seen[1].body as { p_poll: unknown }).p_poll, { question: null, options: ['Suya', 'Jollof'], hours: 6 });
  assert.deepEqual((seen[2].body as { p_media: unknown }).p_media, { kind: 'photo', photos: ['posts/rsu/a1/3.jpg'] }, 'no filter is no filter');
});

test('taps go through the database’s own functions; deletes are your own rows', async () => {
  const { seen, feed } = api({ reply: (s) => (s.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json(5)) });
  const post = '60000000-0000-4000-8000-000000000001';
  assert.equal(await feed.likePost(post, true), 5);
  await feed.vote(post, 1);
  await feed.comment({ clip: '70000000-0000-4000-8000-000000000001' }, 'Fire 🔥', undefined);
  await feed.follow('00000000-0000-4000-8000-0000000000a2', true);
  await feed.report('post', post, 'Scam or fraud');
  await feed.viewClip('70000000-0000-4000-8000-000000000001', 4321.6, 9000);
  await feed.deletePost(post);
  assert.deepEqual(
    seen.map((s) => [s.method, s.url, s.body]),
    [
      ['POST', '/rest/v1/rpc/set_post_like', { p_post: post, p_on: true }],
      ['POST', '/rest/v1/rpc/vote_post_poll', { p_post: post, p_option: 1 }],
      ['POST', '/rest/v1/rpc/add_comment', { p_post: null, p_clip: '70000000-0000-4000-8000-000000000001', p_body: 'Fire 🔥', p_parent: null }],
      ['POST', '/rest/v1/rpc/set_follow', { p_user: '00000000-0000-4000-8000-0000000000a2', p_on: true }],
      ['POST', '/rest/v1/rpc/report_content', { p_type: 'post', p_id: post, p_reason: 'Scam or fraud', p_details: null }],
      ['POST', '/rest/v1/rpc/record_clip_view', { p_clip: '70000000-0000-4000-8000-000000000001', p_watched_ms: 4322, p_duration_ms: 9000 }],
      ['DELETE', `/rest/v1/posts?id=eq.${post}`, undefined],
    ],
  );
  await assert.rejects(feed.deletePost('1 or 1=1'), (e: unknown) => e instanceof FeedError && e.code === 'not_found', 'only ids go into a URL');
});

test('the people you follow: your own follows, read with your id from the token', async () => {
  const { seen, feed } = api({ reply: () => Response.json([{ followee_id: 'u2' }, { followee_id: 'u3' }]) });
  assert.deepEqual(await feed.following(), ['u2', 'u3']);
  assert.equal(seen[0].url, '/rest/v1/follows?select=followee_id&follower_id=eq.00000000-0000-4000-8000-0000000000a1&limit=2000');
});

test('errors: signed out, not set up, offline, and the database’s own refusals', async () => {
  await assert.rejects(api({ token: null }).feed.forYou(), (e: unknown) => e instanceof FeedError && e.code === 'sign_in_required');
  await assert.rejects(createFeedApi({ url: '', anonKey: '', fetch, token: () => 't' }).forYou(), (e: unknown) => e instanceof FeedError && e.code === 'not_configured');
  const offline = createFeedApi({ url: 'https://db.example', anonKey: 'k', fetch: (async () => Promise.reject(new TypeError('fetch failed'))) as typeof fetch, token: () => 't' });
  await assert.rejects(offline.forYou(), (e: unknown) => e instanceof FeedError && e.code === 'offline');
  const limited = api({ reply: () => Response.json({ message: 'rate_limited' }, { status: 400 }) });
  await assert.rejects(limited.feed.likePost('p', true), (e: unknown) => e instanceof FeedError && e.code === 'rate_limited' && e.status === 400);
  const broken = api({ reply: () => new Response('<html>', { status: 502 }) });
  await assert.rejects(broken.feed.forYou(), (e: unknown) => e instanceof FeedError && e.code === 'failed_502');
  assert.match(feedErrorText('rate_limited'), /Slow down/);
  assert.match(feedErrorText('something_new'), /went wrong/);
});
