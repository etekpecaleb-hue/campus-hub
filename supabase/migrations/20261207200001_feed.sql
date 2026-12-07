-- Campus Hub · feed and Trends (1 of 3): what the social tables were missing, and who sees what.
--
-- The tables themselves are in 20261204000003_social.sql (posts, likes, polls, clips, comments,
-- stories, follows, blocks, reports) with first rules in …05_security.sql. This migration adds:
--   · counters (likes, comments, reposts, votes, views) kept by triggers;
--   · hashtags with a time-decayed trending score, and @mentions;
--   · saves, "not interested", mutes, Trends views and completion, the moderation queue;
--   · rules: everything stays on its campus; people who blocked each other never see each other's
--     posts, comments, clips or stories; content under review is hidden from everyone but its
--     author and the campus team;
--   · every tunable number (ranking weights, rate limits, the auto-hide threshold) in feed_settings;
--   · a `social` alert category (likes, comments, follows, mentions) for notify_user().
-- Writes go through the actions in …200002 (the app no longer inserts posts, likes, votes, comments,
-- follows or stories directly); the ranked feeds are in …200003.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Settings: one table, so the feed can be tuned without a migration (supabase/README.md → Feed)
-- ════════════════════════════════════════════════════════════════════════════════════════════
create table public.feed_settings (
  key   text primary key check (key ~ '^[a-z][a-z0-9_]{1,60}$'),
  value double precision not null,
  note  text not null default ''
);

