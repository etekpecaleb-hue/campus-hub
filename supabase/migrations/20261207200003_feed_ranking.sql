-- Campus Hub · feed and Trends (3 of 3): the feeds.
--
--   For you                          feed_for(cursor)                ranked for each person, every score explained
--   Latest · Following · Spaces ·    feed_list(mode, cursor, tag)    newest first
--   #tag · Saved
--   Trending                         feed_list('trending')           the campus's hottest posts right now, ranked
--   Trends                           trends_for(cursor, topic)       short videos, by completion and freshness
--
-- Each returns {"items": [...], "next": <cursor or null>}; send `next` back for the following page.
-- A ranked feed keeps its order in a snapshot (feed_snapshots), so scrolling never repeats or skips
-- a post while likes move the scores; after the snapshot, older posts follow by time, and pull to
-- refresh (no cursor) ranks again. The weights live in feed_settings, so CaChi HQ can tune them
-- without a release; supabase/README.md → Feed explains each one.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- What a person's feeds may show them
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Not taken down; and unless it's their own: not under review, not by someone they blocked or who
-- blocked them, not by someone they muted. Never what they hid or reported. (Campus is checked by
-- the caller.) Plain SQL so the planner can inline it into the feed queries.
create function public.feed_post_shown(p public.posts, p_viewer uuid) returns boolean
language sql stable as $$
  select p.removed_at is null
     and (p.author_id = p_viewer
          or (p.hidden_at is null
              and not public.blocked_between(p_viewer, p.author_id)
              and not exists (select 1 from public.feed_mutes m where m.muter_id = p_viewer and m.muted_id = p.author_id)))
     and not exists (select 1 from public.post_hidden h where h.post_id = p.id and h.user_id = p_viewer)
$$;

create function public.feed_clip_shown(c public.clips, p_viewer uuid) returns boolean
language sql stable as $$
  select c.removed_at is null
     and (c.author_id = p_viewer
          or (c.hidden_at is null
              and not public.blocked_between(p_viewer, c.author_id)
              and not exists (select 1 from public.feed_mutes m where m.muter_id = p_viewer and m.muted_id = c.author_id)))
     and not exists (select 1 from public.clip_hidden h where h.clip_id = c.id and h.user_id = p_viewer)
$$;

-- A cursor's timestamp, to the microsecond.
create function public.feed_ts(p_at timestamptz) returns text
language sql stable as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
$$;

-- Diversity. Walks the items best first and fills pages of p_page places; an author who already
-- has p_cap places on the page waits for the next one (unless nobody else is left). Returns the
-- new order as positions in the input.
create function public.feed_diversify(p_authors uuid[], p_page int, p_cap int) returns int[]
language plpgsql immutable as $$
declare
  n int := coalesce(cardinality(p_authors), 0);
  used boolean[];
  picked int[] := '{}';
  on_page uuid[] := '{}';
  pick int;
  i int;
