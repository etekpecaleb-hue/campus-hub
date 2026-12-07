-- Campus Hub · feed and Trends (2 of 3): what the app calls. Posting, likes, polls, comments,
-- follows, stories, Trends views, reports, and the alerts they send.
--
-- Every action runs as the signed-in person (auth.uid()), checks they can see what they act on
-- (campus, blocks, review), applies the rate limits in feed_settings, and is safe to repeat:
-- set_post_like(post, true) twice is one like. The app sends the state it wants (optimistic UI),
-- never a toggle, so a retry can't undo itself.
--
-- Alerts (category `social`) are gathered while unread: the first like on a post is one
-- notification and one push; the next likes rewrite that same inbox row ("Amaka and 12 others
-- liked your post") without another push, until it's read or a day old. Milestones (10, 50, 100,
-- 500, 1,000… likes) get their own alert, once each.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Who is acting
-- ════════════════════════════════════════════════════════════════════════════════════════════
create function public.feed_actor() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or my_campus() is null then raise exception 'sign_in_required'; end if;
  if is_suspended(me) then raise exception 'suspended'; end if;
  return me;
end $$;

-- Posting (posts, stories): verified students and staff, the campus team, and a store's owner or
-- manager posting for their store. Not while CaChi HQ has the feed switched off for the campus.
create function public.feed_may_publish(p_vendor uuid default null) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not feature_on(my_campus(), 'feed') then raise exception 'feature_off'; end if;
  if not (has_role('student') or has_role('staff') or is_ops()
          or (p_vendor is not null and is_vendor_member(p_vendor, array['owner', 'manager']::vendor_role[]))) then
    raise exception 'verified_students_and_staff_only';
  end if;
end $$;

-- A media ref the person uploaded to their own folder of the campus's private post photos
-- (lib/media: posts/<campus>/<owner>/<file>), and that is really there.
create function public.feed_own_photo(p_ref text, p_user uuid, p_campus text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_ref, '') <> ''
     and starts_with(p_ref, 'posts/' || p_campus || '/' || p_user::text || '/')
     and p_ref !~ '\.\.'
     and exists (select 1 from storage.objects o where o.bucket_id = 'posts' and o.name = substr(p_ref, 7))
$$;

-- “The first line of a text…”, for alerts.
create function public.feed_snippet(p_text text, p_max int default 80) returns text
language sql immutable as $$
  select case
    when coalesce(btrim(p_text), '') = '' then null
    when length(split_part(btrim(p_text), E'\n', 1)) <= p_max then '“' || split_part(btrim(p_text), E'\n', 1) || '”'
    else '“' || rtrim(left(split_part(btrim(p_text), E'\n', 1), p_max - 1)) || '…”'
  end
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- What the app reads: people, posts, clips (as JSON the app maps to its own types)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- A person as the feed shows them: name, @handle, photo (a media ref), a badge, and a line such as
-- "Computer Science · 300L". Never a phone number or email.
create function public.feed_author(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p.id,
    'name', coalesce(nullif(trim(p.first_name || ' ' || p.last_name), ''), 'Campus Hub member'),
    'handle', case when coalesce(p.handle, '') <> '' then '@' || ltrim(p.handle, '@') end,
    'avatar', p.avatar_url,
    'badge', case when exists (select 1 from user_roles r where r.user_id = p.id and r.campus_id = p.campus_id
                               and r.role in ('ictc', 'sug_ug', 'sug_pg', 'ops')) then 'official' end,
    'meta', coalesce(
      (select d.name || ' · ' || s.level from student_records s join departments d on d.id = s.department_id where s.user_id = p.id),
      (select nullif(concat_ws(' · ', st.position, d.name), '') from staff_records st left join departments d on d.id = st.department_id where st.user_id = p.id),
      '')
  ))
  from profiles p where p.id = p_user
$$;

-- A poll with its counts, your vote (0-based) and whether it has closed.
create function public.feed_poll_json(p public.posts, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when p.poll is null then null else jsonb_strip_nulls(jsonb_build_object(
    'question', p.poll ->> 'question',
    'options', (select jsonb_agg(jsonb_build_object('label', o.value ->> 'label', 'votes', coalesce(v.n, 0)) order by o.i)
                  from jsonb_array_elements(p.poll -> 'options') with ordinality as o (value, i)
                  left join (select option_idx, count(*)::int as n from post_poll_votes where post_id = p.id group by option_idx) v
                    on v.option_idx = o.i - 1),
    'ends_at', p.poll ->> 'ends_at',
    'total', p.votes_count,
    'mine', (select option_idx from post_poll_votes where post_id = p.id and user_id = p_viewer),
    'closed', case when (p.poll ->> 'ends_at')::timestamptz <= now() then true end
  )) end
$$;

create function public.feed_post_json(p public.posts, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p.id,
    'author', feed_author(p.author_id) || case when p.vendor_id is not null then '{"badge": "vendor"}'::jsonb else '{}'::jsonb end,
    'created_at', p.created_at,
    'space', p.space,
    'community_id', p.community_id,
    'kind', p.kind,
    'body', p.body,
    'media', case
      when p.media ->> 'kind' = 'video' then p.media || coalesce((
        select jsonb_strip_nulls(jsonb_build_object('poster', c.poster_url, 'views', c.views_count))
          from clips c where c.id::text = p.media ->> 'clipId'), '{}'::jsonb)
      else p.media end,
    'poll', feed_poll_json(p, p_viewer),
    'event', (select jsonb_build_object('id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'venue', e.venue,
                'price_kobo', coalesce((select min(t.price_kobo) from ticket_tiers t where t.event_id = e.id), 0),
                'going', (select coalesce(sum(t.qty), 0) from tickets t where t.event_id = e.id and t.status in ('valid', 'used')))
                from events e where e.id = p.event_id),
    'listing', (select jsonb_build_object('id', l.id, 'title', l.title, 'price_kobo', l.price_kobo, 'condition', l.condition)
                  from listings l where l.id = p.listing_id and l.removed_at is null),
    'vendor_id', p.vendor_id,
    'promoted', case when p.promoted then true end,
    'likes', p.likes_count,
    'comments', p.comments_count,
    'reposts', p.reposts_count,
    'liked', exists (select 1 from post_likes x where x.post_id = p.id and x.user_id = p_viewer),
    'saved', exists (select 1 from post_saves x where x.post_id = p.id and x.user_id = p_viewer),
    'reposted', exists (select 1 from post_reposts x where x.post_id = p.id and x.user_id = p_viewer),
    'mine', p.author_id = p_viewer,
    'under_review', case when p.hidden_at is not null then true end,
    'top_comment', (select jsonb_build_object('author', feed_author(c.author_id), 'body', c.body)
                      from comments c
                     where c.post_id = p.id and c.parent_id is null and c.removed_at is null and c.hidden_at is null
                       and not blocked_between(p_viewer, c.author_id)
                     order by c.likes_count desc, c.created_at
                     limit 1)
  ))
