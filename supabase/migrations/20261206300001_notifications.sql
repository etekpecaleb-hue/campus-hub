-- Campus Hub · notifications: phones that get pushes, the delivery queue (outbox) that the
-- notify-dispatch function drains through the Expo Push API (and Termii SMS for critical order
-- steps when a person has no phone registered), alert settings per category, and the triggers
-- that queue order, announcement and event/ticket alerts.
--
-- Inbox first. Every notification is a row in `notifications` (the in-app inbox). A trigger
-- queues one push for each new row, so anything that calls notify() / notify_user() reaches the
-- phone too. Settings only silence pushes; everything still lands in the inbox.
--
-- Never a pickup code, ticket code or seal number in a notification: they show on lock screens.
-- prepare_notification() removes them from any notification about an order or a ticket.

-- ── Portals ─────────────────────────────────────────────────────────────────────────────────
-- Which app shows a notification and which phones get its push. Keep in step with PORTAL_ACCESS
-- in src/lib/backend/portals.ts (a unit test compares the two).
create function public.is_notify_portal(p text) returns boolean language sql immutable as $$
  select p = any (array['student', 'staff', 'vendor', 'runner', 'ictc', 'sug', 'ops', 'hq'])
$$;

-- ── The inbox ───────────────────────────────────────────────────────────────────────────────
alter table public.notifications
  add column portal     text check (public.is_notify_portal(portal)),
  add column category   text check (category in ('orders', 'announcements', 'chats', 'events', 'account')),
  add column priority   text check (priority in ('normal', 'urgent', 'critical')),
  add column dedupe_key text,                       -- set by generated alerts: the same alert is never made twice
  add column order_id   uuid references public.orders (id) on delete set null,
  add column ticket_id  uuid references public.tickets (id) on delete set null;
update public.notifications
   set portal = 'student', priority = 'normal',
       category = case kind when 'orders' then 'orders' when 'account' then 'account' when 'social' then 'chats' else 'announcements' end
 where portal is null;
alter table public.notifications
  alter column portal set not null,
  alter column category set not null,
  alter column priority set not null;
create unique index notifications_dedupe_idx on public.notifications (user_id, dedupe_key) where dedupe_key is not null;
create index notifications_inbox_idx on public.notifications (user_id, portal, created_at desc);

-- ── Alert settings ──────────────────────────────────────────────────────────────────────────
-- Pushes by category: orders, announcements, chats, events. Account and security alerts are
-- always on. (`social` and `campus` were the prototype's inbox groups; pushes don't read them.)
alter table public.notification_prefs
  add column announcements boolean not null default true,
  add column chats         boolean not null default true,
  add column events        boolean not null default true,
  add column updated_at    timestamptz not null default now();

-- ── Phones ──────────────────────────────────────────────────────────────────────────────────
-- One row per phone and portal: each portal keeps its own sign-in, so one phone can get the
-- student app's pushes for one account and the runner app's for another. Written only through
-- register_push_device(); signing out of a portal forgets the phone (forget_push_device).
create table public.push_devices (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  portal       text not null check (public.is_notify_portal(portal)),
  platform     text not null check (platform in ('ios', 'android')),
  token        text not null check (
                 length(token) <= 256
                 and (token ~ '^(ExponentPushToken|ExpoPushToken)\[[^]]{1,200}\]$'
                      or token ~* '^[0-9a-z]{8}-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{12}$')),
  app_version  text check (length(app_version) <= 40),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (token, portal)
);
create index push_devices_user_idx on public.push_devices (user_id, portal);