begin
  if n = 0 then return picked; end if;
  used := array_fill(false, array[n]);
  while cardinality(picked) < n loop
    pick := null;
    for i in 1..n loop
      if not used[i] and cardinality(array_positions(on_page, p_authors[i])) < p_cap then pick := i; exit; end if;
    end loop;
    if pick is null then
      for i in 1..n loop
        if not used[i] then pick := i; exit; end if;
      end loop;
    end if;
    used[pick] := true;
    picked := picked || pick;
    on_page := on_page || p_authors[pick];
    if cardinality(on_page) >= p_page then on_page := '{}'; end if;
  end loop;
  return picked;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Trending: what the campus is engaging with now
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Posts from the last trending_window_hours with at least trending_min_engagement, ranked by
-- engagement (likes + 3 x comments + 2 x reposts + votes / 2) that halves every
-- trending_half_life_hours. Never a post under review.
create function public.feed_trending(p_viewer uuid, p_campus text, p_limit int)
returns table (post_id uuid, rank int)
language sql stable security definer set search_path = public as $$
  with recent as (
    select p.id, p.created_at,
           (p.likes_count + 3 * p.comments_count + 2 * p.reposts_count + p.votes_count / 2.0)::double precision as engagement,
           greatest(extract(epoch from now() - p.created_at)::double precision / 3600.0, 0) as age_h
      from posts p
     where p.campus_id = p_campus and p.hidden_at is null and feed_post_shown(p, p_viewer)
       and p.created_at > now() - make_interval(hours => greatest(feed_setting('trending_window_hours', 48), 1)::int)
  ), hot as (
    select id, created_at,
           engagement * power(2::double precision, -age_h / greatest(feed_setting('trending_half_life_hours', 12), 0.1)) as heat
      from recent
     where engagement >= feed_setting('trending_min_engagement', 3)
  )
  select id, (row_number() over (order by heat desc, created_at desc, id))::int
    from hot
   order by heat desc, created_at desc, id
   limit greatest(coalesce(p_limit, 0), 0)
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- For you
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Ranks the newest feed_candidates posts of the last feed_window_days for one person, keeps the
-- best feed_snapshot_size in a diversified order, and returns the snapshot. Each post's score is
-- the sum of the terms below; `reasons` lists the terms that counted, with their points.
create function public.feed_build_foryou(p_viewer uuid, p_campus text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  w_following  double precision := feed_setting('w_following', 3);
  w_space      double precision := feed_setting('w_space', 1.5);
  w_department double precision := feed_setting('w_department', 0.8);
  w_level      double precision := feed_setting('w_level', 0.3);
  w_official   double precision := feed_setting('w_official', 1);
  w_self       double precision := feed_setting('w_self', 1);
  w_promoted   double precision := feed_setting('w_promoted', 0.5);
  w_recency    double precision := feed_setting('w_recency', 4);
  half_life    double precision := greatest(feed_setting('recency_half_life_hours', 12), 0.1);
  w_engagement double precision := feed_setting('w_engagement', 1.5);
  eng_ref      double precision := greatest(feed_setting('engagement_ref', 500), 1);
  window_days  int := greatest(feed_setting('feed_window_days', 14), 1)::int;
  n_candidates int := greatest(feed_setting('feed_candidates', 400), 1)::int;
  n_keep       int := greatest(feed_setting('feed_snapshot_size', 200), 1)::int;
  page_len     int := greatest(feed_setting('page_size', 20), 1)::int;
  cap          int := greatest(feed_setting('author_cap_per_page', 2), 1)::int;
  my_dept      uuid := coalesce((select department_id from student_records where user_id = p_viewer),
                                (select department_id from staff_records where user_id = p_viewer));
  my_level     text := (select level from student_records where user_id = p_viewer);
  badges uuid[];
  ids uuid[];
  authors uuid[];
  scores double precision[];
  why jsonb[];
  snap uuid;
begin
  select coalesce(array_agg(t.post_id order by t.rank), '{}') into badges
    from feed_trending(p_viewer, p_campus, feed_setting('trending_badges', 5)::int) t;

  with cand as (
    select p.id, p.author_id, p.community_id, p.kind, p.promoted, p.created_at,
           (p.likes_count + 3 * p.comments_count + 2 * p.reposts_count + p.votes_count / 2.0)::double precision as engagement
      from posts p
     where p.campus_id = p_campus and feed_post_shown(p, p_viewer)
       and p.created_at > now() - make_interval(days => window_days)
     order by p.created_at desc
     limit n_candidates
  ), facts as (
    select c.*,
           c.author_id = p_viewer as own,
           exists (select 1 from follows f where f.follower_id = p_viewer and f.followee_id = c.author_id) as followed,
           (c.community_id is not null
            and exists (select 1 from community_members m where m.community_id = c.community_id and m.user_id = p_viewer)) as in_space,
           coalesce(my_dept = coalesce((select s.department_id from student_records s where s.user_id = c.author_id),
                                       (select st.department_id from staff_records st where st.user_id = c.author_id)), false) as same_dept,
           coalesce(my_level = (select s.level from student_records s where s.user_id = c.author_id), false) as same_level,
           (c.kind = 'announcement'
            or exists (select 1 from user_roles r where r.user_id = c.author_id and r.campus_id = p_campus
                        and r.role in ('ictc', 'sug_ug', 'sug_pg', 'ops'))) as is_official,
           greatest(extract(epoch from now() - c.created_at)::double precision / 3600.0, 0) as age_h
      from cand c
  ), parts as (
    select f.id, f.author_id, f.created_at,
           case when f.followed and not f.own then w_following else 0 end as r_following,
           case when f.in_space then w_space else 0 end as r_space,
           case when f.same_dept and not f.own then w_department else 0 end as r_department,
           case when f.same_level and not f.own then w_level else 0 end as r_level,
           case when f.is_official then w_official else 0 end as r_official,
           case when f.own then w_self else 0 end as r_self,
           case when f.promoted then w_promoted else 0 end as r_promoted,
           w_recency * power(2::double precision, -f.age_h / half_life) as r_recency,
           w_engagement * ln(1 + f.engagement) / ln(1 + eng_ref) as r_engagement
      from facts f
  ), scored as (
    select x.id, x.author_id, x.created_at,
           x.r_following + x.r_space + x.r_department + x.r_level + x.r_official + x.r_self + x.r_promoted
             + x.r_recency + x.r_engagement as score,
           jsonb_strip_nulls(jsonb_build_object(
             'following',  nullif(round(x.r_following::numeric, 2), 0),
             'space',      nullif(round(x.r_space::numeric, 2), 0),
             'department', nullif(round(x.r_department::numeric, 2), 0),
             'level',      nullif(round(x.r_level::numeric, 2), 0),
             'official',   nullif(round(x.r_official::numeric, 2), 0),
             'self',       nullif(round(x.r_self::numeric, 2), 0),
             'promoted',   nullif(round(x.r_promoted::numeric, 2), 0),
             'recency',    round(x.r_recency::numeric, 2),
             'engagement', nullif(round(x.r_engagement::numeric, 2), 0))) as reasons
      from parts x
     order by score desc, x.created_at desc, x.id
     limit n_keep
  )
  select array_agg(s.id order by s.score desc, s.created_at desc, s.id),
         array_agg(s.author_id order by s.score desc, s.created_at desc, s.id),
         array_agg(s.score order by s.score desc, s.created_at desc, s.id),
         array_agg(s.reasons order by s.score desc, s.created_at desc, s.id)
    into ids, authors, scores, why
    from scored s;

  insert into feed_snapshots (user_id, kind, size) values (p_viewer, 'foryou', coalesce(cardinality(ids), 0))
  returning id into snap;
  if coalesce(cardinality(ids), 0) > 0 then
    insert into feed_snapshot_items (snapshot_id, pos, post_id, score, reasons, badge)
    select snap, o.pos, ids[o.idx], scores[o.idx], why[o.idx], array_position(badges, ids[o.idx])
      from unnest(feed_diversify(authors, page_len, cap)) with ordinality as o (idx, pos);
  end if;

  -- A person keeps their three latest snapshots of a kind.
  delete from feed_snapshots s
   where s.user_id = p_viewer and s.kind = 'foryou' and s.id <> snap
     and s.id not in (select k.id from feed_snapshots k where k.user_id = p_viewer and k.kind = 'foryou'
                       order by k.created_at desc, k.id limit 3);
  return snap;
end $$;

create function public.feed_for(p_cursor text default null, p_limit int default 20) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  campus text := my_campus();
  lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
  snap feed_snapshots;
  snap_id uuid;
  phase text := 'r';
  after_pos int := 0;
  before_at timestamptz;
  before_id uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  items jsonb := '[]';
  more jsonb := '[]';
  got int := 0;
  got_x int := 0;
  last_pos int;
  last_at timestamptz;
  last_id uuid;
  badges uuid[];
begin
  if me is null or campus is null then raise exception 'sign_in_required'; end if;
  if not feature_on(campus, 'feed') then
    return jsonb_build_object('items', '[]'::jsonb, 'next', null, 'off', true);
  end if;

  if p_cursor is null then
    snap_id := feed_build_foryou(me, campus);
  else
    begin
      phase := split_part(p_cursor, '|', 1);
      snap_id := split_part(p_cursor, '|', 2)::uuid;
      if phase = 'r' then
        after_pos := split_part(p_cursor, '|', 3)::int;
      elsif phase = 'x' then
        before_at := split_part(p_cursor, '|', 3)::timestamptz;
        before_id := split_part(p_cursor, '|', 4)::uuid;
      else
        raise exception 'bad_cursor';
      end if;
    exception when others then
      raise exception 'bad_cursor';
    end;
  end if;
  select * into snap from feed_snapshots where id = snap_id and user_id = me and kind = 'foryou';
  if snap.id is null then raise exception 'cursor_expired'; end if;

  -- 1. The snapshot in its order, skipping what left since (hidden, reported, blocked, muted).
  if phase = 'r' then
    with page as (
      select i.pos, i.post_id, i.score, i.reasons, i.badge
        from feed_snapshot_items i
        join posts p on p.id = i.post_id
       where i.snapshot_id = snap.id and i.pos > after_pos and feed_post_shown(p, me)
       order by i.pos
       limit lim
    )
    select coalesce(jsonb_agg(feed_post_json(p, me) || jsonb_strip_nulls(jsonb_build_object(
             'score', round(g.score::numeric, 3), 'reasons', g.reasons, 'trending_rank', g.badge)) order by g.pos), '[]'::jsonb),
           count(*), max(g.pos)
      into items, got, last_pos
      from page g join posts p on p.id = g.post_id;
    if got = lim then
      return jsonb_build_object('items', items, 'next', 'r|' || snap.id || '|' || last_pos);
    end if;
    before_at := snap.created_at;
  end if;

  -- 2. Then older posts by time (and any the snapshot left out), never one it already showed.
  select coalesce(array_agg(t.post_id order by t.rank), '{}') into badges
    from feed_trending(me, campus, feed_setting('trending_badges', 5)::int) t;
  with older as (
    select p.id, p.created_at
      from posts p
     where p.campus_id = campus and feed_post_shown(p, me)
       and (p.created_at, p.id) < (before_at, before_id)
       and not exists (select 1 from feed_snapshot_items i where i.snapshot_id = snap.id and i.post_id = p.id)
     order by p.created_at desc, p.id desc
     limit lim - got
  )
  select coalesce(jsonb_agg(feed_post_json(p, me) || jsonb_strip_nulls(jsonb_build_object('trending_rank', array_position(badges, p.id)))
           order by o.created_at desc, o.id desc), '[]'::jsonb),
         count(*),
         (array_agg(o.created_at order by o.created_at, o.id))[1],
         (array_agg(o.id order by o.created_at, o.id))[1]
    into more, got_x, last_at, last_id
    from older o join posts p on p.id = o.id;

  return jsonb_build_object('items', items || more,
    'next', case when got_x > 0 and got_x = lim - got then 'x|' || snap.id || '|' || feed_ts(last_at) || '|' || last_id end);
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Latest, Following, Spaces, a hashtag, Saved, and Trending
-- ════════════════════════════════════════════════════════════════════════════════════════════

--   latest     every post on the campus
--   following  people you follow, and you
--   spaces     posts in spaces (communities) you belong to
--   tag        posts using a hashtag (p_tag, with or without #)
--   saved      posts you saved
--   trending   up to trending_list_size posts, hottest first, each with its rank (one page)
create function public.feed_list(p_mode text, p_cursor text default null, p_limit int default 20, p_tag text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  campus text := my_campus();
  lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_tag text := lower(ltrim(btrim(coalesce(p_tag, '')), '#'));
  before_at timestamptz := 'infinity';
  before_id uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  badges uuid[];
  items jsonb;
  got int;
  last_at timestamptz;
  last_id uuid;
begin
  if me is null or campus is null then raise exception 'sign_in_required'; end if;
  if p_mode is null or p_mode not in ('latest', 'following', 'spaces', 'tag', 'saved', 'trending') then
    raise exception 'bad_mode';
  end if;
  if p_mode = 'tag' and v_tag !~ '^[a-z0-9_]{2,40}$' then raise exception 'bad_tag'; end if;
  if not feature_on(campus, 'feed') then
    return jsonb_build_object('items', '[]'::jsonb, 'next', null, 'off', true);
  end if;

  if p_mode = 'trending' then
    select coalesce(jsonb_agg(feed_post_json(p, me) || jsonb_build_object('trending_rank', t.rank) order by t.rank), '[]'::jsonb)
      into items
      from feed_trending(me, campus, feed_setting('trending_list_size', 30)::int) t
      join posts p on p.id = t.post_id;
    return jsonb_build_object('items', items, 'next', null);
  end if;

  if p_cursor is not null then
    begin
      if split_part(p_cursor, '|', 1) <> 'k' then raise exception 'bad_cursor'; end if;
      before_at := split_part(p_cursor, '|', 2)::timestamptz;
      before_id := split_part(p_cursor, '|', 3)::uuid;
    exception when others then
      raise exception 'bad_cursor';
    end;
  end if;

  select coalesce(array_agg(t.post_id order by t.rank), '{}') into badges
    from feed_trending(me, campus, feed_setting('trending_badges', 5)::int) t;

  with page as (
    select p.id, p.created_at
      from posts p
     where p.campus_id = campus and feed_post_shown(p, me)
       and (p.created_at, p.id) < (before_at, before_id)
       and case p_mode
             when 'latest' then true
             when 'following' then p.author_id = me
               or exists (select 1 from follows f where f.follower_id = me and f.followee_id = p.author_id)
             when 'spaces' then p.community_id is not null
               and exists (select 1 from community_members m where m.community_id = p.community_id and m.user_id = me)
             when 'tag' then exists (select 1 from hashtag_uses u where u.post_id = p.id and u.tag = v_tag)
             when 'saved' then exists (select 1 from post_saves s where s.post_id = p.id and s.user_id = me)
             else false
           end
     order by p.created_at desc, p.id desc
     limit lim
  )
  select coalesce(jsonb_agg(feed_post_json(p, me) || jsonb_strip_nulls(jsonb_build_object('trending_rank', array_position(badges, p.id)))
           order by g.created_at desc, g.id desc), '[]'::jsonb),
         count(*),
         (array_agg(g.created_at order by g.created_at, g.id))[1],
         (array_agg(g.id order by g.created_at, g.id))[1]
    into items, got, last_at, last_id
    from page g join posts p on p.id = g.id;

  return jsonb_build_object('items', items, 'next', case when got = lim then 'k|' || feed_ts(last_at) || '|' || last_id end);
end $$;

-- One post (a shared link, an alert, a new post after create_post).
create function public.post_get(p_post uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p posts;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into p from posts where id = p_post;
  if p.id is null or not post_visible(p_post) then raise exception 'not_found'; end if;
  return feed_post_json(p, auth.uid());
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Trends
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Ranks the campus's clips for one person (a topic, or all): smoothed completion rate, freshness,
-- engagement (likes + 2 x comments + 3 x shares), people they follow, their own new clip first,
-- and clips they've already watched pushed down. Campus first: today every clip comes from their
-- own campus (a network tier across campuses is a decision for later; see the README).
create function public.feed_build_trends(p_viewer uuid, p_campus text, p_topic text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t_completion double precision := feed_setting('t_completion', 3);
  t_recency    double precision := feed_setting('t_recency', 2);
  t_half       double precision := greatest(feed_setting('t_recency_half_life_hours', 24), 0.1);
  t_engagement double precision := feed_setting('t_engagement', 1);
  t_eng_ref    double precision := greatest(feed_setting('t_engagement_ref', 2000), 1);
  t_following  double precision := feed_setting('t_following', 0.5);
  t_seen       double precision := feed_setting('t_seen_factor', 0.25);
  t_self       double precision := feed_setting('t_self', 6);
  prior_views  double precision := greatest(feed_setting('completion_prior_views', 5), 0);
  prior_rate   double precision := least(greatest(feed_setting('completion_prior_rate', 0.4), 0), 1);
  window_days  int := greatest(feed_setting('t_window_days', 30), 1)::int;
  n_candidates int := greatest(feed_setting('t_candidates', 300), 1)::int;
  n_keep       int := greatest(feed_setting('t_snapshot_size', 150), 1)::int;
  page_len     int := greatest(feed_setting('t_page_size', 10), 1)::int;
  cap          int := greatest(feed_setting('t_author_cap_per_page', 2), 1)::int;
  ids uuid[];
  authors uuid[];
  scores double precision[];
  why jsonb[];
  snap uuid;
begin
  with cand as (
    select c.id, c.author_id, c.created_at, c.views_count, c.completions_count,
           (c.likes_count + 2 * c.comments_count + 3 * c.shares_count)::double precision as engagement
      from clips c
     where c.campus_id = p_campus and feed_clip_shown(c, p_viewer)
       and (p_topic = 'all' or p_topic = any (c.topics))
       and c.created_at > now() - make_interval(days => window_days)
     order by c.created_at desc
     limit n_candidates
  ), facts as (
    select k.*,
           k.author_id = p_viewer as own,
           exists (select 1 from follows f where f.follower_id = p_viewer and f.followee_id = k.author_id) as followed,
           exists (select 1 from clip_views v where v.clip_id = k.id and v.user_id = p_viewer) as watched,
           coalesce((k.completions_count + prior_views * prior_rate) / nullif(k.views_count + prior_views, 0), prior_rate) as completion,
           greatest(extract(epoch from now() - k.created_at)::double precision / 3600.0, 0) as age_h
      from cand k
  ), parts as (
    select f.id, f.author_id, f.created_at,
           f.watched and not f.own as seen,
           t_completion * f.completion as r_completion,
           t_recency * power(2::double precision, -f.age_h / t_half) as r_recency,
           t_engagement * ln(1 + f.engagement) / ln(1 + t_eng_ref) as r_engagement,
           case when f.followed and not f.own then t_following else 0 end as r_following,
           case when f.own and f.age_h < 24 then t_self else 0 end as r_self
      from facts f
  ), scored as (
    select x.id, x.author_id, x.created_at,
           (x.r_completion + x.r_recency + x.r_engagement + x.r_following + x.r_self)
             * case when x.seen then t_seen else 1 end as score,
           jsonb_strip_nulls(jsonb_build_object(
             'completion', round(x.r_completion::numeric, 2),
             'recency',    round(x.r_recency::numeric, 2),
             'engagement', nullif(round(x.r_engagement::numeric, 2), 0),
             'following',  nullif(round(x.r_following::numeric, 2), 0),
             'self',       nullif(round(x.r_self::numeric, 2), 0),
             'seen',       case when x.seen then t_seen end)) as reasons
      from parts x
     order by score desc, x.created_at desc, x.id
     limit n_keep
  )
  select array_agg(s.id order by s.score desc, s.created_at desc, s.id),
         array_agg(s.author_id order by s.score desc, s.created_at desc, s.id),
         array_agg(s.score order by s.score desc, s.created_at desc, s.id),
         array_agg(s.reasons order by s.score desc, s.created_at desc, s.id)
    into ids, authors, scores, why
    from scored s;

  insert into feed_snapshots (user_id, kind, topic, size) values (p_viewer, 'trends', p_topic, coalesce(cardinality(ids), 0))
  returning id into snap;
  if coalesce(cardinality(ids), 0) > 0 then
    insert into feed_snapshot_items (snapshot_id, pos, clip_id, score, reasons)
    select snap, o.pos, ids[o.idx], scores[o.idx], why[o.idx]
      from unnest(feed_diversify(authors, page_len, cap)) with ordinality as o (idx, pos);
  end if;
  delete from feed_snapshots s
   where s.user_id = p_viewer and s.kind = 'trends' and s.id <> snap
     and s.id not in (select k.id from feed_snapshots k where k.user_id = p_viewer and k.kind = 'trends'
                       order by k.created_at desc, k.id limit 3);
  return snap;
end $$;

-- The Trends feed. Topics: all, following (newest first), food, sports, music, study, campus.
create function public.trends_for(p_cursor text default null, p_limit int default 10, p_topic text default 'all') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  campus text := my_campus();
  lim int := least(greatest(coalesce(p_limit, 10), 1), 30);
  v_topic text := coalesce(nullif(btrim(p_topic), ''), 'all');
  snap feed_snapshots;
  snap_id uuid;
  phase text := 'r';
  after_pos int := 0;
  before_at timestamptz := 'infinity';
  before_id uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  items jsonb := '[]';
  more jsonb := '[]';
  got int := 0;
  got_x int := 0;
  last_pos int;
  last_at timestamptz;
  last_id uuid;
begin
  if me is null or campus is null then raise exception 'sign_in_required'; end if;
  if v_topic not in ('all', 'following', 'food', 'sports', 'music', 'study', 'campus') then raise exception 'bad_topic'; end if;
  if not feature_on(campus, 'trends') then
    return jsonb_build_object('items', '[]'::jsonb, 'next', null, 'off', true);
  end if;

  -- Following: the people you follow, newest first.
  if v_topic = 'following' then
    if p_cursor is not null then
      begin
        if split_part(p_cursor, '|', 1) <> 'k' then raise exception 'bad_cursor'; end if;
        before_at := split_part(p_cursor, '|', 2)::timestamptz;
        before_id := split_part(p_cursor, '|', 3)::uuid;
      exception when others then
        raise exception 'bad_cursor';
      end;
    end if;
    with page as (
      select c.id, c.created_at
        from clips c
       where c.campus_id = campus and feed_clip_shown(c, me)
         and exists (select 1 from follows f where f.follower_id = me and f.followee_id = c.author_id)
         and (c.created_at, c.id) < (before_at, before_id)
       order by c.created_at desc, c.id desc
       limit lim
    )
    select coalesce(jsonb_agg(feed_clip_json(c, me) order by g.created_at desc, g.id desc), '[]'::jsonb),
           count(*),
           (array_agg(g.created_at order by g.created_at, g.id))[1],
           (array_agg(g.id order by g.created_at, g.id))[1]
      into items, got, last_at, last_id
      from page g join clips c on c.id = g.id;
    return jsonb_build_object('items', items, 'next', case when got = lim then 'k|' || feed_ts(last_at) || '|' || last_id end);
  end if;

  if p_cursor is null then
    snap_id := feed_build_trends(me, campus, v_topic);
  else
    begin
      phase := split_part(p_cursor, '|', 1);
      snap_id := split_part(p_cursor, '|', 2)::uuid;
      if phase = 'r' then
        after_pos := split_part(p_cursor, '|', 3)::int;
      elsif phase = 'x' then
        before_at := split_part(p_cursor, '|', 3)::timestamptz;
        before_id := split_part(p_cursor, '|', 4)::uuid;
      else
        raise exception 'bad_cursor';
      end if;
    exception when others then
      raise exception 'bad_cursor';
    end;
  end if;
  select * into snap from feed_snapshots where id = snap_id and user_id = me and kind = 'trends';
  if snap.id is null then raise exception 'cursor_expired'; end if;
  v_topic := coalesce(snap.topic, 'all');

  if phase = 'r' then
    with page as (
      select i.pos, i.clip_id, i.score, i.reasons
        from feed_snapshot_items i
        join clips c on c.id = i.clip_id
       where i.snapshot_id = snap.id and i.pos > after_pos and feed_clip_shown(c, me)
       order by i.pos
       limit lim
    )
    select coalesce(jsonb_agg(feed_clip_json(c, me) || jsonb_build_object('score', round(g.score::numeric, 3), 'reasons', g.reasons)
             order by g.pos), '[]'::jsonb),
           count(*), max(g.pos)
      into items, got, last_pos
      from page g join clips c on c.id = g.clip_id;
    if got = lim then
      return jsonb_build_object('items', items, 'next', 'r|' || snap.id || '|' || last_pos);
    end if;
    before_at := snap.created_at;
  end if;

  with older as (
    select c.id, c.created_at
      from clips c
     where c.campus_id = campus and feed_clip_shown(c, me)
       and (v_topic = 'all' or v_topic = any (c.topics))
       and (c.created_at, c.id) < (before_at, before_id)
       and not exists (select 1 from feed_snapshot_items i where i.snapshot_id = snap.id and i.clip_id = c.id)
     order by c.created_at desc, c.id desc
     limit lim - got
  )
  select coalesce(jsonb_agg(feed_clip_json(c, me) order by o.created_at desc, o.id desc), '[]'::jsonb),
         count(*),
         (array_agg(o.created_at order by o.created_at, o.id))[1],
         (array_agg(o.id order by o.created_at, o.id))[1]
    into more, got_x, last_at, last_id
    from older o join clips c on c.id = o.id;

  return jsonb_build_object('items', items || more,
    'next', case when got_x > 0 and got_x = lim - got then 'x|' || snap.id || '|' || feed_ts(last_at) || '|' || last_id end);
end $$;

-- One clip (Trends opened at a clip: /trends?start=…).
create function public.clip_get(p_clip uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c clips;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into c from clips where id = p_clip;
  if c.id is null or not clip_visible(p_clip) then raise exception 'not_found'; end if;
  return feed_clip_json(c, auth.uid());
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Grants
-- ════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare f text;
begin
  foreach f in array array[
    'public.feed_post_shown(public.posts, uuid)',
    'public.feed_clip_shown(public.clips, uuid)',
    'public.feed_diversify(uuid[], int, int)',
    'public.feed_trending(uuid, text, int)',
    'public.feed_build_foryou(uuid, text)',
    'public.feed_build_trends(uuid, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;

  foreach f in array array[
    'public.feed_for(text, int)',
    'public.feed_list(text, text, int, text)',
    'public.post_get(uuid)',
    'public.trends_for(text, int, text)',
    'public.clip_get(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