$$;

create function public.feed_clip_json(c public.clips, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', c.id,
    'author', feed_author(c.author_id) || case when c.vendor_id is not null then '{"badge": "vendor"}'::jsonb else '{}'::jsonb end,
    'created_at', c.created_at,
    'caption', c.caption,
    'sound', c.sound,
    'video', jsonb_build_object('low', c.video_low, 'high', c.video_high),
    'poster', c.poster_url,
    'topics', to_jsonb(c.topics),
    'vendor_id', c.vendor_id,
    'likes', c.likes_count,
    'comments', c.comments_count,
    'shares', c.shares_count,
    'views', c.views_count,
    'liked', exists (select 1 from clip_likes x where x.clip_id = c.id and x.user_id = p_viewer),
    'saved', exists (select 1 from clip_saves x where x.clip_id = c.id and x.user_id = p_viewer),
    'mine', c.author_id = p_viewer,
    'top_comment', (select jsonb_build_object('author', feed_author(k.author_id), 'body', k.body)
                      from comments k
                     where k.clip_id = c.id and k.parent_id is null and k.removed_at is null and k.hidden_at is null
                       and not blocked_between(p_viewer, k.author_id)
                     order by k.likes_count desc, k.created_at
                     limit 1)
  ))
$$;

-- A post's or clip's comments: the top ones (most liked, then oldest) with their replies, flat
-- (each reply names its parent). Hidden for you: people you blocked or who blocked you, and
-- comments you reported.
create function public.comments_for(p_post uuid default null, p_clip uuid default null, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in_required'; end if;
  if (p_post is null) = (p_clip is null) then raise exception 'one_target'; end if;
  if (p_post is not null and not post_visible(p_post)) or (p_clip is not null and not clip_visible(p_clip)) then
    raise exception 'not_found';
  end if;
  return coalesce((
    with visible as (
      select c.* from comments c
       where (c.post_id = p_post or c.clip_id = p_clip)
         and (c.author_id = me or (c.removed_at is null and c.hidden_at is null and not blocked_between(me, c.author_id)))
         and not exists (select 1 from reports r where r.reporter_id = me and r.target_type = 'comment' and r.target_id = c.id::text)
    ), tops as (
      select * from visible where parent_id is null
       order by likes_count desc, created_at
       limit least(greatest(coalesce(p_limit, 100), 1), 200)
    ), chosen as (
      select * from tops
      union all
      select v.* from visible v join tops t on v.parent_id = t.id
    )
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'id', c.id, 'parent_id', c.parent_id, 'author', feed_author(c.author_id), 'body', c.body,
             'created_at', c.created_at, 'likes', c.likes_count,
             'liked', exists (select 1 from comment_likes l where l.comment_id = c.id and l.user_id = me),
             'mine', c.author_id = me))
           order by (c.parent_id is not null), case when c.parent_id is null then -c.likes_count else 0 end, c.created_at)
      from chosen c
  ), '[]'::jsonb);
end $$;

-- Stories for the row at the top of the feed: one entry per person with live stories on your
-- campus (yours first, then ones you haven't watched, then people you follow, newest first).
create function public.stories_for() returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as id, my_campus() as campus),
  live as (
    select s.* from stories s, me
     where s.campus_id = me.campus and s.expires_at > now()
       and (s.author_id = me.id
            or (not blocked_between(me.id, s.author_id)
                and not exists (select 1 from feed_mutes m where m.muter_id = me.id and m.muted_id = s.author_id)))
  ), seen as (
    select l.*, exists (select 1 from story_views v, me where v.story_id = l.id and v.user_id = me.id) as watched from live l
  ), by_author as (
    select author_id,
           jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', id, 'photo', photo_url, 'label', label,
             'created_at', created_at, 'expires_at', expires_at, 'seen', watched)) order by created_at) as items,
           bool_and(watched) as all_seen,
           max(created_at) as latest
      from seen group by author_id
  ), ranked as (
    select g.*, g.author_id = me.id as mine,
           exists (select 1 from follows f where f.follower_id = me.id and f.followee_id = g.author_id) as followed
      from by_author g, me
     order by mine desc, all_seen, followed desc, latest desc
     limit 60
  )
  select coalesce(jsonb_agg(jsonb_build_object('author', feed_author(r.author_id), 'stories', r.items, 'seen', r.all_seen, 'mine', r.mine)
           order by r.mine desc, r.all_seen, r.followed desc, r.latest desc), '[]'::jsonb)
    from ranked r
$$;

-- "Trending at RSU": hashtags by their decayed score, with how many posts used them this week.
-- A tag needs tag_min_authors different people, so one account can't make it trend alone.
create function public.trending_hashtags(p_limit int default 6) returns jsonb
language sql stable security definer set search_path = public as $$
  with t as (
    select h.tag, h.display, hashtag_score(h.score, h.score_at) as score,
           (select count(*) from hashtag_uses u where u.campus_id = h.campus_id and u.tag = h.tag and u.created_at > now() - interval '7 days') as uses,
           (select count(distinct u.author_id) from hashtag_uses u where u.campus_id = h.campus_id and u.tag = h.tag and u.created_at > now() - interval '7 days') as authors
      from hashtags h
     where h.campus_id = my_campus() and h.last_used_at > now() - interval '7 days'
  ), top as (
    select * from t
     where authors >= feed_setting('tag_min_authors', 2) and score > 0.01
     order by score desc, uses desc, tag
     limit least(greatest(coalesce(p_limit, 6), 1), 20)
  )
  select coalesce(jsonb_agg(jsonb_build_object('tag', '#' || display, 'posts', uses, 'score', round(score::numeric, 3))
           order by score desc, uses desc, tag), '[]'::jsonb)
    from top
