\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- The display panel carries the server's time (0056), on the same clock as the map files' `at`.
insert into auth.users (id) values ('c4900001-0000-4000-a000-000000000001');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('sc49-asof', 'christmas', season_year(), 'Asof House', st_point(-104.4000, 42.4000, 4326)::geography, '1 Asof St', 'Asof, WI',
   'c4900001-0000-4000-a000-000000000001', 'live');

select t('the display panel gives the server time in milliseconds',
  abs((display_detail('sc49-asof') ->> 'as_of')::bigint - (extract(epoch from now()) * 1000)::bigint) < 1000);

delete from displays where slug = 'sc49-asof';
delete from auth.users where id = 'c4900001-0000-4000-a000-000000000001';