insert into public.feed_settings (key, value, note) values
  -- For you (ranked): score = sum of these terms (each explained in the item's `reasons`)
  ('w_following',               3.0, 'For you: you follow the author'),
  ('w_space',                   1.5, 'For you: posted in a space (community) you belong to'),
  ('w_department',              0.8, 'For you: the author is in your department'),
  ('w_level',                   0.3, 'For you: the author is in your level'),
  ('w_official',                1.0, 'For you: an official announcement'),
  ('w_self',                    1.0, 'For you: your own post'),
  ('w_promoted',                0.5, 'For you: a store paid to promote it'),
  ('w_recency',                 4.0, 'For you: freshness; halves every recency_half_life_hours'),
  ('recency_half_life_hours',  12.0, 'For you: hours until freshness counts half'),
  ('w_engagement',              1.5, 'For you: likes + 3 x comments + 2 x reposts + votes / 2, on a log scale'),
  ('engagement_ref',          500.0, 'For you: engagement that earns the full engagement weight'),
  ('feed_window_days',         14.0, 'For you ranks posts this recent; older posts follow by time'),
  ('feed_candidates',         400.0, 'Posts or clips scored for one ranked snapshot'),
  ('feed_snapshot_size',      200.0, 'Items kept in a snapshot; after them, older posts follow by time'),
  ('page_size',                20.0, 'A page of the ranked feed, for the diversity cap'),
  ('author_cap_per_page',       2.0, 'Diversity: at most this many posts by one author in a page'),
  ('trending_window_hours',    48.0, 'Trending tab: posts this recent, ranked by engagement that fades with age'),
  ('trending_half_life_hours', 12.0, 'Trending: engagement counts half after this many hours'),
  ('trending_min_engagement',   3.0, 'Trending: a post needs this much engagement (likes + 3 x comments + 2 x reposts + votes / 2)'),
  ('trending_list_size',       30.0, 'Trending tab: at most this many posts'),
  ('trending_badges',           5.0, 'The top this-many trending posts carry their rank (the flame pill)'),
  -- Trends (short videos): campus clips ranked by completion and freshness
  ('t_completion',              3.0, 'Trends: completion rate (0 to 1), smoothed'),
  ('t_recency',                 2.0, 'Trends: freshness; halves every t_recency_half_life_hours'),
  ('t_recency_half_life_hours',24.0, 'Trends: hours until freshness counts half'),
  ('t_engagement',              1.0, 'Trends: likes + 2 x comments + 3 x shares, on a log scale'),
  ('t_engagement_ref',       2000.0, 'Trends: engagement that earns the full engagement weight'),
  ('t_following',               0.5, 'Trends: you follow the author'),
  ('t_seen_factor',            0.25, 'Trends: a clip you already watched keeps this share of its score'),
  ('t_self',                    6.0, 'Trends: your own clip from the last day comes first'),
  ('t_window_days',            30.0, 'Trends ranks clips this recent; older clips follow by time'),
  ('t_candidates',            300.0, 'Trends: clips scored for one ranked snapshot'),
  ('t_snapshot_size',         150.0, 'Trends: clips kept in a snapshot'),
  ('t_page_size',              10.0, 'Trends: a page, for the diversity cap'),
  ('t_author_cap_per_page',     2.0, 'Trends: at most this many clips by one author in a page'),
  ('completion_prior_views',    5.0, 'Completion is smoothed as if every clip had this many extra views…'),
  ('completion_prior_rate',     0.4, '…completed at this rate (so 1 view of 1 is not 100%)'),
  ('completion_share',          0.9, 'A view counts as completed after this share of the clip (or a loop)'),
  -- Trending hashtags
  ('tag_half_life_hours',       6.0, 'Trending hashtags: a use counts half after this many hours'),
  ('tag_repeat_weight',        0.25, 'The same person using a tag again within 6 hours counts this much'),
  ('tag_min_authors',           2.0, 'A tag trends once this many people used it in the last 7 days'),
  -- Rate limits (per person)
  ('limit_posts_hour',         10.0, 'Posts per hour'),
  ('limit_posts_day',          50.0, 'Posts per day'),
  ('limit_comments_10min',     30.0, 'Comments per 10 minutes'),
  ('limit_likes_hour',        600.0, 'Likes per hour (posts, clips and comments together)'),
  ('limit_follows_hour',       60.0, 'Follows per hour'),
  ('limit_reports_hour',       20.0, 'Reports per hour'),
  ('limit_stories_day',        20.0, 'Stories per day'),
  ('limit_mentions_day',        5.0, 'Mention alerts one person can send another per day'),
  -- Moderation (DECISION for the user: see supabase/README.md → Feed → Moderation)
  ('auto_hide_reports',         3.0, 'Distinct people reporting a post, clip or comment hides it until the team reviews it'),
  ('auto_hide_reports_severe',  2.0, 'The same, when they report violence, threats or sexual content'),
  -- Alerts
  ('alert_window_hours',       24.0, 'Likes and follows gather into one alert while it is unread, up to this long');

create function public.feed_setting(p_key text, p_default double precision) returns double precision
language sql stable security definer set search_path = public as $$
  select coalesce((select value from feed_settings where key = p_key), p_default)
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Columns and tables
-- ════════════════════════════════════════════════════════════════════════════════════════════
alter table public.posts
  add column community_id   uuid references public.communities (id) on delete set null,
  add column hidden_at      timestamptz,                -- hidden for everyone while the team reviews reports
  add column likes_count    int not null default 0,
  add column comments_count int not null default 0,
  add column reposts_count  int not null default 0,
  add column votes_count    int not null default 0,
  add constraint posts_body_length check (length(body) <= 2200);
create index posts_author_idx on public.posts (author_id, created_at desc);
create index posts_community_idx on public.posts (community_id, created_at desc) where community_id is not null;

alter table public.clips
  add column hidden_at         timestamptz,
  add column likes_count       int not null default 0,
  add column comments_count    int not null default 0,
  add column shares_count      int not null default 0,
  add column views_count       int not null default 0,
  add column completions_count int not null default 0;
create index clips_campus_idx on public.clips (campus_id, created_at desc);
create index clips_author_idx on public.clips (author_id, created_at desc);

alter table public.comments
  add column hidden_at   timestamptz,
  add column likes_count int not null default 0;
create index comments_post_idx on public.comments (post_id, created_at) where post_id is not null;
create index comments_clip_idx on public.comments (clip_id, created_at) where clip_id is not null;
create index comments_author_idx on public.comments (author_id, created_at desc);
create index comments_parent_idx on public.comments (parent_id) where parent_id is not null;

-- When each like and vote happened: rate limits, and alerts in order.
alter table public.post_likes add column created_at timestamptz not null default now();
alter table public.clip_likes add column created_at timestamptz not null default now();
alter table public.comment_likes add column created_at timestamptz not null default now();
alter table public.post_poll_votes add column created_at timestamptz not null default now();
alter table public.story_views add column created_at timestamptz not null default now();
create index post_likes_user_idx on public.post_likes (user_id, created_at desc);
create index clip_likes_user_idx on public.clip_likes (user_id, created_at desc);
create index comment_likes_user_idx on public.comment_likes (user_id, created_at desc);
create index follows_followee_idx on public.follows (followee_id);
create index blocks_blocked_idx on public.blocks (blocked_id, blocker_id);
create index stories_campus_idx on public.stories (campus_id, expires_at desc);
create index stories_author_idx on public.stories (author_id, created_at desc);

-- Bookmarks (the Saved list), for posts and for Trends clips.
create table public.post_saves (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index post_saves_user_idx on public.post_saves (user_id, created_at desc);

create table public.clip_saves (
  clip_id    uuid not null references public.clips (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (clip_id, user_id)
);

-- Posts taken out of one person's feed: "Not interested", or reported by them.
create table public.post_hidden (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  reason     text not null check (reason in ('not-interested', 'report')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- "Mute": their posts and clips leave your feeds without unfollowing them.
create table public.feed_mutes (
  muter_id   uuid not null references public.profiles (id) on delete cascade,
  muted_id   uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (muter_id, muted_id),
  check (muter_id <> muted_id)
);

-- Trends: one row per person and clip. How much they watched, whether they finished it (or it
-- looped), and whether they shared it. Completion rate = completions / views, smoothed.
create table public.clip_views (
  clip_id     uuid not null references public.clips (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  watched_ms  int not null default 0 check (watched_ms >= 0),
  duration_ms int check (duration_ms > 0),
  completed   boolean not null default false,
  plays       int not null default 1 check (plays between 0 and 1000),
  shared      boolean not null default false,
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  primary key (clip_id, user_id)
);
create index clip_views_user_idx on public.clip_views (user_id, last_at desc);

-- Hashtags per campus with a rolling, time-decayed score: each use adds its weight, and the
-- score halves every tag_half_life_hours. `score` is as of `score_at`; read it decayed to now.
create table public.hashtags (
  campus_id    text not null references public.campuses (id) on delete cascade,
  tag          text not null check (tag ~ '^[a-z0-9_]{2,40}$'),   -- lowercase, without the #
  display      text not null,                                     -- as first written: 8amLectures
  score        double precision not null default 0,
  score_at     timestamptz not null default now(),
  uses_total   int not null default 0,
  last_used_at timestamptz not null default now(),
  primary key (campus_id, tag)
);

create table public.hashtag_uses (
  id         bigint generated always as identity primary key,
  campus_id  text not null references public.campuses (id) on delete cascade,
  tag        text not null,
  post_id    uuid references public.posts (id) on delete cascade,
  clip_id    uuid references public.clips (id) on delete cascade,
  author_id  uuid not null references public.profiles (id) on delete cascade,
  weight     double precision not null,
  created_at timestamptz not null,
  check ((post_id is null) <> (clip_id is null))
);
create index hashtag_uses_tag_idx on public.hashtag_uses (campus_id, tag, created_at desc);
create index hashtag_uses_author_idx on public.hashtag_uses (campus_id, author_id, tag, created_at desc);
create index hashtag_uses_post_idx on public.hashtag_uses (post_id) where post_id is not null;
create index hashtag_uses_clip_idx on public.hashtag_uses (clip_id) where clip_id is not null;

-- @mentions in posts and comments (who was mentioned, by whom), so each is alerted once.
create table public.mentions (
  id         bigint generated always as identity primary key,
  post_id    uuid references public.posts (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  author_id  uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((post_id is null) <> (comment_id is null))
);
create unique index mentions_once_idx on public.mentions (coalesce(post_id, comment_id), user_id);
create index mentions_pair_idx on public.mentions (author_id, user_id, created_at desc);

-- One report per person per post, clip or comment (so counts are distinct people).
create unique index reports_once_idx on public.reports (reporter_id, target_type, target_id)
  where target_type in ('post', 'clip', 'comment');

-- The review queue: reports gathered per post, clip or comment, for the campus team. Data only
-- for now (the ops screen comes later). States: open → hidden (auto, past the threshold) →
-- removed or cleared by the team. A cleared item reopens if someone new reports it, but isn't
-- hidden automatically again: the team already looked.
create table public.moderation_queue (
  id                uuid primary key default gen_random_uuid(),
  campus_id         text not null references public.campuses (id),
  target_type       text not null check (target_type in ('post', 'clip', 'comment')),
  target_id         uuid not null,
  author_id         uuid references public.profiles (id) on delete set null,
  state             text not null default 'open' check (state in ('open', 'hidden', 'removed', 'cleared')),
  reports           int not null default 0,          -- distinct people
  severe            int not null default 0,          -- of whom chose violence, threats or sexual content
  reasons           jsonb not null default '{}',     -- reason → how many
  excerpt           text,                            -- what was reported (first 140 characters)
  first_reported_at timestamptz not null default now(),
  last_reported_at  timestamptz not null default now(),
  hidden_at         timestamptz,
  decided_by        uuid references public.profiles (id),
  decided_at        timestamptz,
  decision_note     text check (length(decision_note) <= 500),
  unique (target_type, target_id)
);
create index moderation_queue_campus_idx on public.moderation_queue (campus_id, state, last_reported_at desc);

-- A ranked feed is computed once per scroll session and kept here, so pages never repeat or skip
-- a post however the scores move meanwhile. Server only; cleared after a few hours.
create table public.feed_snapshots (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('foryou', 'trending', 'trends')),
  topic      text,
  size       int not null default 0,
  created_at timestamptz not null default now()
);
create index feed_snapshots_user_idx on public.feed_snapshots (user_id, created_at desc);
create index feed_snapshots_age_idx on public.feed_snapshots (created_at);

create table public.feed_snapshot_items (
  snapshot_id uuid not null references public.feed_snapshots (id) on delete cascade,
  pos         int not null,
  post_id     uuid references public.posts (id) on delete cascade,
  clip_id     uuid references public.clips (id) on delete cascade,
  score       double precision not null,
  reasons     jsonb not null default '{}',
  badge       int,                                     -- its place among the campus's trending posts (the flame pill)
  primary key (snapshot_id, pos)
);
create index feed_snapshot_items_post_idx on public.feed_snapshot_items (snapshot_id, post_id);

-- Social alerts gathered per person, kind and target (a post, clip, comment or profile) while
-- the alert is unread: "Amaka and 12 others liked your post" is one notification, one push.
create table public.social_alerts (
  id              uuid primary key default gen_random_uuid(),
  recipient_id    uuid not null references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('like', 'comment', 'reply', 'follow', 'mention')),
  target_type     text not null check (target_type in ('post', 'clip', 'comment', 'profile')),
  target_id       uuid not null,
  notification_id uuid references public.notifications (id) on delete set null,
  actor_ids       uuid[] not null default '{}',   -- the latest 20 people, newest first
  actor_count     int not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index social_alerts_open_idx on public.social_alerts (recipient_id, kind, target_type, target_id, created_at desc);

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Helpers
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Did either of these two block the other? Internal: rules use blocked_with() for the caller.
create function public.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;

create function public.blocked_with(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.blocked_between(auth.uid(), other)
$$;

-- Is a feature switched on for a campus (CaChi HQ's feature flags)? A missing flag counts as on,
-- as in the app (hooks/use-feature). The per-account rollout percentage is the app's to apply.
create function public.feature_on(p_campus text, p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from feature_flags where campus_id = p_campus and key = p_key), true)
$$;

-- Can the signed-in person see this post / clip / comment? Their campus, not removed or under
-- review (unless it's theirs, or they're the campus team), and nobody blocked anybody.
create function public.post_visible(p_post uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from posts p
     where p.id = p_post and p.campus_id = my_campus()
       and (p.author_id = auth.uid() or is_ops()
            or (p.removed_at is null and p.hidden_at is null and not blocked_between(auth.uid(), p.author_id)))
  )
$$;

create function public.clip_visible(p_clip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from clips c
     where c.id = p_clip and c.campus_id = my_campus()
       and (c.author_id = auth.uid() or is_ops()
            or (c.removed_at is null and c.hidden_at is null and not blocked_between(auth.uid(), c.author_id)))
  )
$$;

create function public.comment_visible(p_comment uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from comments c
     where c.id = p_comment
       and ((c.post_id is not null and post_visible(c.post_id)) or (c.clip_id is not null and clip_visible(c.clip_id)))
       and (c.author_id = auth.uid() or is_ops()
            or (c.removed_at is null and c.hidden_at is null and not blocked_between(auth.uid(), c.author_id)))
  )
$$;

-- #hashtags in a text: lowercase tag and one spelling of it, at most 10. A tag needs a letter
-- ("#1" isn't one) and must start the text or follow a space or punctuation.
create function public.hashtags_in(p_text text) returns table (tag text, display text)
language sql immutable as $$
  select lower(t), min(t)
    from (select m[1] as t
            from regexp_matches(coalesce(p_text, ''), '(?:^|[^[:alnum:]_&/#])#([[:alnum:]_]{2,40})(?![[:alnum:]_])', 'g') m) x
   where t ~ '[[:alpha:]]'
   group by lower(t)
   order by min(t)
   limit 10
$$;

-- @handles in a text, lowercase and without the @, at most 10.
create function public.handles_in(p_text text) returns text[]
language sql immutable as $$
  select coalesce((select array_agg(h) from (
    select distinct lower(rtrim(m[1], '.')) as h
      from regexp_matches(coalesce(p_text, ''), '(?:^|[^[:alnum:]_.@])@([[:alnum:]_][[:alnum:]_.]{1,29})', 'g') m
     limit 10) x), '{}')
$$;

-- A hashtag's score now (or at p_at), decayed from when it was last updated.
create function public.hashtag_score(p_score double precision, p_score_at timestamptz, p_at timestamptz default now())
returns double precision language sql stable as $$
  select p_score * power(2::double precision,
    -greatest(0, extract(epoch from (p_at - p_score_at)))::double precision / (3600 * public.feed_setting('tag_half_life_hours', 6)))
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Rules (row-level security). Writes go through the actions in …200002.
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Posts: your campus; not removed or under review unless yours (or you're the team); no blocks.
drop policy "campus reads posts" on public.posts;
drop policy "write own posts" on public.posts;
drop policy "edit own posts" on public.posts;
create policy "campus reads posts" on public.posts for select to authenticated using (
  campus_id = my_campus()
  and (author_id = auth.uid() or is_ops() or (removed_at is null and hidden_at is null and not blocked_with(author_id)))
);
revoke insert, update on public.posts from authenticated;
-- ("delete own posts" stays: authors delete their posts.)

-- Likes, reposts, votes: your own rows only (counts are on the post; votes are anonymous).
drop policy "likes" on public.post_likes;
drop policy "reposts" on public.post_reposts;
drop policy "poll votes" on public.post_poll_votes;
create policy "own likes" on public.post_likes for select to authenticated using (user_id = auth.uid());
create policy "own reposts" on public.post_reposts for select to authenticated using (user_id = auth.uid());
create policy "own poll votes" on public.post_poll_votes for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.post_likes, public.post_reposts, public.post_poll_votes from authenticated;

-- Clips: as posts. Published only by the video pipeline (video_upload_ready), never by the app.
drop policy "campus reads clips" on public.clips;
drop policy "post own clips" on public.clips;
drop policy "edit own clips" on public.clips;
create policy "campus reads clips" on public.clips for select to authenticated using (
  campus_id = my_campus()
  and (author_id = auth.uid() or is_ops() or (removed_at is null and hidden_at is null and not blocked_with(author_id)))
);
revoke insert, update on public.clips from authenticated;
drop policy "clip likes" on public.clip_likes;
create policy "own clip likes" on public.clip_likes for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.clip_likes from authenticated;
drop policy "hide clips for yourself" on public.clip_hidden;
create policy "own hidden clips" on public.clip_hidden for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.clip_hidden from authenticated;

-- Comments: where you can see the post or clip; no blocks; not removed or under review.
drop policy "read comments" on public.comments;
drop policy "write comments" on public.comments;
drop policy "edit own comments" on public.comments;
create policy "read comments where you can see the post" on public.comments for select to authenticated using (
  ((post_id is not null and post_visible(post_id)) or (clip_id is not null and clip_visible(clip_id)))
  and (author_id = auth.uid() or is_ops() or (removed_at is null and hidden_at is null and not blocked_with(author_id)))
);
revoke insert, update on public.comments from authenticated;
-- ("delete own comments" stays.)
drop policy "comment likes" on public.comment_likes;
create policy "own comment likes" on public.comment_likes for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.comment_likes from authenticated;

-- Stories: live ones on your campus, no blocks. Posted through post_story (24 hours, own photo).
drop policy "campus reads live stories" on public.stories;
drop policy "post own stories" on public.stories;
create policy "campus reads live stories" on public.stories for select to authenticated using (
  campus_id = my_campus() and (author_id = auth.uid() or (expires_at > now() and not blocked_with(author_id)))
);
revoke insert, update on public.stories from authenticated;
drop policy "story views" on public.story_views;
create policy "own story views, and who viewed your story" on public.story_views for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from stories s where s.id = story_id and s.author_id = auth.uid()));
revoke insert, update, delete on public.story_views from authenticated;

-- Follows: the ones you make and the ones made to you. Through set_follow.
drop policy "follows" on public.follows;
create policy "own follows" on public.follows for select to authenticated using (follower_id = auth.uid() or followee_id = auth.uid());
revoke insert, update, delete on public.follows from authenticated;

-- New tables. Readable where it's yours; written only by the actions.
alter table public.feed_settings enable row level security;
alter table public.post_saves enable row level security;
alter table public.clip_saves enable row level security;
alter table public.post_hidden enable row level security;
alter table public.feed_mutes enable row level security;
alter table public.clip_views enable row level security;
alter table public.hashtags enable row level security;
alter table public.hashtag_uses enable row level security;
alter table public.mentions enable row level security;
alter table public.moderation_queue enable row level security;
alter table public.feed_snapshots enable row level security;
alter table public.feed_snapshot_items enable row level security;
alter table public.social_alerts enable row level security;
revoke all on public.feed_settings, public.post_saves, public.clip_saves, public.post_hidden, public.feed_mutes, public.clip_views,
  public.hashtags, public.hashtag_uses, public.mentions, public.moderation_queue, public.feed_snapshots, public.feed_snapshot_items,
  public.social_alerts from anon, authenticated;

grant select on public.feed_settings to authenticated;
create policy "anyone signed in reads the feed settings" on public.feed_settings for select to authenticated using (true);
grant update (value, note) on public.feed_settings to authenticated;
create policy "CaChi HQ tunes the feed" on public.feed_settings for update to authenticated using (is_hq()) with check (is_hq());

grant select on public.post_saves, public.clip_saves, public.post_hidden, public.feed_mutes, public.clip_views to authenticated;
create policy "own saved posts" on public.post_saves for select to authenticated using (user_id = auth.uid());
create policy "own saved clips" on public.clip_saves for select to authenticated using (user_id = auth.uid());
create policy "own hidden posts" on public.post_hidden for select to authenticated using (user_id = auth.uid());
create policy "own mutes" on public.feed_mutes for select to authenticated using (muter_id = auth.uid());
create policy "own clip views" on public.clip_views for select to authenticated using (user_id = auth.uid());

grant select on public.hashtags to authenticated;
create policy "campus reads its hashtags" on public.hashtags for select to authenticated using (campus_id = my_campus());

-- The review queue: the campus team (the ops console, later) reads it; decisions go through
-- moderation_decide (…200002).
grant select on public.moderation_queue to authenticated;
create policy "the campus team reads its queue" on public.moderation_queue for select to authenticated
  using (is_ops() and campus_id = my_campus());

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Triggers
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Counters on the post, clip or comment: feed_count(table, column, key column).
create function public.feed_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  delta int := case when tg_op = 'INSERT' then 1 else -1 end;
  target text := case when tg_op = 'INSERT' then to_jsonb(new) ->> tg_argv[2] else to_jsonb(old) ->> tg_argv[2] end;
begin
  if target is not null then
    execute format('update public.%I set %I = greatest(0, %I + $1) where id = $2::uuid', tg_argv[0], tg_argv[1], tg_argv[1])
      using delta, target;
  end if;
  return null;
end $$;

create trigger post_likes_count after insert or delete on public.post_likes
  for each row execute function public.feed_count('posts', 'likes_count', 'post_id');
create trigger post_reposts_count after insert or delete on public.post_reposts
  for each row execute function public.feed_count('posts', 'reposts_count', 'post_id');
create trigger post_votes_count after insert or delete on public.post_poll_votes
  for each row execute function public.feed_count('posts', 'votes_count', 'post_id');
create trigger clip_likes_count after insert or delete on public.clip_likes
  for each row execute function public.feed_count('clips', 'likes_count', 'clip_id');
create trigger comment_likes_count after insert or delete on public.comment_likes
  for each row execute function public.feed_count('comments', 'likes_count', 'comment_id');

-- Comments counted on their post or clip while they're visible (removed or hidden ones aren't).
create function public.comments_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  was boolean := tg_op <> 'INSERT' and old.removed_at is null and old.hidden_at is null;
  now_visible boolean := tg_op <> 'DELETE' and new.removed_at is null and new.hidden_at is null;
  delta int := now_visible::int - was::int;
  c comments := case when tg_op = 'DELETE' then old else new end;
begin
  if delta <> 0 then
    if c.post_id is not null then
      update posts set comments_count = greatest(0, comments_count + delta) where id = c.post_id;
    else
      update clips set comments_count = greatest(0, comments_count + delta) where id = c.clip_id;
    end if;
  end if;
  return null;
end $$;

create trigger comments_count after insert or delete or update of removed_at, hidden_at on public.comments
  for each row execute function public.comments_count();

-- One level of replies: a reply to a reply belongs to the first comment (as the app shows it),
-- and stays on the same post or clip.
create function public.comment_thread() returns trigger
language plpgsql security definer set search_path = public as $$
declare parent comments;
begin
  if new.parent_id is not null then
    select * into parent from comments where id = new.parent_id;
    if parent.id is null then raise exception 'comment_not_found'; end if;
    if parent.parent_id is not null then new.parent_id := parent.parent_id; end if;
    if parent.post_id is distinct from new.post_id or parent.clip_id is distinct from new.clip_id then
      raise exception 'reply_elsewhere';
    end if;
  end if;
  return new;
end $$;

create trigger comments_thread before insert on public.comments
  for each row execute function public.comment_thread();

-- Hashtags: each visible post or clip adds its tags' weight (less when the same person repeats a
-- tag within 6 hours), decayed from the moment it was posted.
create function public.hashtag_add(p_campus text, p_author uuid, p_text text, p_at timestamptz, p_post uuid, p_clip uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record;
  w double precision;
  h double precision := 3600 * feed_setting('tag_half_life_hours', 6);
begin
  for t in select * from hashtags_in(p_text) loop
    w := case when exists (
        select 1 from hashtag_uses u
         where u.campus_id = p_campus and u.author_id = p_author and u.tag = t.tag
           and u.created_at > p_at - interval '6 hours' and u.created_at <= p_at)
      then feed_setting('tag_repeat_weight', 0.25) else 1 end;
    insert into hashtag_uses (campus_id, tag, post_id, clip_id, author_id, weight, created_at)
    values (p_campus, t.tag, p_post, p_clip, p_author, w, p_at);
    insert into hashtags as x (campus_id, tag, display, score, score_at, uses_total, last_used_at)
    values (p_campus, t.tag, t.display, w, p_at, 1, p_at)
    on conflict (campus_id, tag) do update set
      score = x.score * power(2::double precision, -extract(epoch from (greatest(x.score_at, p_at) - x.score_at))::double precision / h)
            + w * power(2::double precision, -extract(epoch from (greatest(x.score_at, p_at) - p_at))::double precision / h),
      score_at = greatest(x.score_at, p_at),
      uses_total = x.uses_total + 1,
      last_used_at = greatest(x.last_used_at, p_at);
  end loop;
end $$;

-- Takes a post's or clip's uses back out (removed, hidden or deleted): their decayed weight
-- leaves the score, so a taken-down post stops pushing its tag.
create function public.hashtag_remove(p_post uuid, p_clip uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  u record;
  h double precision := 3600 * feed_setting('tag_half_life_hours', 6);
begin
  for u in delete from hashtag_uses where (p_post is not null and post_id = p_post) or (p_clip is not null and clip_id = p_clip) returning * loop
    update hashtags x set
      score = greatest(0,
        x.score * power(2::double precision, -extract(epoch from (greatest(x.score_at, now()) - x.score_at))::double precision / h)
        - u.weight * power(2::double precision, -greatest(0, extract(epoch from (greatest(x.score_at, now()) - u.created_at)))::double precision / h)),
      score_at = greatest(x.score_at, now()),
      uses_total = greatest(0, x.uses_total - 1)
    where x.campus_id = u.campus_id and x.tag = u.tag;
  end loop;
end $$;

create function public.post_hashtags() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  was boolean := tg_op = 'UPDATE' and old.removed_at is null and old.hidden_at is null;
  now_visible boolean := tg_op <> 'DELETE' and new.removed_at is null and new.hidden_at is null;
begin
  if tg_op = 'DELETE' then
    perform hashtag_remove(old.id, null);
    return old;
  end if;
  if now_visible and not was then perform hashtag_add(new.campus_id, new.author_id, new.body, new.created_at, new.id, null);
  elsif was and not now_visible then perform hashtag_remove(new.id, null);
  end if;
  return null;
end $$;

create trigger posts_hashtags after insert or update of removed_at, hidden_at on public.posts
  for each row execute function public.post_hashtags();
create trigger posts_hashtags_delete before delete on public.posts
  for each row execute function public.post_hashtags();

create function public.clip_hashtags() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  was boolean := tg_op = 'UPDATE' and old.removed_at is null and old.hidden_at is null;
  now_visible boolean := tg_op <> 'DELETE' and new.removed_at is null and new.hidden_at is null;
begin
  if tg_op = 'DELETE' then
    perform hashtag_remove(null, old.id);
    return old;
  end if;
  if now_visible and not was then perform hashtag_add(new.campus_id, new.author_id, new.caption, new.created_at, null, new.id);
  elsif was and not now_visible then perform hashtag_remove(null, new.id);
  end if;
  return null;
end $$;

create trigger clips_hashtags after insert or update of removed_at, hidden_at on public.clips
  for each row execute function public.clip_hashtags();
create trigger clips_hashtags_delete before delete on public.clips
  for each row execute function public.clip_hashtags();

-- Blocking someone ends the follows between you, both ways.
create function public.unfollow_on_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from follows
   where (follower_id = new.blocker_id and followee_id = new.blocked_id)
      or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return null;
end $$;

create trigger blocks_unfollow after insert on public.blocks
  for each row execute function public.unfollow_on_block();

-- A story lasts 24 hours from when it's posted, whatever the phone asks for.
create function public.story_expiry() returns trigger
language plpgsql as $$
begin
  new.created_at := coalesce(new.created_at, now());
  new.expires_at := new.created_at + interval '24 hours';
  return new;
end $$;

create trigger stories_expiry before insert on public.stories
  for each row execute function public.story_expiry();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Alerts: a `social` category for notify_user (likes, comments, follows, mentions)
-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Adds 'social' to whatever categories the inbox and the push queue allow now, rather than
-- rewriting the list, so another migration's categories survive whichever runs first.
do $$
declare
  t text;
  def text;
  cats text[];
begin
  foreach t in array array['notifications', 'notification_outbox'] loop
    select pg_get_constraintdef(c.oid) into def
      from pg_constraint c
     where c.conrelid = format('public.%I', t)::regclass and c.contype = 'c' and c.conname = t || '_category_check';
    if def is null then raise exception 'feed: %.category has no check constraint to extend', t; end if;
    cats := array(select m[1] from regexp_matches(def, '''([a-z_]+)''', 'g') m);
    if 'social' = any (cats) then continue; end if;
    execute format('alter table public.%I drop constraint %I', t, t || '_category_check');
    execute format('alter table public.%I add constraint %I check (category = any (%L::text[]))', t, t || '_category_check', cats || array['social']);
  end loop;
end $$;

-- Social pushes: stale after a day, and silent for anyone who turned Social off in their alert
-- settings (notification_prefs.social, the prototype's "Mentions, follows, comments" switch).
-- The inbox still gets them, as for every category.
create function public.social_push_rules() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.category = 'social' then
    new.expires_at := least(new.expires_at, now() + interval '1 day');
    if exists (select 1 from notification_prefs p where p.user_id = new.user_id and not p.social) then
      new.status := 'skipped';
      new.outcome := 'muted';
    end if;
  end if;
  return new;
end $$;

create trigger notification_outbox_social before insert on public.notification_outbox
  for each row execute function public.social_push_rules();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Grants
-- ════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare f text;
begin
  -- Internal: triggers and helpers the actions use.
  foreach f in array array[
    'public.blocked_between(uuid, uuid)',
    'public.feed_count()',
    'public.comments_count()',
    'public.comment_thread()',
    'public.hashtag_add(text, uuid, text, timestamptz, uuid, uuid)',
    'public.hashtag_remove(uuid, uuid)',
    'public.post_hashtags()',
    'public.clip_hashtags()',
    'public.unfollow_on_block()',
    'public.story_expiry()',
    'public.social_push_rules()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- Used inside the rules above, so the signed-in role needs them; each answers only for the caller.
revoke execute on function public.blocked_with(uuid), public.post_visible(uuid), public.clip_visible(uuid),
  public.comment_visible(uuid), public.feature_on(text, text), public.feed_setting(text, double precision) from public, anon;
grant execute on function public.blocked_with(uuid), public.post_visible(uuid), public.clip_visible(uuid),
  public.comment_visible(uuid), public.feature_on(text, text), public.feed_setting(text, double precision) to authenticated;