-- ── The delivery queue ──────────────────────────────────────────────────────────────────────
-- One row per push to send. notify-dispatch claims rows (SKIP LOCKED, so two runs never take the
-- same row), sends them, and records which phones have it (`sent_to`), so a retry only goes to
-- the phones that didn't. On the phone, a retried push replaces the first (same collapse id).
create table public.notification_outbox (
  id              bigserial primary key,
  notification_id uuid unique references public.notifications (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  portal          text not null check (public.is_notify_portal(portal)),
  category        text not null check (category in ('orders', 'announcements', 'chats', 'events', 'account')),
  -- normal: follows the person's settings and quiet hours. urgent: ignores quiet hours.
  -- critical: an order step the buyer must act on now; ignores quiet hours, and goes by SMS when
  -- the person has no phone registered for pushes.
  priority        text not null check (priority in ('normal', 'urgent', 'critical')),
  title           text not null,
  body            text,
  href            text,
  status          text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'skipped', 'failed')),
  outcome         text check (outcome in ('push', 'sms', 'no_device', 'muted', 'read', 'expired', 'failed')),
  sent_to         uuid[] not null default '{}',
  attempts        int not null default 0,
  last_error      text,
  next_try_at     timestamptz not null default now(),
  expires_at      timestamptz not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  sent_at         timestamptz
);
create index notification_outbox_due_idx on public.notification_outbox (next_try_at) where status = 'queued';
create index notification_outbox_sending_idx on public.notification_outbox (updated_at) where status = 'sending';
create index notification_outbox_sms_idx on public.notification_outbox (user_id, sent_at) where outcome = 'sms';
create index notification_outbox_done_idx on public.notification_outbox (updated_at) where status in ('sent', 'skipped', 'failed');

