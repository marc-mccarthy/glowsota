\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Hot streets and light neighborhoods. The road loader ran just before this file on
-- fixtures/streets.geojson (3 named MetroGIS segments and 1 nameless one in Andover).
select t('street loader keeps named segments only',
  (select count(*) = 3 from street_segments));
select t('street loader writes USPS style names and the city',
  (select array_agg(distinct name order by name) = '{"181st Ave NW","Bluebird St NW"}' and bool_and(city = 'Andover')
   from street_segments));
select t('street loader reprojects to longitude and latitude',
  (select bool_and(st_x(st_centroid(geom)) between -93.32 and -93.28 and st_y(st_centroid(geom)) between 45.27 and 45.31)
   from street_segments));
select t('street loader drops its staging schema',
  (select count(*) = 0 from pg_namespace where nspname = 'street_import'));

-- Made-up streets far from everything else: A has 3 live displays, 2 lit tonight; B only 2;
-- C has 4 spread out, none lit; D is the next block of the same Long Ave, with 3.
insert into street_segments (id, name, city, geom) values
  (900001, 'Candy Ln', 'Testville', st_geomfromtext('LINESTRING(-94.5000 46.5000, -94.4960 46.5000)', 4326)),
  (900002, 'Short St', 'Testville', st_geomfromtext('LINESTRING(-94.4000 46.5000, -94.3960 46.5000)', 4326)),
  (900003, 'Long Ave', 'Testville', st_geomfromtext('LINESTRING(-94.4500 46.5000, -94.4400 46.5000)', 4326)),
  (900004, 'Long Ave', 'Testville', st_geomfromtext('LINESTRING(-94.4400 46.5000, -94.4300 46.5000)', 4326));

insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status, last_lit_at, last_dark_at) values
  ('hs-a1', 'christmas', season_year(), 'Candy House 1', st_point(-94.4995, 46.5002, 4326)::geography, '1 Candy Ln', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '1 hour', null),
  ('hs-a2', 'christmas', season_year(), 'Candy House 2', st_point(-94.4990, 46.5002, 4326)::geography, '3 Candy Lane', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '1 hour', null),
  ('hs-a3', 'christmas', season_year(), 'Candy House 3', st_point(-94.4985, 46.5002, 4326)::geography, '5 Candy Lane', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '1 hour', now() - interval '10 minutes'),
  ('hs-a-pending', 'christmas', season_year(), 'A pending', st_point(-94.4975, 46.5002, 4326)::geography, '9 Candy Ln', 'Testville', '99999999-9999-9999-9999-999999999999', 'pending', null, null),
  ('hs-a-gone', 'christmas', season_year() - 2, 'A gone', st_point(-94.4970, 46.5002, 4326)::geography, '11 Candy Ln', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('hs-a-spooky', 'halloween', season_year(), 'A spooky', st_point(-94.4965, 46.5002, 4326)::geography, '13 Candy Ln', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('hs-off', 'christmas', season_year(), 'Off the street', st_point(-94.4980, 46.5010, 4326)::geography, '7 Other St', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('hs-b1', 'christmas', season_year(), 'Short House 1', st_point(-94.3995, 46.5002, 4326)::geography, '1 Short St', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '1 hour', null),
  ('hs-b2', 'christmas', season_year(), 'Short House 2', st_point(-94.3970, 46.5002, 4326)::geography, '9 Short St', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '1 hour', null),
  ('hs-c1', 'christmas', season_year(), 'Long House 1', st_point(-94.4500, 46.5002, 4326)::geography, '1 Long Ave', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('hs-c2', 'christmas', season_year(), 'Long House 2', st_point(-94.4470, 46.5002, 4326)::geography, '9 Long Ave', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('hs-c3', 'christmas', season_year(), 'Long House 3', st_point(-94.4440, 46.5002, 4326)::geography, '17 Long Ave', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('hs-c4', 'christmas', season_year(), 'Long House 4', st_point(-94.4410, 46.5002, 4326)::geography, '25 Long Ave', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('hs-d1', 'christmas', season_year(), 'Long House 5', st_point(-94.4380, 46.5002, 4326)::geography, '33 Long Ave', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('hs-d2', 'christmas', season_year(), 'Long House 6', st_point(-94.4350, 46.5002, 4326)::geography, '41 Long Ave', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('hs-d3', 'christmas', season_year(), 'Long House 7', st_point(-94.4320, 46.5002, 4326)::geography, '49 Long Ave', 'Testville', '99999999-9999-9999-9999-999999999999', 'live', null, null);

select t('a new display snaps to the street within 60 m',
  (select street_segment_id = 900001 from displays where slug = 'hs-a1'));
select t('one farther than 60 m from any street stays off the streets',
  (select street_segment_id is null from displays where slug = 'hs-off'));
update displays set location = st_point(-94.3995, 46.5002, 4326)::geography where slug = 'hs-c4';
select t('moving a display snaps it again',
  (select street_segment_id = 900002 from displays where slug = 'hs-c4'));
update displays set location = st_point(-94.4410, 46.5002, 4326)::geography where slug = 'hs-c4';

select t('the map reads the last refresh, so new displays wait for it',
  not exists (select 1 from hot_streets_in_bbox(-94.6, 46.4, -94.3, 46.6)));
select refresh_hot_streets();
-- a concurrent refresh needs the unique index; run it twice to show it works on a filled view
select refresh_hot_streets();

select t('a street with 3 live displays glows, one with 2 does not',
  (select array_agg(id order by id) = '{900001,900003,900004}' from hot_streets_in_bbox(-94.6, 46.4, -94.3, 46.6)));
select t('pending, dropped and other-season displays do not count',
  (select display_count = 3 from hot_streets_in_bbox(-94.6, 46.4, -94.3, 46.6) where id = 900001));
select t('lit tonight reads like the pins: a later dark report wins',
  (select lit_tonight = 2 from hot_streets_in_bbox(-94.6, 46.4, -94.3, 46.6) where id = 900001));
select t('glow is displays plus 2 for each lit tonight',
  (select array_agg(glow_score order by id) = '{7,4,3}' from hot_streets_in_bbox(-94.6, 46.4, -94.3, 46.6)));
select t('the brightest street comes first, with its line as GeoJSON',
  (select array_agg(id) = '{900001,900003,900004}' and bool_and(geom ->> 'type' = 'LineString')
   from hot_streets_in_bbox(-94.6, 46.4, -94.3, 46.6)));
select t('hot streets are per season',
  not exists (select 1 from hot_streets_in_bbox(-94.6, 46.4, -94.3, 46.6, 'halloween')));
select t('only streets in view come back',
  not exists (select 1 from hot_streets_in_bbox(-94.48, 46.4, -94.3, 46.6) where id = 900001));

select t('best streets near a point: the brightest first, each street once at its brightest block',
  (select array_agg(id) = '{900001,900003}' from hot_streets_near(-94.45, 46.5, 10)));
select t('the point sits on the street and distance is in meters',
  (select st_dwithin(st_point(lng, lat, 4326)::geography, st_geomfromtext('LINESTRING(-94.5000 46.5000, -94.4960 46.5000)', 4326)::geography, 1)
          and meters between 3500 and 4000
   from hot_streets_near(-94.45, 46.5, 10) where id = 900001));
select t('best streets keep to the distance chosen',
  (select array_agg(id) = '{900003}' from hot_streets_near(-94.45, 46.5, 1)));

select t('4 displays within 150 m form a light neighborhood named for the street most are snapped to',
  (select count(*) = 1 and min(street) = 'Candy Ln' and min(display_count) = 4 and min(lit_tonight) = 2
   from light_neighborhoods_in_bbox(-94.6, 46.4, -94.3, 46.6)));
select t('its halo covers its displays',
  (select st_covers(st_geomfromgeojson(halo::text), st_point(-94.4980, 46.5010, 4326))
   from light_neighborhoods_in_bbox(-94.6, 46.4, -94.3, 46.6)));
select t('displays spread more than 150 m apart are no neighborhood',
  not exists (select 1 from light_neighborhoods_in_bbox(-94.46, 46.4, -94.43, 46.6)));

-- Centerlines loaded after displays: the loader snaps everyone again.
update displays set street_segment_id = null where slug like 'hs-%';
select t('snapping again reports the displays it moved', snap_displays_to_streets() = 15);
select t('and puts them back on their streets', (select street_segment_id = 900003 from displays where slug = 'hs-c1'));

set role anon;
select t('visitors read hot streets through the functions',
  exists (select 1 from hot_streets_in_bbox(-94.6, 46.4, -94.3, 46.6)));
select t('but not the views', fails($$ select * from hot_streets $$) and fails($$ select * from light_neighborhoods $$));
select t('visitors cannot refresh or re-snap', fails($$ select refresh_hot_streets() $$) and fails($$ select snap_displays_to_streets() $$));
reset role;
set role authenticated;
set test.uid = 'e1111111-1111-1111-1111-111111111111';
set request.jwt.claims = '{"is_anonymous": false}';
create temp table posted as select * from create_display('Form House', null, -94.3980, 46.5002, '5 Short St', 'Testville');
select t('a display posted through the form sits on its street',
  (select d.street_segment_id = 900002 from displays d join posted p on p.id = d.id));
select t('signed-in people cannot refresh or re-snap either',
  fails($$ select refresh_hot_streets() $$) and fails($$ select snap_displays_to_streets() $$));
select t('and cannot read the views', fails($$ select * from hot_streets $$));
reset role;
