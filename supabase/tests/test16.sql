\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Route planner stops, far from every other test's rows. Elf Ln is a hot street with 4 live
-- displays (2 lit tonight); Two St has only 2, so its displays stay single stops.
insert into street_segments (id, name, city, geom) values
  (900101, 'Elf Ln', 'Routeville', st_geomfromtext('LINESTRING(-95.5000 47.5000, -95.4960 47.5000)', 4326)),
  (900102, 'Two St', 'Routeville', st_geomfromtext('LINESTRING(-95.4800 47.5000, -95.4760 47.5000)', 4326));

insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status, last_lit_at, last_dark_at) values
  ('rt-e1', 'christmas', season_year(), 'Elf 1', st_point(-95.4995, 47.5002, 4326)::geography, '1 Elf Ln', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '1 hour', null),
  ('rt-e2', 'christmas', season_year(), 'Elf 2', st_point(-95.4990, 47.5002, 4326)::geography, '3 Elf Ln', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '1 hour', null),
  ('rt-e3', 'christmas', season_year(), 'Elf 3', st_point(-95.4985, 47.5002, 4326)::geography, '5 Elf Ln', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('rt-e4', 'christmas', season_year(), 'Elf 4', st_point(-95.4980, 47.5002, 4326)::geography, '7 Elf Ln', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '2 hours', now() - interval '1 hour'),
  ('rt-t1', 'christmas', season_year(), 'Two 1', st_point(-95.4795, 47.5002, 4326)::geography, '1 Two St', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('rt-t2', 'christmas', season_year(), 'Two 2', st_point(-95.4785, 47.5002, 4326)::geography, '5 Two St', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '1 hour', null),
  ('rt-star', 'christmas', season_year(), 'Star House', st_point(-95.4900, 47.5100, 4326)::geography, '9 North Rd', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('rt-pending', 'christmas', season_year(), 'Pending House', st_point(-95.4900, 47.5050, 4326)::geography, '11 North Rd', 'Routeville', '99999999-9999-9999-9999-999999999999', 'pending', null, null),
  ('rt-spooky', 'halloween', season_year(), 'Spooky House', st_point(-95.4900, 47.5060, 4326)::geography, '13 North Rd', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('rt-gone', 'christmas', season_year() - 2, 'Gone House', st_point(-95.4900, 47.5070, 4326)::geography, '15 North Rd', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('rt-far', 'christmas', season_year(), 'Far House', st_point(-95.3000, 47.5000, 4326)::geography, '1 Far Rd', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('rt-beyond', 'christmas', season_year(), 'Beyond House', st_point(-94.8500, 47.5000, 4326)::geography, '1 Beyond Rd', 'Routeville', '99999999-9999-9999-9999-999999999999', 'live', null, null);

insert into display_scores (display_id, score)
select id, case slug when 'rt-star' then 20 when 'rt-e1' then 3 when 'rt-e2' then 2 when 'rt-t2' then 1 else 0 end
from displays where slug like 'rt-%'
on conflict (display_id) do update set score = excluded.score;
select refresh_hot_streets();

create temp table area as select '{"type":"Polygon","coordinates":[[[-95.51,47.49],[-95.47,47.49],[-95.47,47.52],[-95.51,47.52],[-95.51,47.49]]]}'::jsonb as g;

select t('a hot street is one stop with its displays, lit count and summed score',
  (select count(*) = 1 and min(displays) = 4 and min(lit) = 2 and min(popular) = 5 and min(lights) = 6
          and min(title) = 'Elf Ln' and min(city) = 'Routeville' and min(slug) is null
   from route_candidates((select g from area)) where kind = 'street'));
select t('the street stop sits on the street',
  (select st_dwithin(st_point(lng, lat, 4326)::geography,
                     st_geomfromtext('LINESTRING(-95.5000 47.5000, -95.4960 47.5000)', 4326)::geography, 1)
   from route_candidates((select g from area)) where kind = 'street'));
select t('displays on the hot street are not stops of their own',
  not exists (select 1 from route_candidates((select g from area)) where slug like 'rt-e%'));
select t('displays on a street with only 2 stay single stops, lit ones worth 2 lights',
  (select array_agg(slug || ':' || lights order by slug) = '{rt-t1:1,rt-t2:2}'
   from route_candidates((select g from area)) where slug like 'rt-t%'));
select t('pending, other-season and dropped displays are left out, and so is one outside the area',
  (select array_agg(coalesce(slug, title) order by coalesce(slug, title)) = '{"Elf Ln",rt-star,rt-t1,rt-t2}'
   from route_candidates((select g from area))));
select t('most popular puts the highest score first',
  (select array_agg(coalesce(slug, title)) = '{rt-star,"Elf Ln",rt-t2,rt-t1}'
   from route_candidates((select g from area), 0, 'popular')));
select t('most lights puts the most lit displays and street houses first',
  (select array_agg(coalesce(slug, title)) = '{"Elf Ln",rt-t2,rt-star,rt-t1}'
   from route_candidates((select g from area), 0, 'lights')));
select t('the limit keeps the best',
  (select array_agg(coalesce(slug, title)) = '{"Elf Ln",rt-t2}'
   from route_candidates((select g from area), 0, 'lights', 'christmas', 2)));
select t('other seasons plan from their own displays',
  (select array_agg(slug) = '{rt-spooky}' from route_candidates((select g from area), 0, 'popular', 'halloween')));

select t('around a point keeps to the distance',
  (select array_agg(coalesce(slug, title) order by coalesce(slug, title)) = '{rt-t1,rt-t2}'
   from route_candidates('{"type":"Point","coordinates":[-95.479,47.5]}', 500)));
select t('the distance is capped at 25 miles: 13 km away is in, 48 km is out',
  (select count(*) = 5 and bool_or(slug = 'rt-far') and not bool_or(slug = 'rt-beyond') from route_candidates('{"type":"Point","coordinates":[-95.479,47.5]}', 1e9)));
select t('start to finish keeps displays within the detour of the way',
  (select array_agg(coalesce(slug, title) order by coalesce(slug, title)) = '{"Elf Ln",rt-t1,rt-t2}'
   from route_candidates('{"type":"LineString","coordinates":[[-95.52,47.5],[-95.46,47.5]]}', 400)));

select t('an unknown goal is refused', fails($$ select * from route_candidates('{"type":"Point","coordinates":[-95.4,47.5]}', 100, 'nearest') $$));
select t('an area that is not GeoJSON is refused', fails($$ select * from route_candidates('{"type":"Nope"}') $$));
select t('a multi-part area is refused', fails($$ select * from route_candidates('{"type":"MultiPoint","coordinates":[[-95.4,47.5]]}') $$));
select t('an area wider than a metro is refused',
  fails($$ select * from route_candidates('{"type":"LineString","coordinates":[[-95.5,47.5],[-92.5,47.5]]}', 100) $$));

set role anon;
select t('visitors plan routes without signing in',
  (select count(*) = 2 from route_candidates('{"type":"Point","coordinates":[-95.479,47.5]}', 500)));
reset role;
