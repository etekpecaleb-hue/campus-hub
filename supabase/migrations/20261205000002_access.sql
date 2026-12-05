-- Campus Hub · sign-in and access: what the app asks right after someone signs in.
--
-- The app keeps one sign-in per portal (student, staff, vendor, runner, ictc, sug, ops). After the
-- phone code it calls my_access() and opens only the portals this account may use. The portal →
-- role table lives in the app (src/lib/backend/portals.ts); the roles live here, in user_roles.

-- One round trip: campus, roles on that campus, store memberships, and where student verification
-- stands (so a student still being checked can come in, unverified). Only ever about yourself.
create function public.my_access() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'campus_id', my_campus(),
    'roles', coalesce((
      select jsonb_agg(r.role order by r.role)
        from user_roles r
       where r.user_id = auth.uid() and r.campus_id = my_campus()
    ), '[]'::jsonb),
    'vendor_ids', coalesce((
      select jsonb_agg(m.vendor_id order by m.vendor_id)
        from vendor_members m join vendors v on v.id = m.vendor_id
       where m.user_id = auth.uid() and v.campus_id = my_campus()
    ), '[]'::jsonb),
    'claim', coalesce((
      select c.status from student_claims c
       where c.user_id = auth.uid() and c.status <> 'superseded'
       order by c.created_at desc limit 1
    ), 'none')
  )
  where auth.uid() is not null
$$;

revoke execute on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;
