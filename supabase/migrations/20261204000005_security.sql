-- Campus Hub · security: row-level security on every table, and the server-side actions that
-- move orders and money. Phones only ever call these actions; they can't write prices, statuses
-- or ledger rows directly.

-- ── Who is asking ───────────────────────────────────────────────────────────────────────────
create function public.my_campus() returns text
language sql stable security definer set search_path = public as $$
  select campus_id from profiles where id = auth.uid()
$$;

create function public.has_role(r public.app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_roles where user_id = auth.uid() and role = r and campus_id = my_campus())
$$;

create function public.is_ops() returns boolean language sql stable as $$ select public.has_role('ops') $$;

create function public.is_vendor_member(v uuid, roles public.vendor_role[] default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from vendor_members where vendor_id = v and user_id = auth.uid() and (roles is null or role = any (roles)))
$$;

create function public.is_chat_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_members where chat_id = c and user_id = auth.uid())
$$;

create function public.is_chat_admin(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_members where chat_id = c and user_id = auth.uid() and admin)
$$;

create function public.is_community_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from community_members where community_id = c and user_id = auth.uid())
$$;

create function public.is_community_admin(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from community_members where community_id = c and user_id = auth.uid() and admin)
$$;

create function public.can_see_order(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from orders x
    where x.id = o and (
      x.buyer_id = auth.uid()
      or x.runner_id = auth.uid()
      or is_vendor_member(x.vendor_id)
      or (is_ops() and x.campus_id = my_campus())
      or exists (select 1 from runner_offers ro where ro.order_id = x.id and ro.runner_id = auth.uid())
    )
  )
$$;

-- Is this announcement meant for me? Same rule as isForStudent in lib/announcements.ts.
-- Senders (ICTC, the unions, the team) also see everything their campus sent.
create function public.announcement_for_me(a public.announcements) returns boolean
language sql stable security definer set search_path = public as $$
  select a.campus_id = my_campus() and (
    has_role('ictc') or has_role('sug_ug') or has_role('sug_pg') or has_role('ops')
    or exists (
      select 1 from student_records s
      where s.user_id = auth.uid()
        and (a.programme = 'all' or a.programme = s.programme::text)
        and (
          a.scope = 'all'
          or (a.scope = 'level' and s.level = any (a.targets))
          or (a.scope = 'faculty' and s.faculty_id::text = any (a.targets))
          or (a.scope = 'department' and s.department_id::text = any (a.targets))
        )
    )
    -- Staff see the notices meant for the whole school.
    or (has_role('staff') and a.programme = 'all' and a.scope = 'all')
  )
$$;

-- Which sender names each portal may use, and the union's locked programme.
create function public.can_send_announcement(sender public.announcement_sender, programme text) returns boolean
language sql stable as $$
  select case sender
    when 'university' then public.has_role('ictc')
    when 'ictc' then public.has_role('ictc')
    when 'sug-ug' then public.has_role('sug_ug') and programme = 'undergraduate'
    when 'sug-pg' then public.has_role('sug_pg') and programme = 'postgraduate'
  end
$$;

-- ── Turn on row-level security everywhere ───────────────────────────────────────────────────
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
-- Guests (no account) can look around: stores, events and the map, as in the app's guest mode.
grant select on public.campuses, public.faculties, public.departments, public.drop_spots, public.vendors,
  public.vendor_hours, public.product_sections, public.products, public.events, public.ticket_tiers to anon;

-- ── Reference data ──────────────────────────────────────────────────────────────────────────
create policy "anyone reads campuses" on public.campuses for select to anon, authenticated using (true);
create policy "team updates its campus" on public.campuses for update to authenticated using (is_ops() and id = my_campus());
create policy "anyone reads faculties" on public.faculties for select to anon, authenticated using (true);
create policy "anyone reads departments" on public.departments for select to anon, authenticated using (true);
create policy "anyone reads drop spots" on public.drop_spots for select to anon, authenticated using (true);

-- ── People ──────────────────────────────────────────────────────────────────────────────────
create policy "campus members read profiles" on public.profiles for select to authenticated using (campus_id = my_campus());
create policy "edit own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid() and campus_id = my_campus());

create policy "read own private details" on public.profile_private for select to authenticated using (id = auth.uid() or is_ops());
create policy "edit own private details" on public.profile_private for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "read own roles" on public.user_roles for select to authenticated using (user_id = auth.uid() or (is_ops() and campus_id = my_campus()));

create policy "read own student record" on public.student_records for select to authenticated
  using (user_id = auth.uid() or ((has_role('ictc') or is_ops()) and campus_id = my_campus()));
create policy "read own staff record" on public.staff_records for select to authenticated
  using (user_id = auth.uid() or (campus_id = my_campus()));   -- lecturers' titles and departments are public on campus

