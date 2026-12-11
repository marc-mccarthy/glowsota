\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Date night. P posts displays.
insert into auth.users (id) values ('c3000001-0000-4000-a000-000000000001');

insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status, tags) values
  ('dn-plain', 'christmas', season_year(), 'Plain', st_point(-101.5000, 41.5000, 4326)::geography, '1 Dn St', 'Dateville', 'c3000001-0000-4000-a000-000000000001', 'live', '{drive_by}'),
  ('dn-walk', 'christmas', season_year(), 'Walk', st_point(-101.5010, 41.5000, 4326)::geography, '2 Dn St', 'Dateville', 'c3000001-0000-4000-a000-000000000001', 'live', '{walk_through}'),
  ('dn-photo', 'christmas', season_year(), 'Photo', st_point(-101.5020, 41.5000, 4326)::geography, '3 Dn St', 'Dateville', 'c3000001-0000-4000-a000-000000000001', 'live', '{photo_spot,free}');

create function dn_stops(p_goal text) returns text language sql as $$
  select string_agg(title || '=' || popular, ',' order by title)
  from route_stops('{"type":"Point","coordinates":[-101.501,41.5]}'::jsonb, 1000, p_goal, 'christmas', 60, false) $$;
grant execute on function dn_stops(text) to anon, authenticated;

set role anon;
select t('a date-night route counts walk-through and photo-spot displays higher',
  dn_stops('date') = 'Photo=1,Plain=0,Walk=1');
select t('the other goals score them as before', dn_stops('popular') = 'Photo=0,Plain=0,Walk=0');
select t('an unknown goal is still refused', fails($$ select dn_stops('fastest') $$));
reset role;

set role authenticated;
set test.uid = 'c3000001-0000-4000-a000-000000000001';
select post_display('Selfie Arch', 'A big arch', -101.6, 41.6, '9 Dn St', 'Dateville', p_tags => '{photo_spot,walk_through}');
select t('a display can be tagged a photo spot',
  (select tags = '{photo_spot,walk_through}' from displays where title = 'Selfie Arch' and city = 'Dateville'));
select t('an unknown tag is still refused',
  fails($$ select post_display('Odd', 'x', -101.61, 41.6, '10 Dn St', 'Dateville', p_tags => '{selfie}') $$));
reset role;

delete from displays where city = 'Dateville';
drop function dn_stops(text);