$$;

-- "Who to follow": verified people on your campus you don't follow, by department, level, people
-- you follow following them, and how many follow them.
create function public.follow_suggestions(p_limit int default 4) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (
    select auth.uid() as id, my_campus() as campus,
           coalesce((select department_id from student_records where user_id = auth.uid()),
                    (select department_id from staff_records where user_id = auth.uid())) as dept,
           (select level from student_records where user_id = auth.uid()) as lvl
  ), cand as (
    select p.id,
           coalesce(coalesce(s.department_id, st.department_id) = me.dept, false) as same_dept,
           coalesce(s.level = me.lvl, false) as same_level,
           (select count(*) from follows f join follows mine on mine.followee_id = f.follower_id and mine.follower_id = me.id
             where f.followee_id = p.id) as mutual,
           (select count(*) from follows f where f.followee_id = p.id) as followers
      from profiles p
      cross join me
      left join student_records s on s.user_id = p.id
      left join staff_records st on st.user_id = p.id
     where p.campus_id = me.campus and p.id <> me.id
       and exists (select 1 from user_roles r where r.user_id = p.id and r.campus_id = p.campus_id and r.role in ('student', 'staff'))
       and not exists (select 1 from follows f where f.follower_id = me.id and f.followee_id = p.id)
       and not blocked_between(me.id, p.id)
  ), scored as (
    select c.*, 2 * c.same_dept::int + c.same_level::int + least(3, c.mutual) + ln(1 + c.followers) as score from cand c
     order by score desc, id
     limit least(greatest(coalesce(p_limit, 4), 1), 20)
  )
  select coalesce(jsonb_agg(feed_author(s.id) || jsonb_build_object('reason',
           case when s.same_dept then 'In your department' when s.mutual > 0 then 'Followed by people you follow' else 'On campus' end)
           order by s.score desc, s.id), '[]'::jsonb)
    from scored s
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Alerts (gathered; see the top of this file)
-- ════════════════════════════════════════════════════════════════════════════════════════════
create function public.social_alert_text(p_kind text, p_target_type text, p_actor uuid, p_count int) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(trim(first_name || ' ' || last_name), '') from profiles where id = p_actor), 'Someone')
    || case when p_count = 2 then ' and 1 other' when p_count > 2 then ' and ' || (p_count - 1) || ' others' else '' end
    || case p_kind
         when 'like' then ' liked your ' || case p_target_type when 'clip' then 'video' when 'comment' then 'comment' else 'post' end
         when 'comment' then ' commented on your ' || case p_target_type when 'clip' then 'video' else 'post' end
         when 'reply' then ' replied to your comment'
         when 'follow' then case when p_count > 1 then ' followed you' else ' started following you' end
         when 'mention' then ' mentioned you'
         else ''
       end
$$;

create function public.social_alert(
  p_recipient uuid, p_actor uuid, p_kind text, p_target_type text, p_target uuid, p_text text default null, p_href text default '/feed'
) returns void
language plpgsql security definer set search_path = public as $$
declare
  a social_alerts;
  icon text := case p_kind when 'like' then 'heart' when 'follow' then 'person-add' when 'mention' then 'at' else 'chatbubble' end;
begin
  if p_recipient is null or p_actor is null or p_recipient = p_actor then return; end if;
  if blocked_between(p_recipient, p_actor) or is_suspended(p_actor) then return; end if;
  -- One open alert per person, kind and target at a time, even when two likes land together.
  perform pg_advisory_xact_lock(hashtextextended(p_recipient::text || ':' || p_kind || ':' || p_target::text, 7));

  select s.* into a
    from social_alerts s
    join notifications n on n.id = s.notification_id
   where s.recipient_id = p_recipient and s.kind = p_kind and s.target_type = p_target_type and s.target_id = p_target
     and s.created_at > now() - make_interval(hours => feed_setting('alert_window_hours', 24)::int)
     and n.read_at is null
   order by s.created_at desc
   limit 1;

  if a.id is not null then
    if p_actor = any (a.actor_ids) then return; end if;
    update social_alerts
       set actor_ids = (array[p_actor] || actor_ids)[1:20], actor_count = actor_count + 1, updated_at = now()
     where id = a.id
    returning * into a;
    -- The same inbox row, rewritten: newest person first, no second push.
    update notifications
       set title = social_alert_text(p_kind, p_target_type, p_actor, a.actor_count),
           body = coalesce(feed_snippet(p_text), body),
           actor_id = p_actor,
           created_at = now()
     where id = a.notification_id;
    return;
  end if;

  insert into social_alerts (recipient_id, kind, target_type, target_id, actor_ids, actor_count)
  values (p_recipient, p_kind, p_target_type, p_target, array[p_actor], 1)
  returning * into a;
  update social_alerts
     set notification_id = notify_user(p_recipient, 'social', 'social', icon,
           social_alert_text(p_kind, p_target_type, p_actor, 1), feed_snippet(p_text), p_href, p_actor => p_actor)
   where id = a.id;
end $$;