-- ── The mall ────────────────────────────────────────────────────────────────────────────────
create policy "anyone reads vendors" on public.vendors for select to anon, authenticated using (true);
create policy "owners and managers edit their store" on public.vendors for update to authenticated
  using (is_vendor_member(id, array['owner', 'manager']::vendor_role[]))
  with check (is_vendor_member(id, array['owner', 'manager']::vendor_role[]) and campus_id = my_campus());

create policy "members see their store team" on public.vendor_members for select to authenticated using (is_vendor_member(vendor_id) or user_id = auth.uid());
create policy "owners manage their team" on public.vendor_members for all to authenticated
  using (is_vendor_member(vendor_id, array['owner']::vendor_role[])) with check (is_vendor_member(vendor_id, array['owner']::vendor_role[]));

create policy "anyone reads hours" on public.vendor_hours for select to anon, authenticated using (true);
create policy "managers set hours" on public.vendor_hours for all to authenticated
  using (is_vendor_member(vendor_id, array['owner', 'manager']::vendor_role[])) with check (is_vendor_member(vendor_id, array['owner', 'manager']::vendor_role[]));

create policy "anyone reads sections" on public.product_sections for select to anon, authenticated using (true);
create policy "managers edit sections" on public.product_sections for all to authenticated
  using (is_vendor_member(vendor_id, array['owner', 'manager']::vendor_role[])) with check (is_vendor_member(vendor_id, array['owner', 'manager']::vendor_role[]));

create policy "anyone reads products" on public.products for select to anon, authenticated using (true);
create policy "store staff edit products" on public.products for all to authenticated
  using (is_vendor_member(vendor_id, array['owner', 'manager', 'kitchen']::vendor_role[]))
  with check (is_vendor_member(vendor_id, array['owner', 'manager', 'kitchen']::vendor_role[]));

-- ── Runners ─────────────────────────────────────────────────────────────────────────────────
create policy "campus reads runners" on public.runners for select to authenticated using (campus_id = my_campus());
create policy "runner goes on or off duty" on public.runners for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- (tier, rating, drops and incidents are changed by the server functions below, which run as definer)
revoke update on public.runners from authenticated;
grant update (active) on public.runners to authenticated;

create policy "own favourite runners" on public.favourite_runners for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ── Orders (read only; changes go through the functions below) ──────────────────────────────
create policy "parties read the order" on public.orders for select to authenticated using (can_see_order(id));
create policy "buyer rates the order" on public.orders for update to authenticated using (buyer_id = auth.uid()) with check (buyer_id = auth.uid());
revoke update on public.orders from authenticated;
grant update (rating, runner_rating, runner_tags) on public.orders to authenticated;

create policy "only the buyer reads the pickup code" on public.order_secrets for select to authenticated
  using (exists (select 1 from orders o where o.id = order_id and o.buyer_id = auth.uid()));
create policy "parties read order lines" on public.order_lines for select to authenticated using (can_see_order(order_id));
create policy "parties read order history" on public.order_events for select to authenticated using (can_see_order(order_id));
create policy "parties read runner offers" on public.runner_offers for select to authenticated using (can_see_order(order_id));

-- ── Money (read only; the server writes) ────────────────────────────────────────────────────
create policy "payer reads own payments" on public.payments for select to authenticated using (payer_id = auth.uid() or (is_ops() and campus_id = my_campus()));
create policy "parties read their ledger" on public.ledger_entries for select to authenticated using (
  (account = 'runner' and party_id = auth.uid())
  or (account = 'buyer' and party_id = auth.uid())
  or (account = 'vendor' and is_vendor_member(party_id, array['owner', 'manager']::vendor_role[]))
  or (is_ops() and campus_id = my_campus())
);
create policy "parties read payout accounts" on public.payout_accounts for select to authenticated using (
  (party_type = 'runner' and party_id = auth.uid()) or (party_type = 'vendor' and is_vendor_member(party_id, array['owner']::vendor_role[])) or is_ops()
);
create policy "parties read payouts" on public.payouts for select to authenticated using (
  (party_type = 'runner' and party_id = auth.uid()) or (party_type = 'vendor' and is_vendor_member(party_id, array['owner', 'manager']::vendor_role[])) or is_ops()
);

-- ── Communities and chats ───────────────────────────────────────────────────────────────────
create policy "campus reads communities" on public.communities for select to authenticated using (campus_id = my_campus());
create policy "members create communities" on public.communities for insert to authenticated with check (campus_id = my_campus() and created_by = auth.uid());
create policy "admins edit communities" on public.communities for update to authenticated using (is_community_admin(id));

create policy "members see members" on public.community_members for select to authenticated using (is_community_member(community_id));
create policy "join or leave a community" on public.community_members for all to authenticated
  using (user_id = auth.uid() or is_community_admin(community_id))
  with check ((user_id = auth.uid() and not admin) or is_community_admin(community_id));

