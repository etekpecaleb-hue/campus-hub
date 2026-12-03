-- Campus Hub · social: chats, communities, the feed, stories, Trends (short videos),
-- follows, blocks and reports.

-- ── Communities and chats ───────────────────────────────────────────────────────────────────
create table public.communities (
  id          uuid primary key default gen_random_uuid(),
  campus_id   text not null references public.campuses (id),
  name        text not null,
  kind        text not null check (kind in ('Official', 'Interest', 'Organization')),
  photo_url   text,
  emoji       text,
  description text,
  -- Official communities can auto-join students by department/level, e.g. {"department_id": "…"}.
  auto_join   jsonb,
  created_by  uuid references public.profiles (id),
  created_at  timestamptz not null default now()
);

create table public.community_members (
  community_id uuid not null references public.communities (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  admin        boolean not null default false,
  muted        boolean not null default false,
  joined_at    timestamptz not null default now(),
  primary key (community_id, user_id)
);

create type public.chat_kind as enum ('dm', 'group', 'announcement');

create table public.chats (
  id           uuid primary key default gen_random_uuid(),
  campus_id    text not null references public.campuses (id),
  kind         public.chat_kind not null,
  title        text,
  photo_url    text,
  emoji        text,
  community_id uuid references public.communities (id) on delete cascade,
  -- Group permissions (store/chats GroupSettings): who sends, edits info, adds members; approve joins.
  settings     jsonb not null default '{"send":"all","editInfo":"admins","addMembers":"all","approveJoins":false}',
  invite_code  text unique,
  created_by   uuid references public.profiles (id),
  created_at   timestamptz not null default now()
);

create table public.chat_members (
  chat_id      uuid not null references public.chats (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  admin        boolean not null default false,
  pinned       boolean not null default false,
  muted        boolean not null default false,
  favorite     boolean not null default false,
  last_read_at timestamptz,
  joined_at    timestamptz not null default now(),
  primary key (chat_id, user_id)
);

create table public.chat_join_requests (
  chat_id    uuid not null references public.chats (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);

create type public.message_kind as enum ('text', 'image', 'voice', 'doc', 'order', 'system', 'poll', 'file', 'location');

create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references public.chats (id) on delete cascade,
  sender_id   uuid not null references public.profiles (id),
  kind        public.message_kind not null default 'text',
  body        text,
  -- photo/filter, voice duration, doc/order id, poll, file, location, mentions… (store/chats Message)
  payload     jsonb,
  reply_to    uuid references public.messages (id) on delete set null,
  forwarded   boolean not null default false,
  edited_at   timestamptz,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index messages_chat_idx on public.messages (chat_id, created_at desc);

create table public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  emoji      text not null,
  primary key (message_id, user_id)
);

create table public.message_stars (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  primary key (message_id, user_id)
);

create table public.poll_votes (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  option_id  text not null,
  primary key (message_id, user_id, option_id)
);

-- ── Feed ────────────────────────────────────────────────────────────────────────────────────
create table public.posts (
  id          uuid primary key default gen_random_uuid(),
  campus_id   text not null references public.campuses (id),
  author_id   uuid not null references public.profiles (id),
  space       text,                              -- 'CSC 300L', a community name…
  kind        text check (kind in ('announcement')),
  body        text not null default '',
  media       jsonb,                             -- photos / video (clip id), filters
  poll        jsonb,                             -- {question, options:[{label}], ends_at}
  event_id    uuid,
  listing_id  uuid,
  vendor_id   uuid references public.vendors (id),
  promoted    boolean not null default false,
  removed_at  timestamptz,                       -- taken down by the Campus Hub team
  created_at  timestamptz not null default now()
);
create index posts_campus_idx on public.posts (campus_id, created_at desc);

create table public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (post_id, user_id)
);

create table public.post_reposts (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table public.post_poll_votes (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  option_idx smallint not null,
  primary key (post_id, user_id)
);

-- ── Trends (short videos) ───────────────────────────────────────────────────────────────────
create table public.clips (
  id          uuid primary key default gen_random_uuid(),
  campus_id   text not null references public.campuses (id),
  author_id   uuid not null references public.profiles (id),
  caption     text not null default '',
  sound       text,
  video_low   text not null,                     -- storage paths: a light version for data saver
  video_high  text not null,
  poster_url  text,
  topics      text[] not null default '{}' check (topics <@ array['food', 'sports', 'music', 'study', 'campus']),
  vendor_id   uuid references public.vendors (id),
  removed_at  timestamptz,
  created_at  timestamptz not null default now()
);

create table public.clip_likes (
  clip_id uuid not null references public.clips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (clip_id, user_id)
);

create table public.clip_hidden (
  clip_id uuid not null references public.clips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  reason  text not null check (reason in ('not-interested', 'report')),
  primary key (clip_id, user_id)
);

-- Comments on posts and on clips (exactly one target), with one level of replies.
create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid references public.posts (id) on delete cascade,
  clip_id    uuid references public.clips (id) on delete cascade,
  parent_id  uuid references public.comments (id) on delete cascade,
  author_id  uuid not null references public.profiles (id),
  body       text not null check (length(body) between 1 and 2000),
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((post_id is null) <> (clip_id is null))
);

create table public.comment_likes (
  comment_id uuid not null references public.comments (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  primary key (comment_id, user_id)
);

-- ── Stories ─────────────────────────────────────────────────────────────────────────────────
create table public.stories (
  id         uuid primary key default gen_random_uuid(),
  campus_id  text not null references public.campuses (id),
  author_id  uuid not null references public.profiles (id),
  photo_url  text not null,
  label      text,
  expires_at timestamptz not null default now() + interval '24 hours',
  created_at timestamptz not null default now()
);

create table public.story_views (
  story_id uuid not null references public.stories (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (story_id, user_id)
);

-- ── People ──────────────────────────────────────────────────────────────────────────────────
create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

-- Reports of people, groups, posts, clips, comments, listings or orders, handled by the team.
create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  campus_id   text not null references public.campuses (id),
  reporter_id uuid not null references public.profiles (id),
  target_type text not null check (target_type in ('person', 'chat', 'post', 'clip', 'comment', 'listing', 'order', 'vendor')),
  target_id   text not null,
  reason      text not null,
  details     text,
  photo_url   text,
  status      text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  handled_by  uuid references public.profiles (id),
  created_at  timestamptz not null default now()
);
