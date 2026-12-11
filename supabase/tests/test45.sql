\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Display page times (0054): display_detail gives the nightly on and off times as "HH:MM", and null when not set.
insert into auth.users (id) values ('c4500001-0000-4000-a000-000000000001');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status, lights_on, lights_off) values
  ('times45', 'christmas', season_year(), 'Timed Lights', st_point(-104.4500, 44.4500, 4326)::geography, '1 Time St',
   'Clocktown', 'c4500001-0000-4000-a000-000000000001', 'live', '17:30', '00:00'),
  ('untimed45', 'christmas', season_year(), 'Untimed Lights', st_point(-104.4510, 44.4510, 4326)::geography, '2 Time St',
   'Clocktown', 'c4500001-0000-4000-a000-000000000001', 'live', null, null);

set role anon;
set request.jwt.claims = '{}';
select t('a visitor reads the set times',
  (select display_detail('times45') ->> 'lights_on' = '17:30' and display_detail('times45') ->> 'lights_off' = '00:00'));
select t('unset times come back as null',
  (select display_detail('untimed45') ? 'lights_on' and display_detail('untimed45') -> 'lights_off' = 'null'::jsonb));
reset role;

delete from displays where slug in ('times45', 'untimed45');
delete from auth.users where id::text like 'c450000%';