create policy "members read their chats" on public.chats for select to authenticated using (is_chat_member(id));
create policy "start a chat" on public.chats for insert to authenticated with check (campus_id = my_campus() and created_by = auth.uid());
create policy "admins edit chat info" on public.chats for update to authenticated
  using (is_chat_admin(id) or (is_chat_member(id) and settings ->> 'editInfo' = 'all'));

create policy "members see chat members" on public.chat_members for select to authenticated using (is_chat_member(chat_id));
create policy "own chat settings" on public.chat_members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "add members" on public.chat_members for insert to authenticated with check (
  -- the creator adding themself as admin, or a member adding others when the group allows it
  (user_id = auth.uid() and exists (select 1 from chats c where c.id = chat_id and c.created_by = auth.uid()))
  or is_chat_admin(chat_id)
  or (is_chat_member(chat_id) and not admin and exists (select 1 from chats c where c.id = chat_id and c.settings ->> 'addMembers' = 'all'))
);
create policy "leave or remove" on public.chat_members for delete to authenticated using (user_id = auth.uid() or is_chat_admin(chat_id));

create policy "ask to join" on public.chat_join_requests for insert to authenticated with check (user_id = auth.uid());
create policy "see join requests" on public.chat_join_requests for select to authenticated using (user_id = auth.uid() or is_chat_admin(chat_id));
create policy "handle join requests" on public.chat_join_requests for delete to authenticated using (user_id = auth.uid() or is_chat_admin(chat_id));

create policy "members read messages" on public.messages for select to authenticated using (is_chat_member(chat_id));
-- Announcement channels: only admins post. Groups set to "admins only" likewise.
create policy "members send messages" on public.messages for insert to authenticated with check (
  sender_id = auth.uid() and is_chat_member(chat_id) and (
    is_chat_admin(chat_id)
    or exists (select 1 from chats c where c.id = chat_id and c.kind <> 'announcement' and coalesce(c.settings ->> 'send', 'all') = 'all')
  )
);
create policy "edit or delete own messages" on public.messages for update to authenticated using (sender_id = auth.uid()) with check (sender_id = auth.uid());

create policy "react in your chats" on public.message_reactions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and exists (select 1 from messages m where m.id = message_id and is_chat_member(m.chat_id)));
create policy "read reactions" on public.message_reactions for select to authenticated using (exists (select 1 from messages m where m.id = message_id and is_chat_member(m.chat_id)));
create policy "own stars" on public.message_stars for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "vote in your chats" on public.poll_votes for all to authenticated
  using (exists (select 1 from messages m where m.id = message_id and is_chat_member(m.chat_id)))
  with check (user_id = auth.uid() and exists (select 1 from messages m where m.id = message_id and is_chat_member(m.chat_id)));

-- ── Feed, Trends, stories ───────────────────────────────────────────────────────────────────
create policy "campus reads posts" on public.posts for select to authenticated using (campus_id = my_campus() and (removed_at is null or author_id = auth.uid() or is_ops()));
create policy "write own posts" on public.posts for insert to authenticated with check (author_id = auth.uid() and campus_id = my_campus() and not promoted and removed_at is null);
create policy "edit own posts" on public.posts for update to authenticated using (author_id = auth.uid() or is_ops());
create policy "delete own posts" on public.posts for delete to authenticated using (author_id = auth.uid());

create policy "likes" on public.post_likes for all to authenticated using (true) with check (user_id = auth.uid());
create policy "reposts" on public.post_reposts for all to authenticated using (true) with check (user_id = auth.uid());
create policy "poll votes" on public.post_poll_votes for all to authenticated using (true) with check (user_id = auth.uid());

create policy "campus reads clips" on public.clips for select to authenticated using (campus_id = my_campus() and (removed_at is null or author_id = auth.uid() or is_ops()));
create policy "post own clips" on public.clips for insert to authenticated with check (author_id = auth.uid() and campus_id = my_campus() and removed_at is null);
create policy "edit own clips" on public.clips for update to authenticated using (author_id = auth.uid() or is_ops());
create policy "delete own clips" on public.clips for delete to authenticated using (author_id = auth.uid());
create policy "clip likes" on public.clip_likes for all to authenticated using (true) with check (user_id = auth.uid());
create policy "hide clips for yourself" on public.clip_hidden for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "read comments" on public.comments for select to authenticated using (removed_at is null or author_id = auth.uid() or is_ops());
create policy "write comments" on public.comments for insert to authenticated with check (author_id = auth.uid() and removed_at is null);
create policy "edit own comments" on public.comments for update to authenticated using (author_id = auth.uid() or is_ops());
create policy "delete own comments" on public.comments for delete to authenticated using (author_id = auth.uid());
create policy "comment likes" on public.comment_likes for all to authenticated using (true) with check (user_id = auth.uid());

