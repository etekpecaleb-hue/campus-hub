-- Starter data for a new Campus Hub project: the RSU chapter and its delivery spots.
-- Faculties and departments are NOT seeded here on purpose: they come from the ICTC's official
-- list with the student records. Run after the migrations (Supabase runs this file on `db reset`).

insert into public.campuses (id, name, short_name, city, time_zone)
values ('rsu', 'Rivers State University', 'RSU', 'Port Harcourt', 'Africa/Lagos')
on conflict (id) do nothing;

-- Students' school email domain, for sign-up links (src/data/campus.ts → studentEmailDomain).
-- TO CONFIRM with the ICTC before going live.
update public.campuses set email_domain = 'student.rsu.edu.ng' where id = 'rsu' and email_domain is null;

-- Drop spots from src/data/campus.ts. Names marked "to confirm" in the app's campus guide still
-- need checking on the ground.
insert into public.drop_spots (id, campus_id, label, detail, kind, place_id) values
  ('hostel-a-gate',  'rsu', 'Hostel A',             'Main entrance',           'student', 'hostel-a'),
  ('hostel-b-lodge', 'rsu', 'Hostel B',             'Porters’ lodge',          'student', 'hostel-b'),
  ('hostel-c-main',  'rsu', 'Hostel C',             'Main entrance',           'student', 'hostel-c'),
  ('pg-hostel',      'rsu', 'PG Hostel',            'Main entrance',           'student', 'pg-hostel'),
  ('library',        'rsu', 'Library',              'Ground floor lobby',      'student', 'library'),
  ('science',        'rsu', 'Faculty of Science',   'Main entrance',           'student', 'science'),
  ('staff-room-sci', 'rsu', 'Staff room',           'Faculty of Science · ground floor', 'office', 'science'),
  ('library-staff',  'rsu', 'Library staff office', 'Library · first floor',   'office', 'library'),
  ('senate',         'rsu', 'Senate building',      'Reception',               'office', 'senate')
on conflict (id) do nothing;