-- Expo's push tickets, kept until their receipts are checked (after 15 minutes): a receipt saying
-- DeviceNotRegistered removes the phone.
create table public.push_tickets (
  ticket_id  text primary key,
  device_id  uuid not null references public.push_devices (id) on delete cascade,
  outbox_id  bigint references public.notification_outbox (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- An announcement reaches everyone it's meant for in batches (notify-dispatch calls
-- expand_broadcasts), so sending to the whole school doesn't hold up the ICTC's request.
create table public.notification_broadcasts (
  id              bigserial primary key,
  announcement_id uuid not null unique references public.announcements (id) on delete cascade,
  cursor_user     uuid,                             -- people are reached in id order; the last one reached
  reached         int not null default 0,
  status          text not null default 'queued' check (status in ('queued', 'done')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Helpers
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- The shared app (Market, orders, the inbox) is the student portal, or the staff portal for
-- lecturers and staff who aren't students.
create function public.shared_app_portal(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from user_roles r join profiles p on p.id = r.user_id and p.campus_id = r.campus_id
                  where r.user_id = p_user and r.role = 'staff')
     and not exists (select 1 from user_roles r join profiles p on p.id = r.user_id and p.campus_id = r.campus_id
                      where r.user_id = p_user and r.role = 'student')
    then 'staff' else 'student' end
$$;

-- Replaces a secret (a pickup code, ticket code or seal number) wherever it stands on its own in
-- a text. "CH-2291" keeps its digits even when the pickup code is 2291.
create function public.scrub_secret(p_text text, p_secret text) returns text
language sql immutable as $$
  select case
    when p_text is null or length(coalesce(trim(p_secret), '')) < 3 then p_text
    else regexp_replace(p_text,
      '(?<![[:alnum:]-])' || regexp_replace(trim(p_secret), '([][*+?.^${}()|\\-])', '\\\1', 'g') || '(?![[:alnum:]])',
      '••••', 'gi')
  end
$$;

-- How long a push is still worth sending. A job offer is stale in half an hour, an order step in
-- a few hours; announcements and account notices wait for a phone that's been off for days.
create function public.notify_ttl(p_category text, p_portal text) returns interval
language sql immutable as $$
  select case
    when p_category = 'orders' and p_portal = 'runner' then interval '30 minutes'
    when p_category = 'orders' then interval '3 hours'
    when p_category = 'events' then interval '12 hours'
    when p_category = 'chats' then interval '1 day'
    else interval '3 days'
  end
$$;

-- "Fri 12 Dec, 8:00 PM" on the campus clock.
create function public.notify_when(p_at timestamptz, p_time_zone text) returns text
language sql stable as $$
  select to_char(p_at at time zone coalesce(p_time_zone, 'Africa/Lagos'), 'Dy FMDD Mon, FMHH12:MI AM')
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Every notification: tidy it on the way in, then queue its push
-- ════════════════════════════════════════════════════════════════════════════════════════════

create function public.prepare_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  t tickets%rowtype;
  link text;
  code text;
begin
  -- What it's about. Older notify() calls only give the link (/order/<id>, /ticket/<id>).
  if new.order_id is null then
    link := substring(new.href from '^/order/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$');
    if link is not null then select * into o from orders where id = link::uuid; new.order_id := o.id; end if;
  else
    select * into o from orders where id = new.order_id;
  end if;
  if new.ticket_id is null then
    link := substring(new.href from '^/ticket/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$');
    if link is not null then select * into t from tickets where id = link::uuid; new.ticket_id := t.id; end if;
  else
    select * into t from tickets where id = new.ticket_id;
  end if;

  -- Never a pickup code, seal number or ticket code: notifications show on lock screens.
  if o.id is not null then
    code := (select pickup_code from order_secrets where order_id = o.id);
    new.title := scrub_secret(scrub_secret(new.title, o.seal_no), code);
    new.body := scrub_secret(scrub_secret(new.body, o.seal_no), code);
  end if;
  if t.id is not null then
    new.title := scrub_secret(new.title, t.code);
    new.body := scrub_secret(new.body, t.code);
  end if;

  -- Which app shows it: the one its link opens. The buyer's order steps go to the account they
  -- ordered with (student or staff).
  if new.portal is null then
    new.portal := case
      when o.id is not null and o.buyer_id = new.user_id and coalesce(new.href, '') !~ '^/(business|runner|ops)' then o.buyer_kind
      when new.href ~ '^/business(/|\?|$)' then 'vendor'
      when new.href ~ '^/runner(/|\?|$)' then 'runner'
      when new.href ~ '^/ops(/|\?|$)' then 'ops'
      when new.href ~ '^/ictc(/|\?|$)' then 'ictc'
      when new.href ~ '^/sug(/|\?|$)' then 'sug'
      when new.href ~ '^/hq(/|\?|$)' then 'hq'
      when new.href ~ '^/staff(/|\?|$)' then 'staff'
      else shared_app_portal(new.user_id)
    end;
  end if;

  if new.category is null then
    new.category := case new.kind
      when 'orders' then 'orders'
      when 'account' then 'account'
      when 'social' then 'chats'
      else case when t.id is not null or new.href ~ '^/(event|ticket)s?(/|$)' then 'events' else 'announcements' end
    end;
  end if;

  -- An order step the buyer must act on now is critical: the bag is on its way to their drop
  -- spot, or a pickup is waiting at the counter.
  if new.priority is null then
    new.priority := case
      when o.id is not null and o.buyer_id = new.user_id
       and (o.status = 'on_the_way' or (o.status = 'ready' and o.fulfillment = 'pickup')) then 'critical'
      else 'normal'
    end;
  end if;
  return new;
end $$;

create trigger notifications_prepare before insert on public.notifications
  for each row execute function public.prepare_notification();

create function public.queue_notification_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notification_outbox (notification_id, user_id, portal, category, priority, title, body, href, expires_at)
  values (new.id, new.user_id, new.portal, new.category, new.priority, new.title, new.body, new.href,
          now() + notify_ttl(new.category, new.portal))
  on conflict (notification_id) do nothing;
  return null;
end $$;

create trigger notifications_queue_push after insert on public.notifications
  for each row execute function public.queue_notification_push();

-- The full way to notify someone (server code only). With a dedupe key the same alert is made
-- once however often it's asked for; returns null when it already exists.
create function public.notify_user(
  p_user uuid, p_category text, p_kind text, p_icon text, p_title text, p_body text, p_href text,
  p_dedupe text default null, p_portal text default null, p_priority text default 'normal',
  p_order uuid default null, p_ticket uuid default null, p_photo text default null, p_actor uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  insert into notifications (user_id, kind, icon, title, body, href, actor_id, photo_url, portal, category, priority, dedupe_key, order_id, ticket_id)
  values (p_user, p_kind, p_icon, p_title, p_body, p_href, p_actor, p_photo, p_portal, p_category, p_priority, p_dedupe, p_order, p_ticket)
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing
  returning id into new_id;
  return new_id;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- What queues alerts
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Orders. The order actions (security migration) already tell the store about a paid order and
-- the buyer when the store accepts, seals, declines or refunds and when the runner leaves; those
-- arrive through notify() and are pushed like any notification. This adds the steps they don't
-- cover: a runner taking the delivery, a new job for the runners online, and a bag refused at the
-- door with a broken seal.
create function public.queue_order_alerts() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  store text;
  spot text;
  rider text;
  r runners%rowtype;
begin
  select name into store from vendors where id = new.vendor_id;
  select label into spot from drop_spots where id = new.drop_spot_id;
  store := coalesce(store, 'The store');
  spot := coalesce(spot, 'the drop spot');

  if new.runner_id is not null and new.runner_id is distinct from old.runner_id then
    select nullif(first_name, '') into rider from profiles where id = new.runner_id;
    select * into r from runners where user_id = new.runner_id;
    perform notify_user(new.buyer_id, 'orders', 'orders', 'bicycle', coalesce(rider, 'A runner') || ' is your runner',
      new.code || ' · ' || case r.tier when 'legend' then 'Campus Legend' when 'gold' then 'Gold runner'
                                       when 'trusted' then 'Trusted runner' else 'New runner' end
               || case when r.drops > 0 then ' · ' || r.drops || ' drops' else '' end,
      '/order/' || new.id, p_dedupe => 'order:' || new.id || ':runner:' || new.runner_id,
      p_portal => new.buyer_kind, p_order => new.id);
    perform notify_user(new.runner_id, 'orders', 'orders', 'bicycle', 'You’re delivering ' || new.code,
      store || ' → ' || spot, '/runner', p_dedupe => 'order:' || new.id || ':assigned:' || new.runner_id,
      p_portal => 'runner', p_priority => 'urgent', p_order => new.id);
  end if;

  if new.status is distinct from old.status then
    -- A delivery the store accepted: every runner online who may carry it (Trusted and above for
    -- food and drinks) hears about the job.
    if new.status = 'accepted' and new.fulfillment = 'delivery' and new.runner_id is null then
      perform notify_user(rr.user_id, 'orders', 'orders', 'bicycle', 'New delivery job',
        store || ' → ' || spot || ' · you earn ₦'
          || to_char(round(new.delivery_base_kobo * runner_share(rr.tier)) / 100.0, 'FM999,999,990'),
        '/runner', p_dedupe => 'order:' || new.id || ':job', p_portal => 'runner', p_order => new.id)
      from runners rr
      where rr.campus_id = new.campus_id and rr.active and rr.verified_at is not null
        and (not new.edible or rr.tier <> 'new') and rr.user_id <> new.buyer_id;
    end if;

    if new.status = 'refunded' and new.issue = 'seal_broken' then
      perform notify_user(new.buyer_id, 'orders', 'orders', 'refresh-circle', 'Refund on its way for ' || new.code,
        'You refused a bag with a broken seal. Every naira is coming back to you.', '/order/' || new.id,
        p_dedupe => 'order:' || new.id || ':refunded', p_portal => new.buyer_kind, p_order => new.id);
      if new.runner_id is not null then
        perform notify_user(new.runner_id, 'orders', 'orders', 'alert-circle', new.code || ' was refused at the door',
          'The student reported a broken seal. The Campus Hub team will review the trip.', '/runner',
          p_dedupe => 'order:' || new.id || ':refused', p_portal => 'runner', p_order => new.id);
      end if;
      perform notify_user(vm.user_id, 'orders', 'orders', 'alert-circle', new.code || ' was refused at the door',
        'The seal was reported broken and the order was refunded. The team will review it.', '/business',
        p_dedupe => 'order:' || new.id || ':refused', p_portal => 'vendor', p_order => new.id)
      from vendor_members vm where vm.vendor_id = new.vendor_id;
    end if;
  end if;
  return null;
end $$;

create trigger orders_queue_alerts after update of status, runner_id on public.orders
  for each row execute function public.queue_order_alerts();

-- Tickets: booked (paid, or free), passed on by a friend, refunded (event cancelled).
create function public.queue_ticket_alerts() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e events%rowtype;
  tz text;
  sender text;
  booked boolean;
  passed boolean := false;
  refunded boolean := false;
begin
  select * into e from events where id = new.event_id;
  select time_zone into tz from campuses where id = e.campus_id;
  -- (OLD only exists for updates, so it's read only there.)
  if tg_op = 'INSERT' then
    booked := new.status = 'valid';
  else
    booked := new.status = 'valid' and old.status <> 'valid' and old.holder_id = new.holder_id;
    passed := new.status = 'valid' and new.holder_id is distinct from old.holder_id;
    refunded := new.status = 'refunded' and old.status in ('valid', 'used');
  end if;

  if booked then
    perform notify_user(new.holder_id, 'events', 'campus', 'ticket', 'You’re going to ' || e.title,
      new.qty || case when new.qty = 1 then ' ticket · ' else ' tickets · ' end || notify_when(e.starts_at, tz) || ' · ' || e.venue,
      '/ticket/' || new.id, p_dedupe => 'ticket:' || new.id || ':valid', p_ticket => new.id, p_photo => e.photo_url);
  end if;

  if passed then
    select nullif(first_name, '') into sender from profiles where id = coalesce(new.transferred_from, old.holder_id);
    perform notify_user(new.holder_id, 'events', 'campus', 'ticket', coalesce(sender, 'A friend') || ' sent you a ticket',
      e.title || ' · ' || notify_when(e.starts_at, tz), '/ticket/' || new.id,
      p_dedupe => 'ticket:' || new.id || ':to:' || new.holder_id, p_ticket => new.id, p_photo => e.photo_url);
  end if;

  if refunded then
    perform notify_user(new.holder_id, 'events', 'campus', 'refresh-circle', 'Your ticket for ' || e.title || ' was refunded',
      'Every naira is on its way back to you.', '/tickets', p_dedupe => 'ticket:' || new.id || ':refunded', p_ticket => new.id);
  end if;
  return null;
end $$;

create trigger tickets_queue_alerts after insert or update of status, holder_id on public.tickets
  for each row execute function public.queue_ticket_alerts();

-- Events: a new time or venue reaches everyone holding a ticket.
create function public.queue_event_alerts() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text;
begin
  if new.starts_at is not distinct from old.starts_at and new.venue is not distinct from old.venue then return null; end if;
  select time_zone into tz from campuses where id = new.campus_id;
  perform notify_user(h.holder_id, 'events', 'campus', 'calendar', new.title || ' has moved',
    'Now ' || notify_when(new.starts_at, tz) || ' at ' || new.venue, '/event/' || new.id,
    p_dedupe => 'event:' || new.id || ':moved:' || extract(epoch from new.starts_at)::bigint || ':' || md5(new.venue),
    p_priority => case when new.starts_at < now() + interval '1 day' then 'urgent' else 'normal' end,
    p_photo => new.photo_url)
  from (select distinct holder_id from tickets where event_id = new.id and status = 'valid') h;
  return null;
end $$;

create trigger events_queue_alerts after update of starts_at, venue on public.events
  for each row execute function public.queue_event_alerts();

-- "We'll remind you 2 hours before": run by notify-dispatch every minute; each holder hears once.
create function public.queue_event_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(made) into n from (
    select notify_user(t.holder_id, 'events', 'campus', 'alarm',
             e.title || ' starts at ' || to_char(e.starts_at at time zone c.time_zone, 'FMHH12:MI AM'),
             e.venue || ' · your ticket opens offline', '/ticket/' || t.id,
             p_dedupe => 'event:' || e.id || ':reminder', p_ticket => t.id, p_photo => e.photo_url) as made
      from events e
      join campuses c on c.id = e.campus_id
      join tickets t on t.event_id = e.id and t.status = 'valid'
     where e.starts_at > now() and e.starts_at <= now() + interval '2 hours'
  ) x;
  return n;
end $$;

-- Announcements. Who an announcement reaches is the rule students read them by
-- (announcement_for_me in the security migration), for any one person: their student record
-- matches its programme and scope, or they're staff and it's for the whole school. A test checks
-- the two always agree.
create function public.announcement_reaches(a public.announcements, p_user uuid) returns boolean
language sql stable as $$
  select exists (select 1 from profiles p where p.id = p_user and p.campus_id = a.campus_id) and (
    exists (
      select 1 from student_records s
      where s.user_id = p_user
        and (a.programme = 'all' or a.programme = s.programme::text)
        and (
          a.scope = 'all'
          or (a.scope = 'level' and s.level = any (a.targets))
          or (a.scope = 'faculty' and s.faculty_id::text = any (a.targets))
          or (a.scope = 'department' and s.department_id::text = any (a.targets))
        )
    )
    or (a.programme = 'all' and a.scope = 'all'
        and exists (select 1 from user_roles r where r.user_id = p_user and r.role = 'staff' and r.campus_id = a.campus_id))
  )
$$;

create function public.queue_announcement_broadcast() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notification_broadcasts (announcement_id) values (new.id) on conflict (announcement_id) do nothing;
  return null;
end $$;

create trigger announcements_queue_broadcast after insert on public.announcements
  for each row execute function public.queue_announcement_broadcast();

-- Reaches the next batch of people for each announcement going out: current students and staff
-- on its campus whom it's meant for. Safe to run twice: each person gets it once.
create function public.expand_broadcasts(p_batch int default 2000) returns int
language plpgsql security definer set search_path = public as $$
declare
  b notification_broadcasts%rowtype;
  a announcements%rowtype;
  last_user uuid;
  n int;
  total int := 0;
begin
  for b in select * from notification_broadcasts where status = 'queued' order by id limit 5 for update skip locked loop
    select * into a from announcements where id = b.announcement_id;
    with batch as (
      select r.user_id, case when bool_or(r.role = 'student') then 'student' else 'staff' end as portal
        from user_roles r
        join profiles p on p.id = r.user_id and p.campus_id = r.campus_id
       where r.campus_id = a.campus_id and r.role in ('student', 'staff')
         and (b.cursor_user is null or r.user_id > b.cursor_user)
       group by r.user_id
      having announcement_reaches(a, r.user_id)
       order by r.user_id
       limit p_batch
    ), made as (
      insert into notifications (user_id, kind, icon, title, body, href, portal, category, priority, dedupe_key)
      select batch.user_id, 'campus', 'megaphone', a.title, left(a.body, 300), '/announcements', batch.portal,
             'announcements', case when a.urgent then 'urgent' else 'normal' end, 'announcement:' || a.id
        from batch
      on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing
      returning 1
    )
    select (select batch.user_id from batch order by batch.user_id desc limit 1), (select count(*)::int from batch)
      into last_user, n;
    update notification_broadcasts
       set cursor_user = coalesce(last_user, cursor_user), reached = reached + n,
           status = case when n < p_batch then 'done' else 'queued' end, updated_at = now()
     where id = b.id;
    total := total + n;
  end loop;
  return total;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- What the app calls (as the signed-in user)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- This phone gets this portal's pushes for the signed-in account. A phone that changes hands
-- moves to the new account. A person keeps their 10 most recent phones per portal.
create function public.register_push_device(p_portal text, p_platform text, p_token text, p_app_version text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); device uuid;
begin
  if me is null then raise exception 'sign_in_required'; end if;
  if not coalesce(is_notify_portal(p_portal), false) then raise exception 'bad_portal'; end if;
  insert into push_devices (user_id, portal, platform, token, app_version)
  values (me, p_portal, p_platform, trim(p_token), nullif(trim(coalesce(p_app_version, '')), ''))
  on conflict (token, portal) do update
    set user_id = excluded.user_id, platform = excluded.platform, app_version = excluded.app_version, last_seen_at = now()
  returning id into device;
  delete from push_devices where id in (
    select d.id from push_devices d where d.user_id = me and d.portal = p_portal order by d.last_seen_at desc offset 10
  );
  return device;
end $$;

-- Signing out: this phone stops getting the portal's pushes. Needs only the phone's own token
-- (which only the phone knows), so it works after the sign-in has ended.
create function public.forget_push_device(p_token text, p_portal text default null) returns void
language sql security definer set search_path = public as $$
  delete from push_devices where token = trim(p_token) and (p_portal is null or portal = p_portal)
$$;

-- Mark notifications read (all unread when p_ids is null), with the server's clock.
create function public.mark_notifications_read(p_ids uuid[] default null, p_portal text default null) returns int
language sql security invoker set search_path = public as $$
  with done as (
    update notifications set read_at = now()
     where user_id = auth.uid() and read_at is null
       and (p_ids is null or id = any (p_ids))
       and (p_portal is null or portal = p_portal)
    returning 1
  )
  select count(*)::int from done
$$;

-- Change alert settings; null leaves a setting as it is.
create function public.set_notification_prefs(
  p_orders boolean default null, p_announcements boolean default null, p_chats boolean default null,
  p_events boolean default null, p_quiet_hours boolean default null
) returns public.notification_prefs
language sql security invoker set search_path = public as $$
  insert into notification_prefs as np (user_id, orders, announcements, chats, events, quiet_hours)
  values (auth.uid(), coalesce(p_orders, true), coalesce(p_announcements, true), coalesce(p_chats, true),
          coalesce(p_events, true), coalesce(p_quiet_hours, false))
  on conflict (user_id) do update set
    orders = coalesce(p_orders, np.orders),
    announcements = coalesce(p_announcements, np.announcements),
    chats = coalesce(p_chats, np.chats),
    events = coalesce(p_events, np.events),
    quiet_hours = coalesce(p_quiet_hours, np.quiet_hours),
    updated_at = now()
  returning np.*
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- What notify-dispatch calls (service role)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Takes the next pushes to send. Ones that shouldn't go out are settled here: too old, already
-- read in the app, or their category turned off. Rows stuck mid-send for 10 minutes are taken
-- again. Each row comes with the phones that don't have it yet (and how many already do), the
-- person's unread count (the app icon's badge), their quiet-hours setting and campus time zone,
-- and, for a critical order step, their phone number for the SMS fallback (at most 5 texts a day
-- each).
create function public.claim_notifications(p_limit int default 500)
returns table (
  id bigint, user_id uuid, portal text, category text, priority text, title text, body text, href text,
  notification_id uuid, attempts int, expires_at timestamptz, quiet_hours boolean, time_zone text,
  unread int, devices jsonb, sent_before int, sms_phone text
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  return query
  with due as (
    select o.id from notification_outbox o
     where (o.status = 'queued' and o.next_try_at <= now())
        or (o.status = 'sending' and o.updated_at < now() - interval '10 minutes')
     order by (o.priority = 'critical') desc, o.id
     limit p_limit
     for update skip locked
  ), judged as (
    select o.id,
      case
        when o.expires_at <= now() then 'expired'
        when n.read_at is not null then 'read'
        when o.category = 'orders' and p.orders = false then 'muted'
        when o.category = 'announcements' and p.announcements = false then 'muted'
        when o.category = 'chats' and p.chats = false then 'muted'
        when o.category = 'events' and p.events = false then 'muted'
      end as why
    from due
    join notification_outbox o on o.id = due.id
    left join notifications n on n.id = o.notification_id
    left join notification_prefs p on p.user_id = o.user_id
  ), skipped as (
    update notification_outbox o set status = 'skipped', outcome = j.why, updated_at = now()
      from judged j where o.id = j.id and j.why is not null
    returning o.id
  ), claimed as (
    update notification_outbox o set status = 'sending', attempts = o.attempts + 1, updated_at = now()
      from judged j where o.id = j.id and j.why is null
    returning o.*
  )
  select c.id, c.user_id, c.portal, c.category, c.priority, c.title, c.body, c.href, c.notification_id, c.attempts,
         c.expires_at, coalesce(np.quiet_hours, false), coalesce(cp.time_zone, 'Africa/Lagos'),
         (select count(*)::int from notifications u where u.user_id = c.user_id and u.portal = c.portal and u.read_at is null),
         coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'token', d.token, 'platform', d.platform) order by d.last_seen_at desc)
                     from push_devices d
                    where d.user_id = c.user_id and d.portal = c.portal and d.id <> all (c.sent_to)
                      and d.last_seen_at > now() - interval '120 days'), '[]'::jsonb),
         cardinality(c.sent_to),
         case when c.priority = 'critical' and cardinality(c.sent_to) = 0
                   and (select count(*) from notification_outbox s
                         where s.user_id = c.user_id and s.outcome = 'sms' and s.sent_at > now() - interval '1 day') < 5
              then nullif(trim(pp.phone), '') end
    from claimed c
    left join notification_prefs np on np.user_id = c.user_id
    left join profiles pr on pr.id = c.user_id
    left join campuses cp on cp.id = pr.campus_id
    left join profile_private pp on pp.id = c.user_id;
end $$;

-- Records what happened to each claimed push. p_results: [{ id, outcome: push | sms | no_device |
-- failed, delivered: [device ids that have it], dead: [device ids Expo says no longer exist],
-- tickets: [{ id, device }], retry: true to try again later (backing off), error }].
create function public.finish_notifications(p_results jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  o notification_outbox%rowtype;
  delivered uuid[];
  dead uuid[];
  verdict text;
  n int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    select * into o from notification_outbox where id = (r ->> 'id')::bigint for update;
    if not found or o.status <> 'sending' then continue; end if;
    delivered := array(select jsonb_array_elements_text(coalesce(r -> 'delivered', '[]'::jsonb)))::uuid[];
    dead := array(select jsonb_array_elements_text(coalesce(r -> 'dead', '[]'::jsonb)))::uuid[];
    verdict := r ->> 'outcome';

    -- Phones Expo says no longer exist are forgotten (only this person's).
    if cardinality(dead) > 0 then
      delete from push_devices where id = any (dead) and user_id = o.user_id;
    end if;
    insert into push_tickets (ticket_id, device_id, outbox_id)
    select tk ->> 'id', (tk ->> 'device')::uuid, o.id
      from jsonb_array_elements(coalesce(r -> 'tickets', '[]'::jsonb)) tk
     where exists (select 1 from push_devices d where d.id = (tk ->> 'device')::uuid)
    on conflict (ticket_id) do nothing;

    if coalesce((r ->> 'retry')::boolean, false) then
      update notification_outbox set
        sent_to = array(select distinct x from unnest(o.sent_to || delivered) x),
        status = case when o.attempts >= 6 then 'failed' else 'queued' end,
        outcome = case when o.attempts >= 6 then 'failed' end,
        last_error = left(r ->> 'error', 300),
        next_try_at = now() + least(interval '1 hour', interval '30 seconds' * power(2, o.attempts)),
        updated_at = now()
      where notification_outbox.id = o.id;
    else
      if verdict is null or verdict not in ('push', 'sms', 'no_device', 'failed') then verdict := 'failed'; end if;
      update notification_outbox set
        sent_to = array(select distinct x from unnest(o.sent_to || delivered) x),
        status = case when verdict in ('push', 'sms') then 'sent' when verdict = 'failed' then 'failed' else 'skipped' end,
        outcome = verdict,
        last_error = left(r ->> 'error', 300),
        sent_at = case when verdict in ('push', 'sms') then now() end,
        updated_at = now()
      where notification_outbox.id = o.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Push tickets whose receipts are ready (Expo keeps them for a day).
create function public.push_tickets_due(p_limit int default 1000) returns table (ticket_id text, device_id uuid)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  delete from push_tickets t where t.created_at < now() - interval '1 day';
  return query
    select t.ticket_id, t.device_id from push_tickets t
     where t.created_at < now() - interval '15 minutes'
     order by t.created_at
     limit p_limit;
end $$;

-- Receipts read: the tickets are done, and phones whose receipt said DeviceNotRegistered go.
create function public.push_tickets_checked(p_ids text[], p_dead uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from push_devices where id = any (coalesce(p_dead, '{}'));
  delete from push_tickets where ticket_id = any (coalesce(p_ids, '{}'));
end $$;

-- Keeps the queue small: finished pushes go after 30 days, finished broadcasts after 30 days,
-- phones nobody has opened the app on for 120 days.
create function public.notify_housekeeping() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from notification_outbox where status in ('sent', 'skipped', 'failed') and updated_at < now() - interval '30 days';
  delete from notification_broadcasts where status = 'done' and updated_at < now() - interval '30 days';
  delete from push_devices where last_seen_at < now() - interval '120 days';
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Security
-- ════════════════════════════════════════════════════════════════════════════════════════════

alter table public.push_devices enable row level security;
alter table public.notification_outbox enable row level security;      -- server only
alter table public.push_tickets enable row level security;             -- server only
alter table public.notification_broadcasts enable row level security;  -- server only
revoke all on public.push_devices, public.notification_outbox, public.push_tickets, public.notification_broadcasts from anon, authenticated;
grant select, delete on public.push_devices to authenticated;
create policy "own push devices" on public.push_devices for select to authenticated using (user_id = auth.uid());
create policy "remove own push devices" on public.push_devices for delete to authenticated using (user_id = auth.uid());

-- The inbox: people can only mark their own notifications read, nothing else about them.
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

do $$
declare f text;
begin
  -- Server only: notify-dispatch (service role) and the triggers.
  foreach f in array array[
    'public.notify_user(uuid, text, text, text, text, text, text, text, text, text, uuid, uuid, text, uuid)',
    'public.claim_notifications(int)',
    'public.finish_notifications(jsonb)',
    'public.expand_broadcasts(int)',
    'public.queue_event_reminders()',
    'public.push_tickets_due(int)',
    'public.push_tickets_checked(text[], uuid[])',
    'public.notify_housekeeping()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
  foreach f in array array[
    'public.shared_app_portal(uuid)',
    'public.prepare_notification()',
    'public.queue_notification_push()',
    'public.queue_order_alerts()',
    'public.queue_ticket_alerts()',
    'public.queue_event_alerts()',
    'public.queue_announcement_broadcast()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

revoke execute on function public.register_push_device(text, text, text, text) from public, anon;
grant execute on function public.register_push_device(text, text, text, text) to authenticated;
revoke execute on function public.forget_push_device(text, text) from public;
grant execute on function public.forget_push_device(text, text) to anon, authenticated;
revoke execute on function public.mark_notifications_read(uuid[], text) from public, anon;
grant execute on function public.mark_notifications_read(uuid[], text) to authenticated;
revoke execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean) to authenticated;