create policy "campus reads live stories" on public.stories for select to authenticated using (campus_id = my_campus() and (expires_at > now() or author_id = auth.uid()));
create policy "post own stories" on public.stories for insert to authenticated with check (author_id = auth.uid() and campus_id = my_campus());
create policy "delete own stories" on public.stories for delete to authenticated using (author_id = auth.uid());
create policy "story views" on public.story_views for all to authenticated
  using (user_id = auth.uid() or exists (select 1 from stories s where s.id = story_id and s.author_id = auth.uid()))
  with check (user_id = auth.uid());

create policy "follows" on public.follows for all to authenticated using (true) with check (follower_id = auth.uid());
create policy "own blocks" on public.blocks for all to authenticated using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

create policy "file a report" on public.reports for insert to authenticated with check (reporter_id = auth.uid() and campus_id = my_campus() and status = 'open');
create policy "see own reports" on public.reports for select to authenticated using (reporter_id = auth.uid() or (is_ops() and campus_id = my_campus()));
create policy "team handles reports" on public.reports for update to authenticated using (is_ops() and campus_id = my_campus());

-- ── Events, tickets, dues ───────────────────────────────────────────────────────────────────
create policy "anyone reads events" on public.events for select to anon, authenticated using (true);
create policy "hosts create events" on public.events for insert to authenticated with check (
  created_by = auth.uid() and campus_id = my_campus()
  and (community_id is null and (has_role('sug_ug') or has_role('sug_pg') or has_role('ops')) or is_community_admin(community_id))
);
create policy "hosts edit events" on public.events for update to authenticated using (created_by = auth.uid() or is_community_admin(community_id) or is_ops());

create policy "anyone reads ticket tiers" on public.ticket_tiers for select to anon, authenticated using (true);
create policy "hosts set ticket tiers" on public.ticket_tiers for all to authenticated
  using (exists (select 1 from events e where e.id = event_id and (e.created_by = auth.uid() or is_community_admin(e.community_id))))
  with check (exists (select 1 from events e where e.id = event_id and (e.created_by = auth.uid() or is_community_admin(e.community_id))));

create policy "holders and hosts read tickets" on public.tickets for select to authenticated using (
  holder_id = auth.uid() or transferred_from = auth.uid()
  or exists (select 1 from events e where e.id = event_id and (e.created_by = auth.uid() or is_community_admin(e.community_id)))
);
create policy "interest" on public.event_interest for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "members read dues" on public.dues for select to authenticated using (is_community_member(community_id));
create policy "admins set dues" on public.dues for all to authenticated using (is_community_admin(community_id)) with check (is_community_admin(community_id));
create policy "payer and treasurer read dues payments" on public.dues_payments for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from dues d where d.id = dues_id and (d.treasurer_id = auth.uid() or is_community_admin(d.community_id))));

-- ── Library and student market ──────────────────────────────────────────────────────────────
create policy "students read live documents" on public.library_docs for select to authenticated using (
  campus_id = my_campus() and (status = 'live' or uploader_id = auth.uid() or has_role('staff') or is_ops())
);
create policy "upload for review" on public.library_docs for insert to authenticated with check (
  uploader_id = auth.uid() and campus_id = my_campus() and status = 'review' and reviewed_by is null
);
create policy "lecturers and the team review" on public.library_docs for update to authenticated using (campus_id = my_campus() and (has_role('staff') or is_ops()));
create policy "own library saves" on public.library_saves for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own reading progress" on public.library_progress for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "campus reads listings" on public.listings for select to authenticated using (campus_id = my_campus() and (removed_at is null or seller_id = auth.uid() or is_ops()));
create policy "sell your own things" on public.listings for insert to authenticated with check (seller_id = auth.uid() and campus_id = my_campus() and removed_at is null);
create policy "edit own listings" on public.listings for update to authenticated using (seller_id = auth.uid() or is_ops());
create policy "delete own listings" on public.listings for delete to authenticated using (seller_id = auth.uid());
create policy "own listing saves" on public.listing_saves for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ── Announcements and notifications ─────────────────────────────────────────────────────────
create policy "students read announcements meant for them" on public.announcements for select to authenticated using (announcement_for_me(announcements));
create policy "ICTC and unions send" on public.announcements for insert to authenticated with check (
  sent_by = auth.uid() and campus_id = my_campus() and can_send_announcement(sender, programme)
);
create policy "own reads" on public.announcement_reads for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "mark own notifications read" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own notification settings" on public.notification_prefs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ── Lecturer tools ──────────────────────────────────────────────────────────────────────────
create policy "campus reads courses" on public.courses for select to authenticated using (campus_id = my_campus());
create policy "campus reads course lecturers" on public.course_lecturers for select to authenticated using (true);
create policy "student and lecturer read bookings" on public.office_bookings for select to authenticated using (student_id = auth.uid() or lecturer_id = auth.uid());
create policy "students book office hours" on public.office_bookings for insert to authenticated with check (student_id = auth.uid() and status = 'new');
create policy "lecturer answers bookings" on public.office_bookings for update to authenticated using (lecturer_id = auth.uid());

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Server actions: orders and money
-- ════════════════════════════════════════════════════════════════════════════════════════════