-- A post's like count reached a milestone: its own alert, once.
create function public.like_milestone(p_author uuid, p_kind text, p_target uuid, p_count int, p_text text, p_href text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_count = any (array[10, 50, 100, 500, 1000, 5000, 10000, 50000]) then
    perform notify_user(p_author, 'social', 'social', 'flame',
      'Your ' || case p_kind when 'clip' then 'video' else 'post' end || ' reached ' || to_char(p_count, 'FM999,999') || ' likes',
      feed_snippet(p_text), p_href, 'milestone:' || p_kind || ':' || p_target::text || ':' || p_count);
  end if;
end $$;

-- @mentions: each person mentioned (on the campus) hears about it once per post or comment, and at
-- most limit_mentions_day times a day from the same person.
create function public.mention_alerts(p_campus text, p_author uuid, p_text text, p_post uuid, p_comment uuid, p_href text) returns void
language plpgsql security definer set search_path = public as $$
declare
  u uuid;
  sent int;
  handles text[] := handles_in(p_text);
begin
  if cardinality(handles) = 0 then return; end if;
  for u in
    select p.id from profiles p
     where p.campus_id = p_campus and p.id <> p_author and coalesce(p.handle, '') <> ''
       and lower(ltrim(p.handle, '@')) = any (handles)
  loop
    insert into mentions (post_id, comment_id, user_id, author_id) values (p_post, p_comment, u, p_author) on conflict do nothing;
    if not found then continue; end if;
    select count(*) into sent from mentions m where m.author_id = p_author and m.user_id = u and m.created_at > now() - interval '1 day';
    if sent <= feed_setting('limit_mentions_day', 5) then
      perform social_alert(u, p_author, 'mention', case when p_post is not null then 'post' else 'comment' end,
        coalesce(p_post, p_comment), p_text, p_href);
    end if;
  end loop;
end $$;

create function public.post_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.removed_at is null and new.hidden_at is null then
    perform mention_alerts(new.campus_id, new.author_id, new.body, new.id, null, '/feed');
  end if;
  return null;
end $$;

create trigger posts_mentions after insert on public.posts
  for each row execute function public.post_mentions();

create function public.comment_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare campus text;
begin
  select coalesce((select campus_id from posts where id = new.post_id), (select campus_id from clips where id = new.clip_id)) into campus;
  perform mention_alerts(campus, new.author_id, new.body, null, new.id,
    case when new.clip_id is not null then '/trends?start=' || new.clip_id::text else '/feed' end);
  return null;
end $$;

create trigger comments_mentions after insert on public.comments
  for each row execute function public.comment_mentions();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Posts
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- A new post: text (up to 2,200 characters), photos (1 to 10 of your uploads; `gallery` for more
-- than one), a video (one of your published Trends clips), a poll (2 to 4 options, open 5 minutes
-- to 7 days, a day unless `hours` or `ends_at` says otherwise), and optionally a space you belong
-- to, an event on campus, your own listing, or your store. Official announcements come from a
-- space's admins (or the campus team). Hashtags and @mentions are picked up from the text.
create function public.create_post(
  p_body text default '', p_media jsonb default null, p_poll jsonb default null, p_community uuid default null,
  p_event uuid default null, p_listing uuid default null, p_vendor uuid default null, p_announcement boolean default false
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  campus text := my_campus();
  body text := btrim(coalesce(p_body, ''));
  media jsonb;
  poll jsonb;
  space text;
  kind text;
  ref text;
  photos jsonb := '[]';
  opts jsonb := '[]';
  label text;
  ends timestamptz;
  clip uuid;
  new_id uuid;
begin
  perform feed_may_publish(p_vendor);
  if (select count(*) from posts where author_id = me and created_at > now() - interval '1 hour') >= feed_setting('limit_posts_hour', 10)
     or (select count(*) from posts where author_id = me and created_at > now() - interval '1 day') >= feed_setting('limit_posts_day', 50) then
    raise exception 'rate_limited';
  end if;
  if length(body) > 2200 then raise exception 'too_long'; end if;

  if p_media is not null and jsonb_typeof(p_media) = 'object' then
    kind := p_media ->> 'kind';
    if kind is null or kind not in ('photo', 'gallery', 'video')
       or jsonb_typeof(coalesce(p_media -> 'photos', '[]'::jsonb)) <> 'array'
       or jsonb_array_length(coalesce(p_media -> 'photos', '[]'::jsonb)) > 10 then
      raise exception 'bad_media';
    end if;
    for ref in select jsonb_array_elements_text(coalesce(p_media -> 'photos', '[]'::jsonb)) loop
      if not feed_own_photo(ref, me, campus) then raise exception 'photo_not_yours'; end if;
      photos := photos || to_jsonb(ref);
    end loop;
    if kind = 'video' then
      clip := case when (p_media ->> 'clipId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p_media ->> 'clipId')::uuid end;
      if clip is null or not exists (select 1 from clips c where c.id = clip and c.author_id = me and c.campus_id = campus and c.removed_at is null) then
        raise exception 'video_needs_clip';
      end if;
    elsif jsonb_array_length(photos) = 0 then
      raise exception 'bad_media';
    end if;
    media := jsonb_strip_nulls(jsonb_build_object(
      'kind', case when kind = 'video' then 'video' when jsonb_array_length(photos) > 1 then 'gallery' else 'photo' end,
      'photos', photos,
      'filter', case when (p_media ->> 'filter') ~ '^[a-z][a-z0-9-]{0,23}$' then p_media ->> 'filter' end,
      'clipId', clip));
  end if;

  if p_poll is not null and jsonb_typeof(p_poll) = 'object' then
    if jsonb_typeof(p_poll -> 'options') is distinct from 'array' or jsonb_array_length(p_poll -> 'options') not between 2 and 4 then
      raise exception 'bad_poll';
    end if;
    for label in
      select btrim(coalesce(case jsonb_typeof(o) when 'string' then o #>> '{}' else o ->> 'label' end, ''))
        from jsonb_array_elements(p_poll -> 'options') o
    loop
      if length(label) not between 1 and 80 then raise exception 'bad_poll'; end if;
      opts := opts || jsonb_build_object('label', label);
    end loop;
    ends := case
      when (p_poll ->> 'hours') ~ '^[0-9]{1,3}$' then now() + make_interval(hours => (p_poll ->> 'hours')::int)
      when p_poll ? 'ends_at' then (p_poll ->> 'ends_at')::timestamptz
      else now() + interval '1 day' end;
    if ends < now() + interval '5 minutes' or ends > now() + interval '7 days 1 minute' then raise exception 'bad_poll'; end if;
    poll := jsonb_strip_nulls(jsonb_build_object(
      'question', nullif(left(btrim(coalesce(p_poll ->> 'question', '')), 140), ''),
      'options', opts,
      'ends_at', ends));
  end if;

  if body = '' and media is null and poll is null then raise exception 'empty_post'; end if;

  if p_community is not null then
    select name into space from communities where id = p_community and campus_id = campus;
    if space is null then raise exception 'space_not_found'; end if;
    if not (is_community_member(p_community) or is_ops()) then raise exception 'not_a_member'; end if;
  end if;
  if coalesce(p_announcement, false) and not ((p_community is not null and is_community_admin(p_community)) or is_ops()) then
    raise exception 'admins_only';
  end if;
  if p_event is not null and not exists (select 1 from events where id = p_event and campus_id = campus) then
    raise exception 'event_not_found';
  end if;
  if p_listing is not null and not exists (select 1 from listings where id = p_listing and seller_id = me and campus_id = campus and removed_at is null) then
    raise exception 'listing_not_found';
  end if;
  if p_vendor is not null and not exists (select 1 from vendors where id = p_vendor and campus_id = campus) then
    raise exception 'store_not_found';
  end if;

  insert into posts (campus_id, author_id, community_id, space, kind, body, media, poll, event_id, listing_id, vendor_id)
  values (campus, me, p_community, space, case when coalesce(p_announcement, false) then 'announcement' end,
          body, media, poll, p_event, p_listing, p_vendor)
  returning id into new_id;
  return new_id;
end $$;

-- The post you can see, or `not_found`.
create function public.feed_post_for_action(p_post uuid) returns public.posts
language plpgsql stable security definer set search_path = public as $$
declare p posts;
begin
  select * into p from posts where id = p_post;
  if p.id is null or not post_visible(p_post) then raise exception 'not_found'; end if;
  return p;
end $$;

create function public.feed_like_budget(p_user uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if (select count(*) from post_likes where user_id = p_user and created_at > now() - interval '1 hour')
   + (select count(*) from clip_likes where user_id = p_user and created_at > now() - interval '1 hour')
   + (select count(*) from comment_likes where user_id = p_user and created_at > now() - interval '1 hour')
     >= feed_setting('limit_likes_hour', 600) then
    raise exception 'rate_limited';
  end if;
end $$;

create function public.set_post_like(p_post uuid, p_on boolean) returns int
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  p posts := feed_post_for_action(p_post);
  added int := 0;
  n int;
begin
  if p_on then
    perform feed_like_budget(me);
    insert into post_likes (post_id, user_id) values (p.id, me) on conflict do nothing;
    get diagnostics added = row_count;
  else
    delete from post_likes where post_id = p.id and user_id = me;
  end if;
  select likes_count into n from posts where id = p.id;
  if added > 0 then
    perform social_alert(p.author_id, me, 'like', 'post', p.id, p.body, '/feed');
    perform like_milestone(p.author_id, 'post', p.id, n, p.body, '/feed');
  end if;
  return n;
end $$;

create function public.set_post_repost(p_post uuid, p_on boolean) returns int
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  p posts := feed_post_for_action(p_post);
  n int;
begin
  if p_on then
    insert into post_reposts (post_id, user_id) values (p.id, me) on conflict do nothing;
  else
    delete from post_reposts where post_id = p.id and user_id = me;
  end if;
  select reposts_count into n from posts where id = p.id;
  return n;
end $$;

create function public.set_post_save(p_post uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  p posts;
begin
  if p_on then
    p := feed_post_for_action(p_post);
    insert into post_saves (post_id, user_id) values (p.id, me) on conflict do nothing;
  else
    delete from post_saves where post_id = p_post and user_id = me;
  end if;
  return p_on;
end $$;

-- "Not interested" takes a post out of your feeds (and back with Undo). Reports go through
-- report_content, which hides the post for the reporter too.
create function public.set_post_hidden(p_post uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  p posts;
begin
  if p_on then
    p := feed_post_for_action(p_post);
    insert into post_hidden (post_id, user_id, reason) values (p.id, me, 'not-interested') on conflict do nothing;
  else
    delete from post_hidden where post_id = p_post and user_id = me and reason = 'not-interested';
  end if;
  return p_on;
end $$;

-- One vote per poll per person, final (as in the app: once you vote you see the results).
create function public.vote_post_poll(p_post uuid, p_option int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  p posts := feed_post_for_action(p_post);
begin
  if p.poll is null then raise exception 'not_a_poll'; end if;
  if (p.poll ->> 'ends_at')::timestamptz <= now() then raise exception 'poll_closed'; end if;
  if p_option is null or p_option < 0 or p_option >= jsonb_array_length(p.poll -> 'options') then raise exception 'bad_option'; end if;
  insert into post_poll_votes (post_id, user_id, option_idx) values (p.id, me, p_option) on conflict (post_id, user_id) do nothing;
  select * into p from posts where id = p.id;
  return feed_poll_json(p, me);
end $$;

-- Mute: their posts, clips and stories leave your feeds; you still follow them.
create function public.set_mute(p_user uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := feed_actor();
begin
  if p_user = me then raise exception 'cannot_mute_yourself'; end if;
  if p_on then
    if not exists (select 1 from profiles where id = p_user and campus_id = my_campus()) then raise exception 'not_found'; end if;
    insert into feed_mutes (muter_id, muted_id) values (me, p_user) on conflict do nothing;
  else
    delete from feed_mutes where muter_id = me and muted_id = p_user;
  end if;
  return p_on;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Comments
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- A comment on a post or a clip, or a reply (one level: replying to a reply answers its first
-- comment). The author of the post hears about comments, the person replied to about replies.
create function public.add_comment(p_post uuid default null, p_clip uuid default null, p_body text default '', p_parent uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  v_body text := btrim(coalesce(p_body, ''));
  target_author uuid;
  target_text text;
  parent comments;
  href text;
  new_id uuid;
begin
  if (p_post is null) = (p_clip is null) then raise exception 'one_target'; end if;
  if length(v_body) not between 1 and 2000 then raise exception 'bad_comment'; end if;
  if p_post is not null then
    if not post_visible(p_post) then raise exception 'not_found'; end if;
    if not feature_on(my_campus(), 'feed') then raise exception 'feature_off'; end if;
    select author_id, body into target_author, target_text from posts where id = p_post;
    href := '/feed';
  else
    if not clip_visible(p_clip) then raise exception 'not_found'; end if;
    if not feature_on(my_campus(), 'trends') then raise exception 'feature_off'; end if;
    select author_id, caption into target_author, target_text from clips where id = p_clip;
    href := '/trends?start=' || p_clip::text;
  end if;
  if (select count(*) from comments where author_id = me and created_at > now() - interval '10 minutes') >= feed_setting('limit_comments_10min', 30) then
    raise exception 'rate_limited';
  end if;
  if p_parent is not null then
    if not comment_visible(p_parent) then raise exception 'comment_not_found'; end if;
    select * into parent from comments where id = p_parent;
    if parent.parent_id is not null then select * into parent from comments where id = parent.parent_id; end if;
  end if;

  insert into comments (post_id, clip_id, parent_id, author_id, body)
  values (p_post, p_clip, parent.id, me, v_body)
  returning id into new_id;

  if parent.id is not null and parent.author_id <> me then
    perform social_alert(parent.author_id, me, 'reply', 'comment', parent.id, v_body, href);
  end if;
  if target_author <> me and target_author is distinct from parent.author_id then
    perform social_alert(target_author, me, 'comment', case when p_post is not null then 'post' else 'clip' end,
      coalesce(p_post, p_clip), v_body, href);
  end if;
  return new_id;
end $$;

create function public.set_comment_like(p_comment uuid, p_on boolean) returns int
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  c comments;
  added int := 0;
  n int;
begin
  if not comment_visible(p_comment) then raise exception 'not_found'; end if;
  select * into c from comments where id = p_comment;
  if p_on then
    perform feed_like_budget(me);
    insert into comment_likes (comment_id, user_id) values (c.id, me) on conflict do nothing;
    get diagnostics added = row_count;
  else
    delete from comment_likes where comment_id = c.id and user_id = me;
  end if;
  select likes_count into n from comments where id = c.id;
  if added > 0 then
    perform social_alert(c.author_id, me, 'like', 'comment', c.id, c.body,
      case when c.clip_id is not null then '/trends?start=' || c.clip_id::text else '/feed' end);
  end if;
  return n;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- People
-- ════════════════════════════════════════════════════════════════════════════════════════════
create function public.set_follow(p_user uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  added int := 0;
begin
  if p_user = me then raise exception 'cannot_follow_yourself'; end if;
  if p_on then
    if not exists (select 1 from profiles where id = p_user and campus_id = my_campus()) or blocked_between(me, p_user) then
      raise exception 'not_found';
    end if;
    if (select count(*) from follows where follower_id = me and created_at > now() - interval '1 hour') >= feed_setting('limit_follows_hour', 60) then
      raise exception 'rate_limited';
    end if;
    insert into follows (follower_id, followee_id) values (me, p_user) on conflict do nothing;
    get diagnostics added = row_count;
    if added > 0 then perform social_alert(p_user, me, 'follow', 'profile', p_user, null, '/feed'); end if;
  else
    delete from follows where follower_id = me and followee_id = p_user;
  end if;
  return p_on;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Stories
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- A story: one of your post-photo uploads, live for 24 hours. Your stories that ended more than
-- two days ago are cleared out as you post.
create function public.post_story(p_photo text, p_label text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  campus text := my_campus();
  new_id uuid;
begin
  perform feed_may_publish(null);
  if not feed_own_photo(p_photo, me, campus) then raise exception 'photo_not_yours'; end if;
  if (select count(*) from stories where author_id = me and created_at > now() - interval '1 day') >= feed_setting('limit_stories_day', 20) then
    raise exception 'rate_limited';
  end if;
  delete from stories where author_id = me and expires_at < now() - interval '2 days';
  insert into stories (campus_id, author_id, photo_url, label)
  values (campus, me, p_photo, nullif(left(btrim(coalesce(p_label, '')), 60), ''))
  returning id into new_id;
  return new_id;
end $$;

create function public.view_story(p_story uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in_required'; end if;
  if not exists (select 1 from stories s where s.id = p_story and s.campus_id = my_campus() and s.expires_at > now()
                  and not blocked_between(me, s.author_id)) then
    raise exception 'not_found';
  end if;
  insert into story_views (story_id, user_id) values (p_story, me) on conflict do nothing;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Trends (clips)
-- ════════════════════════════════════════════════════════════════════════════════════════════
create function public.feed_clip_for_action(p_clip uuid) returns public.clips
language plpgsql stable security definer set search_path = public as $$
declare c clips;
begin
  select * into c from clips where id = p_clip;
  if c.id is null or not clip_visible(p_clip) then raise exception 'not_found'; end if;
  return c;
end $$;

create function public.set_clip_like(p_clip uuid, p_on boolean) returns int
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  c clips := feed_clip_for_action(p_clip);
  added int := 0;
  n int;
begin
  if p_on then
    perform feed_like_budget(me);
    insert into clip_likes (clip_id, user_id) values (c.id, me) on conflict do nothing;
    get diagnostics added = row_count;
  else
    delete from clip_likes where clip_id = c.id and user_id = me;
  end if;
  select likes_count into n from clips where id = c.id;
  if added > 0 then
    perform social_alert(c.author_id, me, 'like', 'clip', c.id, c.caption, '/trends?start=' || c.id::text);
    perform like_milestone(c.author_id, 'clip', c.id, n, c.caption, '/trends?start=' || c.id::text);
  end if;
  return n;
end $$;

create function public.set_clip_save(p_clip uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  c clips;
begin
  if p_on then
    c := feed_clip_for_action(p_clip);
    insert into clip_saves (clip_id, user_id) values (c.id, me) on conflict do nothing;
  else
    delete from clip_saves where clip_id = p_clip and user_id = me;
  end if;
  return p_on;
end $$;

create function public.set_clip_hidden(p_clip uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  c clips;
begin
  if p_on then
    c := feed_clip_for_action(p_clip);
    insert into clip_hidden (clip_id, user_id, reason) values (c.id, me, 'not-interested') on conflict do nothing;
  else
    delete from clip_hidden where clip_id = p_clip and user_id = me and reason = 'not-interested';
  end if;
  return p_on;
end $$;

-- How much of a clip someone watched, sent when it leaves the screen (and on each loop). One row
-- per person and clip: the first report counts a view, the first that reaches completion_share of
-- the clip counts a completion. The author's own plays count for nothing.
create function public.record_clip_view(p_clip uuid, p_watched_ms int, p_duration_ms int default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  c clips := feed_clip_for_action(p_clip);
  dur int := case when p_duration_ms between 500 and 600000 then p_duration_ms end;
  watched int := least(greatest(coalesce(p_watched_ms, 0), 0), 3600000);
  done boolean;
  v clip_views;
  added int := 0;
begin
  if c.author_id = me then return; end if;
  select * into v from clip_views where clip_id = c.id and user_id = me for update;
  dur := coalesce(dur, v.duration_ms);
  done := dur is not null and watched >= dur * feed_setting('completion_share', 0.9);
  if v.clip_id is null then
    insert into clip_views (clip_id, user_id, watched_ms, duration_ms, completed) values (c.id, me, watched, dur, done)
    on conflict (clip_id, user_id) do nothing;
    get diagnostics added = row_count;
    if added > 0 then
      update clips set views_count = views_count + 1, completions_count = completions_count + done::int where id = c.id;
    end if;
    return;
  end if;
  update clip_views
     set watched_ms = greatest(watched_ms, watched), duration_ms = dur, completed = completed or done,
         plays = least(plays + 1, 1000), last_at = now()
   where clip_id = c.id and user_id = me;
  if done and not v.completed then
    update clips set completions_count = completions_count + 1 where id = c.id;
  end if;
end $$;

-- Shared (sent in a chat or link copied): counted once per person.
create function public.record_clip_share(p_clip uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  c clips := feed_clip_for_action(p_clip);
  changed int := 0;
  n int;
begin
  insert into clip_views (clip_id, user_id, watched_ms, shared) values (c.id, me, 0, true)
  on conflict (clip_id, user_id) do nothing;
  get diagnostics changed = row_count;
  if changed > 0 then
    update clips set views_count = views_count + (c.author_id <> me)::int, shares_count = shares_count + 1 where id = c.id;
  else
    update clip_views set shared = true where clip_id = c.id and user_id = me and not shared;
    get diagnostics changed = row_count;
    if changed > 0 then update clips set shares_count = shares_count + 1 where id = c.id; end if;
  end if;
  select shares_count into n from clips where id = c.id;
  return n;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Reports and the review queue
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Reporting a post, clip or comment: once per person, gone from their own feed at once, and
-- counted in the campus team's queue (the trigger below).
create function public.report_content(p_type text, p_id uuid, p_reason text, p_details text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := feed_actor();
  author uuid;
begin
  if p_type is null or p_type not in ('post', 'clip', 'comment') then raise exception 'bad_target'; end if;
  if coalesce(btrim(p_reason), '') = '' or length(p_reason) > 80 then raise exception 'bad_reason'; end if;
  if (p_type = 'post' and not post_visible(p_id)) or (p_type = 'clip' and not clip_visible(p_id))
     or (p_type = 'comment' and not comment_visible(p_id)) then
    raise exception 'not_found';
  end if;
  author := case p_type
    when 'post' then (select author_id from posts where id = p_id)
    when 'clip' then (select author_id from clips where id = p_id)
    else (select author_id from comments where id = p_id) end;
  if author = me then raise exception 'own_content'; end if;
  if (select count(*) from reports where reporter_id = me and created_at > now() - interval '1 hour') >= feed_setting('limit_reports_hour', 20) then
    raise exception 'rate_limited';
  end if;
  insert into reports (campus_id, reporter_id, target_type, target_id, reason, details)
  values (my_campus(), me, p_type, p_id::text, btrim(p_reason), nullif(left(btrim(coalesce(p_details, '')), 1000), ''))
  on conflict do nothing;
  if p_type = 'post' then
    insert into post_hidden (post_id, user_id, reason) values (p_id, me, 'report')
    on conflict (post_id, user_id) do update set reason = 'report';
  elsif p_type = 'clip' then
    insert into clip_hidden (clip_id, user_id, reason) values (p_id, me, 'report')
    on conflict (clip_id, user_id) do update set reason = 'report';
  end if;
end $$;

-- Hide (or show again, with null) a post, clip or comment for everyone but its author and the team.
create function public.moderation_hide(p_type text, p_id uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_type = 'post' then update posts set hidden_at = p_at where id = p_id;
  elsif p_type = 'clip' then update clips set hidden_at = p_at where id = p_id;
  elsif p_type = 'comment' then update comments set hidden_at = p_at where id = p_id;
  end if;
end $$;

create function public.queue_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t uuid;
  author uuid;
  campus text;
  excerpt text;
  q moderation_queue;
  severe int := (new.reason in ('Violence or threats', 'Nudity or sexual content'))::int;
begin
  if new.target_type not in ('post', 'clip', 'comment')
     or new.target_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  t := new.target_id::uuid;
  if new.target_type = 'post' then
    select author_id, campus_id, left(body, 140) into author, campus, excerpt from posts where id = t;
  elsif new.target_type = 'clip' then
    select author_id, campus_id, left(caption, 140) into author, campus, excerpt from clips where id = t;
  else
    select c.author_id, coalesce(p.campus_id, k.campus_id), left(c.body, 140) into author, campus, excerpt
      from comments c left join posts p on p.id = c.post_id left join clips k on k.id = c.clip_id
     where c.id = t;
  end if;
  if campus is null then return null; end if;

  insert into moderation_queue as m (campus_id, target_type, target_id, author_id, excerpt, reports, severe, reasons)
  values (campus, new.target_type, t, author, excerpt, 1, severe, jsonb_build_object(new.reason, 1))
  on conflict (target_type, target_id) do update set
    reports = m.reports + 1,
    severe = m.severe + excluded.severe,
    reasons = m.reasons || jsonb_build_object(new.reason, coalesce((m.reasons ->> new.reason)::int, 0) + 1),
    last_reported_at = now(),
    state = case when m.state = 'cleared' then 'open' else m.state end
  returning * into q;

  -- Past the threshold (a decision for the user: feed_settings auto_hide_reports), it's hidden
  -- for everyone but its author and the team until the team decides. Its author is told.
  if q.state = 'open' and q.decided_at is null
     and (q.reports >= feed_setting('auto_hide_reports', 3) or q.severe >= feed_setting('auto_hide_reports_severe', 2)) then
    update moderation_queue set state = 'hidden', hidden_at = now() where id = q.id;
    perform moderation_hide(q.target_type, q.target_id, now());
    if author is not null then
      perform notify_user(author, 'account', 'account', 'shield-checkmark-outline',
        'Your ' || case q.target_type when 'clip' then 'video' else q.target_type end || ' is being reviewed',
        'A few people reported it, so it’s hidden while Campus Hub’s team takes a look.',
        null, 'review:' || q.id::text);
    end if;
  end if;
  return null;
end $$;

create trigger reports_queue after insert on public.reports
  for each row execute function public.queue_report();

-- The campus team's decision (for the ops console, later): `remove` takes it down for good and
-- tells its author; `clear` shows it again and closes the reports.
create function public.moderation_decide(p_id uuid, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare q moderation_queue;
begin
  select * into q from moderation_queue where id = p_id for update;
  if q.id is null or not (is_ops() and q.campus_id = my_campus()) then raise exception 'not_found'; end if;
  if p_decision is null or p_decision not in ('remove', 'clear') then raise exception 'bad_decision'; end if;
  if p_decision = 'remove' then
    if q.target_type = 'post' then update posts set removed_at = coalesce(removed_at, now()) where id = q.target_id;
    elsif q.target_type = 'clip' then update clips set removed_at = coalesce(removed_at, now()) where id = q.target_id;
    else update comments set removed_at = coalesce(removed_at, now()) where id = q.target_id;
    end if;
    update moderation_queue set state = 'removed', decided_by = auth.uid(), decided_at = now(), decision_note = left(p_note, 500)
     where id = q.id;
    update reports set status = 'actioned', handled_by = auth.uid()
     where target_type = q.target_type and target_id = q.target_id::text and status = 'open';
    if q.author_id is not null then
      perform notify_user(q.author_id, 'account', 'account', 'shield-checkmark-outline',
        'Your ' || case q.target_type when 'clip' then 'video' else q.target_type end || ' was taken down',
        'Campus Hub’s team found it broke the community rules.', null, 'removed:' || q.id::text);
    end if;
  else
    perform moderation_hide(q.target_type, q.target_id, null);
    update moderation_queue set state = 'cleared', hidden_at = null, decided_by = auth.uid(), decided_at = now(),
           decision_note = left(p_note, 500)
     where id = q.id;
    update reports set status = 'dismissed', handled_by = auth.uid()
     where target_type = q.target_type and target_id = q.target_id::text and status = 'open';
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Settings and housekeeping
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- The Social switch in alert settings (likes, comments, follows, mentions). Pushes only: the
-- inbox keeps them.
create function public.set_social_alerts(p_on boolean) returns boolean
language sql security invoker set search_path = public as $$
  insert into notification_prefs as np (user_id, social) values (auth.uid(), coalesce(p_on, true))
  on conflict (user_id) do update set social = coalesce(p_on, true), updated_at = now()
  returning np.social
$$;

-- Old snapshots, stories that ended two days ago, alerts from last month. Supabase Cron, hourly
-- (supabase/README.md → Feed); the actions also tidy as they go.
create function public.feed_housekeeping() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from feed_snapshots where created_at < now() - interval '6 hours';
  delete from stories where expires_at < now() - interval '2 days';
  delete from social_alerts where created_at < now() - interval '30 days';
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Grants
-- ════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare f text;
begin
  -- Internal: they take a viewer or act for someone, so the app must never call them.
  foreach f in array array[
    'public.feed_actor()',
    'public.feed_may_publish(uuid)',
    'public.feed_own_photo(text, uuid, text)',
    'public.feed_author(uuid)',
    'public.feed_poll_json(public.posts, uuid)',
    'public.feed_post_json(public.posts, uuid)',
    'public.feed_clip_json(public.clips, uuid)',
    'public.social_alert_text(text, text, uuid, int)',
    'public.social_alert(uuid, uuid, text, text, uuid, text, text)',
    'public.like_milestone(uuid, text, uuid, int, text, text)',
    'public.mention_alerts(text, uuid, text, uuid, uuid, text)',
    'public.post_mentions()',
    'public.comment_mentions()',
    'public.feed_post_for_action(uuid)',
    'public.feed_clip_for_action(uuid)',
    'public.feed_like_budget(uuid)',
    'public.moderation_hide(text, uuid, timestamptz)',
    'public.queue_report()',
    'public.feed_housekeeping()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;

  -- What the app calls, as the signed-in person.
  foreach f in array array[
    'public.comments_for(uuid, uuid, int)',
    'public.stories_for()',
    'public.trending_hashtags(int)',
    'public.follow_suggestions(int)',
    'public.create_post(text, jsonb, jsonb, uuid, uuid, uuid, uuid, boolean)',
    'public.set_post_like(uuid, boolean)',
    'public.set_post_repost(uuid, boolean)',
    'public.set_post_save(uuid, boolean)',
    'public.set_post_hidden(uuid, boolean)',
    'public.vote_post_poll(uuid, int)',
    'public.set_mute(uuid, boolean)',
    'public.add_comment(uuid, uuid, text, uuid)',
    'public.set_comment_like(uuid, boolean)',
    'public.set_follow(uuid, boolean)',
    'public.post_story(text, text)',
    'public.view_story(uuid)',
    'public.set_clip_like(uuid, boolean)',
    'public.set_clip_save(uuid, boolean)',
    'public.set_clip_hidden(uuid, boolean)',
    'public.record_clip_view(uuid, int, int)',
    'public.record_clip_share(uuid)',
    'public.report_content(text, uuid, text, text)',
    'public.moderation_decide(uuid, text, text)',
    'public.set_social_alerts(boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.feed_housekeeping() to service_role';
  end if;
end $$;
