\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- The map's box is a longitude and latitude box (0066), as the map files are cut: a display just past the east edge,
-- inside the looser geography box, is not counted.
insert into auth.users (id) values ('c5800001-0000-4000-a000-000000000001');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('bx58-in', 'christmas', season_year(), 'Inside Box', st_point(-105.0, 44.9, 4326)::geography, '1 B St', 'Bton',
   'c5800001-0000-4000-a000-000000000001', 'live'),
  ('bx58-out', 'christmas', season_year(), 'Past The Edge', st_point(-103.99, 44.5, 4326)::geography, '2 B St', 'Bton',
   'c5800001-0000-4000-a000-000000000001', 'live');
set role anon;
select t('a display inside the box is on the map',
  exists (select 1 from displays_in_bbox(-106, 44, -104, 45) where slug = 'bx58-in'));
select t('a display just past the box''s east edge is not',
  not exists (select 1 from displays_in_bbox(-106, 44, -104, 45) where slug = 'bx58-out'));
reset role;