create function public.notify(p_user uuid, p_kind text, p_icon text, p_title text, p_body text, p_href text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, kind, icon, title, body, href) values (p_user, p_kind, p_icon, p_title, p_body, p_href)
$$;

create function public.log_order(p_order uuid, p_status public.order_status) returns void
language sql security definer set search_path = public as $$
  insert into order_events (order_id, status, actor_id) values (p_order, p_status, auth.uid())
$$;

-- Place an order from one store. Prices, fees and totals come from the database, not the phone.
-- p_lines: [{"product_id": "…", "qty": 2}, …]. Returns the new order's id (status pending_payment).
create function public.place_order(
  p_vendor uuid, p_lines jsonb, p_fulfillment public.fulfillment, p_drop_spot text,
  p_schedule text, p_payment public.payment_method, p_runner_choice text default 'auto'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v vendors%rowtype;
  c campuses%rowtype;
  kind text;
  line jsonb;
  p products%rowtype;
  n int := 0;
  subtotal bigint := 0;
  delivery_base bigint := 0;
  delivery bigint := 0;
  promo boolean := false;
  service bigint;
  new_id uuid;
  new_code text;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  kind := case when has_role('student') then 'student' when has_role('staff') then 'staff' end;
  if kind is null then raise exception 'verified_students_and_staff_only'; end if;

  select * into v from vendors where id = p_vendor;
  if not found or v.campus_id <> my_campus() then raise exception 'store_not_found'; end if;
  select * into c from campuses where id = v.campus_id;
  if c.paused then raise exception 'campus_paused: %', coalesce(c.pause_reason, ''); end if;
  if not v.is_open and coalesce(p_schedule, 'ASAP') = 'ASAP' then raise exception 'store_closed'; end if;
  if p_fulfillment = 'delivery' and not v.offers_delivery then raise exception 'no_delivery'; end if;
  if p_fulfillment = 'pickup' and not v.offers_pickup then raise exception 'no_pickup'; end if;
  if p_fulfillment = 'delivery' and not exists (select 1 from drop_spots d where d.id = p_drop_spot and d.campus_id = v.campus_id) then
    raise exception 'drop_spot_required';
  end if;
  if p_runner_choice not in ('auto', 'choose') then raise exception 'bad_runner_choice'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'empty_cart'; end if;

  new_id := gen_random_uuid();
  loop
    new_code := 'CH-' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from orders where code = new_code);
  end loop;

  -- Insert first with zero totals, then the lines, then the computed totals.
  insert into orders (id, code, campus_id, buyer_id, buyer_kind, vendor_id, fulfillment, drop_spot_id, schedule_label,
                      payment_method, subtotal_kobo, service_kobo, total_kobo, edible, runner_choice)
  values (new_id, new_code, v.campus_id, auth.uid(), kind, v.id, p_fulfillment,
          case when p_fulfillment = 'delivery' then p_drop_spot end, coalesce(p_schedule, 'ASAP'),
          p_payment, 0, 0, 0, v.category in ('food', 'drinks'), p_runner_choice);

  for line in select * from jsonb_array_elements(p_lines) loop
    select * into p from products where id = (line ->> 'product_id')::uuid and vendor_id = v.id;
    if not found then raise exception 'item_not_in_this_store'; end if;
    if p.sold_out then raise exception 'sold_out: %', p.name; end if;
    if (line ->> 'qty')::int not between 1 and 50 then raise exception 'bad_quantity'; end if;
    if p.stock is not null and p.stock < (line ->> 'qty')::int then raise exception 'not_enough_stock: %', p.name; end if;
    n := n + 1;
    insert into order_lines (order_id, line_no, product_id, name, emoji, unit_price_kobo, qty)
    values (new_id, n, p.id, p.name, p.emoji, p.price_kobo, (line ->> 'qty')::int);
    subtotal := subtotal + p.price_kobo * (line ->> 'qty')::int;
  end loop;

  if p_fulfillment = 'delivery' then
    delivery_base := v.delivery_fee_kobo;
    promo := v.free_delivery_over_kobo is not null and subtotal >= v.free_delivery_over_kobo;
    delivery := case when promo then 0 else delivery_base end;
  end if;
  service := service_fee_kobo(subtotal);

  update orders set subtotal_kobo = subtotal, delivery_base_kobo = delivery_base, delivery_kobo = delivery,
         promo_free_delivery = promo, service_kobo = service, total_kobo = subtotal + delivery + service
   where id = new_id;
  insert into order_secrets (order_id, pickup_code) values (new_id, lpad((floor(random() * 10000))::int::text, 4, '0'));
  perform log_order(new_id, 'pending_payment');
  return new_id;
end $$;

-- Called by the server (Paystack webhook) once a charge is confirmed. Holds the money in escrow
-- and tells the store. Service role only.
create function public.record_payment(p_reference text, p_amount_kobo bigint, p_raw jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  pay payments%rowtype;
  o orders%rowtype;
  l record;
begin
  select * into pay from payments where reference = p_reference for update;
  if not found then raise exception 'unknown_reference'; end if;
  if pay.status = 'success' then return; end if;               -- webhooks can arrive twice
  if pay.amount_kobo <> p_amount_kobo then
    update payments set status = 'failed', raw = p_raw where id = pay.id;
    raise exception 'amount_mismatch';
  end if;
  update payments set status = 'success', paid_at = now(), raw = p_raw where id = pay.id;

  if pay.purpose = 'order' then
    select * into o from orders where id = pay.purpose_id for update;
    if o.status <> 'pending_payment' then return; end if;
    update orders set status = 'placed' where id = o.id;
    insert into order_events (order_id, status) values (o.id, 'placed');
    insert into ledger_entries (campus_id, order_id, payment_id, account, party_id, amount_kobo, kind)
    values (o.campus_id, o.id, pay.id, 'escrow', null, o.total_kobo, 'hold');
    for l in select product_id, qty from order_lines where order_id = o.id loop
      update products set stock = stock - l.qty, sold_out = (stock - l.qty) <= 0 where id = l.product_id and stock is not null;
    end loop;
    perform notify(vm.user_id, 'orders', 'receipt-outline', 'New order ' || o.code, null, '/business')
       from vendor_members vm where vm.vendor_id = o.vendor_id;
  elsif pay.purpose = 'ticket' then
    update tickets set status = 'valid', payment_id = pay.id where id = pay.purpose_id;
  end if;
end $$;

-- Creates the payment row for a Paystack reference, with the amount taken from the database.
-- Service role only (the server calls Paystack, then this).
create function public.create_payment(p_purpose public.payment_purpose, p_purpose_id uuid, p_reference text) returns uuid
language plpgsql security definer set search_path = public as $$
declare amount bigint; payer uuid; campus text; id uuid;
begin
  if p_purpose = 'order' then
    select total_kobo, buyer_id, campus_id into amount, payer, campus from orders where orders.id = p_purpose_id and status = 'pending_payment';
  elsif p_purpose = 'ticket' then
    select t.total_kobo, t.holder_id, e.campus_id into amount, payer, campus from tickets t join events e on e.id = t.event_id where t.id = p_purpose_id and t.status = 'pending_payment';
  else
    raise exception 'not_supported_yet';
  end if;
  if amount is null then raise exception 'nothing_to_pay'; end if;
  insert into payments (campus_id, payer_id, purpose, purpose_id, reference, amount_kobo)
  values (campus, payer, p_purpose, p_purpose_id, p_reference, amount) returning payments.id into id;
  return id;
end $$;

-- The store moves an order along: accept, start preparing, mark it sealed and ready, or decline.
-- Marking a delivery ready needs the seal number on the bag.
create function public.vendor_update_order(p_order uuid, p_status public.order_status, p_seal text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found or not is_vendor_member(o.vendor_id) then raise exception 'not_your_order'; end if;
  if not (
    (o.status = 'placed' and p_status in ('accepted', 'cancelled'))
    or (o.status = 'accepted' and p_status = 'preparing')
    or (o.status = 'preparing' and p_status = 'ready')
  ) then raise exception 'bad_step: % → %', o.status, p_status; end if;

  if p_status = 'ready' and o.fulfillment = 'delivery' then
    if coalesce(trim(p_seal), '') = '' then raise exception 'seal_required'; end if;
    update orders set status = 'ready', seal_no = trim(p_seal) where id = o.id;
  elsif p_status = 'cancelled' then
    update orders set status = 'cancelled' where id = o.id;
    insert into ledger_entries (campus_id, order_id, account, party_id, amount_kobo, kind) values
      (o.campus_id, o.id, 'escrow', null, -o.total_kobo, 'refund'),
      (o.campus_id, o.id, 'buyer', o.buyer_id, o.total_kobo, 'refund');
    perform notify(o.buyer_id, 'orders', 'refresh-circle-outline', 'Order ' || o.code || ' was declined', 'Every naira is on its way back to you.', '/order/' || o.id);
  else
    update orders set status = p_status where id = o.id;
  end if;
  perform log_order(o.id, p_status);
  if p_status in ('accepted', 'ready') then
    perform notify(o.buyer_id, 'orders', 'bag-handle-outline',
      case when p_status = 'accepted' then 'The store accepted ' || o.code else o.code || ' is sealed and ready' end, null, '/order/' || o.id);
  end if;
end $$;

-- A runner takes a delivery. "auto" orders are assigned at once; "choose" orders get an offer
-- the student picks from. Food and drinks need a Trusted runner or above.
create function public.runner_accept(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; r runners%rowtype;
begin
  select * into r from runners where user_id = auth.uid();
  if not found or not r.active or r.verified_at is null then raise exception 'not_an_active_runner'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.campus_id <> r.campus_id or o.fulfillment <> 'delivery' then raise exception 'not_available'; end if;
  if o.runner_id is not null or o.status not in ('accepted', 'preparing', 'ready') then raise exception 'already_taken'; end if;
  if o.edible and r.tier = 'new' then raise exception 'trusted_runners_only'; end if;
  if o.buyer_id = r.user_id then raise exception 'cannot_deliver_own_order'; end if;
  if o.runner_choice = 'choose' then
    insert into runner_offers (order_id, runner_id) values (o.id, r.user_id) on conflict do nothing;
    return 'offered';
  end if;
  update orders set runner_id = r.user_id where id = o.id;
  return 'assigned';
end $$;

-- The student picks one of the runners who offered.
create function public.choose_runner(p_order uuid, p_runner uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.buyer_id <> auth.uid() then raise exception 'not_your_order'; end if;
  if o.runner_id is not null then raise exception 'runner_already_chosen'; end if;
  if not exists (select 1 from runner_offers where order_id = o.id and runner_id = p_runner) then raise exception 'no_such_offer'; end if;
  update orders set runner_id = p_runner where id = o.id;
end $$;

-- The runner scans the seal at the store: it must match the bag the store sealed.
create function public.runner_pickup(p_order uuid, p_seal text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.runner_id is distinct from auth.uid() then raise exception 'not_your_delivery'; end if;
  if o.status <> 'ready' then raise exception 'not_ready'; end if;
  if o.seal_no is distinct from trim(p_seal) then raise exception 'seal_mismatch'; end if;
  update orders set status = 'on_the_way' where id = o.id;
  perform log_order(o.id, 'on_the_way');
  perform notify(o.buyer_id, 'orders', 'bicycle-outline', o.code || ' is on the way', null, '/order/' || o.id);
end $$;

-- Releases escrow when an order completes: the store gets its sales less commission, the runner
-- their badge share of the delivery fee (a store's own free-delivery promo comes out of its share),
-- Campus Hub keeps the commission, the service fee and the rest of the delivery fee.
create function public.release_escrow(o public.orders) returns void
language plpgsql security definer set search_path = public as $$
declare
  commission bigint := round(o.subtotal_kobo * commission_rate());
  runner_pay bigint := 0;
  vendor_net bigint;
  platform bigint;
  tier badge_tier;
begin
  if o.fulfillment = 'delivery' and o.runner_id is not null then
    select r.tier into tier from runners r where r.user_id = o.runner_id;
    runner_pay := round(o.delivery_base_kobo * runner_share(tier));
  end if;
  vendor_net := o.subtotal_kobo - commission - case when o.promo_free_delivery then o.delivery_base_kobo else 0 end;
  platform := o.total_kobo - vendor_net - runner_pay;
  insert into ledger_entries (campus_id, order_id, account, party_id, amount_kobo, kind) values
    (o.campus_id, o.id, 'escrow', null, -o.total_kobo, 'release'),
    (o.campus_id, o.id, 'vendor', o.vendor_id, vendor_net, 'release'),
    (o.campus_id, o.id, 'platform', null, platform, 'commission');
  if runner_pay > 0 then
    insert into ledger_entries (campus_id, order_id, account, party_id, amount_kobo, kind)
    values (o.campus_id, o.id, 'runner', o.runner_id, runner_pay, 'release');
    update runners set drops = drops + 1 where user_id = o.runner_id;
  end if;
end $$;
revoke execute on function public.release_escrow(public.orders) from public;

-- The student scans the seal at the door. A match completes the order and pays the store and
-- the runner. A mismatch is an error: the app then offers refuse_delivery.
create function public.confirm_delivery(p_order uuid, p_seal text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.buyer_id <> auth.uid() then raise exception 'not_your_order'; end if;
  if o.status <> 'on_the_way' then raise exception 'not_on_the_way'; end if;
  if o.seal_no is distinct from trim(p_seal) then raise exception 'seal_mismatch'; end if;
  update orders set status = 'delivered', arrived_at = coalesce(arrived_at, now()) where id = o.id returning * into o;
  perform log_order(o.id, 'delivered');
  perform release_escrow(o);
  perform notify(o.runner_id, 'orders', 'cash-outline', 'Paid for ' || o.code, 'The student confirmed the seal.', '/runner');
end $$;

-- The student refuses a bag with a broken seal: full refund, no payout, and the team is told.
create function public.refuse_delivery(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.buyer_id <> auth.uid() then raise exception 'not_your_order'; end if;
  if o.status <> 'on_the_way' then raise exception 'not_on_the_way'; end if;
  update orders set status = 'refunded', issue = 'seal_broken' where id = o.id;
  perform log_order(o.id, 'refunded');
  insert into ledger_entries (campus_id, order_id, account, party_id, amount_kobo, kind) values
    (o.campus_id, o.id, 'escrow', null, -o.total_kobo, 'refund'),
    (o.campus_id, o.id, 'buyer', o.buyer_id, o.total_kobo, 'refund');
  insert into reports (campus_id, reporter_id, target_type, target_id, reason)
  values (o.campus_id, o.buyer_id, 'order', o.id::text, 'seal_broken');
end $$;

-- At the counter: the store types the student's pickup code. A match completes the order.
create function public.collect_pickup(p_order uuid, p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; code text;
begin
  select * into o from orders where id = p_order for update;
  if not found or not is_vendor_member(o.vendor_id) then raise exception 'not_your_order'; end if;
  if o.fulfillment <> 'pickup' or o.status <> 'ready' then raise exception 'not_ready_for_pickup'; end if;
  select pickup_code into code from order_secrets where order_id = o.id;
  if code is distinct from trim(p_code) then raise exception 'wrong_code'; end if;
  update orders set status = 'collected' where id = o.id returning * into o;
  perform log_order(o.id, 'collected');
  perform release_escrow(o);
end $$;

-- What a store or runner can withdraw: everything released to them, less payouts already made.
create function public.available_balance(p_party_type text, p_party_id uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_kobo), 0)::bigint from ledger_entries
  where account = p_party_type and party_id = p_party_id
$$;

create function public.request_payout(p_party_type text, p_party_id uuid, p_amount_kobo bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare id uuid; campus text;
begin
  if p_party_type = 'runner' and p_party_id <> auth.uid() then raise exception 'not_yours'; end if;
  if p_party_type = 'vendor' and not is_vendor_member(p_party_id, array['owner']::vendor_role[]) then raise exception 'owners_only'; end if;
  if p_party_type not in ('runner', 'vendor') then raise exception 'bad_party'; end if;
  if not exists (select 1 from payout_accounts where party_type = p_party_type and party_id = p_party_id and verified_at is not null) then
    raise exception 'add_a_verified_payout_account_first';
  end if;
  if p_amount_kobo <= 0 or p_amount_kobo > available_balance(p_party_type, p_party_id) then raise exception 'more_than_available'; end if;
  campus := my_campus();
  insert into payouts (party_type, party_id, amount_kobo) values (p_party_type, p_party_id, p_amount_kobo) returning payouts.id into id;
  insert into ledger_entries (campus_id, account, party_id, amount_kobo, kind) values (campus, p_party_type, p_party_id, -p_amount_kobo, 'payout');
  return id;
end $$;

-- Book event tickets: the price comes from the tier; payment then makes the ticket valid.
create function public.reserve_tickets(p_tier uuid, p_qty int) returns uuid
language plpgsql security definer set search_path = public as $$
declare tier ticket_tiers%rowtype; e events%rowtype; sold int; id uuid;
begin
  if not (has_role('student') or has_role('staff')) then raise exception 'verified_students_and_staff_only'; end if;
  select * into tier from ticket_tiers where ticket_tiers.id = p_tier;
  select * into e from events where events.id = tier.event_id;
  if not found or e.campus_id <> my_campus() then raise exception 'event_not_found'; end if;
  if p_qty not between 1 and 10 then raise exception 'bad_quantity'; end if;
  select coalesce(sum(qty), 0) into sold from tickets where tier_id = p_tier and status in ('valid', 'used', 'pending_payment');
  if tier.quantity is not null and sold + p_qty > tier.quantity then raise exception 'sold_out'; end if;
  insert into tickets (event_id, tier_id, holder_id, qty, total_kobo, status)
  values (e.id, tier.id, auth.uid(), p_qty,
          tier.price_kobo * p_qty + case when tier.price_kobo > 0 then service_fee_kobo(tier.price_kobo * p_qty) else 0 end,
          case when tier.price_kobo = 0 then 'valid' else 'pending_payment' end)
  returning tickets.id into id;
  return id;
end $$;

-- Hand a valid ticket to a friend on the same campus.
create function public.transfer_ticket(p_ticket uuid, p_to uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update tickets set holder_id = p_to, transferred_from = auth.uid(), code = encode(gen_random_bytes(9), 'hex')
   where id = p_ticket and holder_id = auth.uid() and status = 'valid'
     and exists (select 1 from profiles where id = p_to and campus_id = my_campus());
  if not found then raise exception 'cannot_transfer'; end if;
end $$;

-- Server-only actions: only the service role (our backend) may call them.
revoke execute on function public.record_payment(text, bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.create_payment(public.payment_purpose, uuid, text) from public, anon, authenticated;
revoke execute on function public.notify(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.log_order(uuid, public.order_status) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.record_payment(text, bigint, jsonb) to service_role;
    grant execute on function public.create_payment(public.payment_purpose, uuid, text) to service_role;
  end if;
end $$;

-- Live updates for chats, orders and notifications (Supabase Realtime), when available.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.orders, public.order_events, public.notifications, public.announcements;
  end if;
end $$;
