\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- City pages: the state of a display, the city's page, its hot streets and its Best block.
-- P posts everything, B blocked P, V is a visitor.
insert into auth.users (id) values
  ('c2100001-0000-4000-a000-000000000001'), ('c2100002-0000-4000-a000-000000000002'),
  ('c2100003-0000-4000-a000-000000000003');
insert into user_blocks (blocker_id, blocked_id) values
  ('c2100002-0000-4000-a000-000000000002', 'c2100001-0000-4000-a000-000000000001');

select t('a ZIP gives its state, and military or malformed ZIPs give none',
  zip_state('55434') = 'MN' and zip_state('54016') = 'WI' and zip_state('10001') = 'NY'
  and zip_state('99501') = 'AK' and zip_state('50309') = 'IA' and zip_state('58102') = 'ND'
  and zip_state('09001') is null and zip_state('5543') is null and zip_state(null) is null);
select t('a city slug drops a state suffix, case and punctuation',
  city_slug('Blaine') = 'blaine' and city_slug('Hudson, WI') = 'hudson'
  and city_slug('St. Paul') = 'st-paul' and city_slug('  White Bear Lake ') = 'white-bear-lake');
select t('a city slug drops accents and reads Saint as St, as the app does',
  city_slug('Lindström') = 'lindstrom' and city_slug('Saint Paul') = 'st-paul'
  and city_slug('Saint Louis Park') = 'st-louis-park' and city_slug('Saintville') = 'saintville');

-- Cityone: 3 on Glow St, 3 on Star Ave, one lit, one contest entry, one pending, one dropped,
-- one Halloween, one by nobody blocked; Cityone, WI is another city; Citytwo has Other Rd.
insert into street_segments (id, name, city, geom) values
  (921001, 'Glow St', 'Cityone', st_geomfromtext('LINESTRING(-95.9000 45.2000, -95.8960 45.2000)', 4326)),
  (921002, 'Star Ave', 'Cityone', st_geomfromtext('LINESTRING(-95.9000 45.2100, -95.8960 45.2100)', 4326)),
  (921003, 'Other Rd', 'Citytwo', st_geomfromtext('LINESTRING(-95.8000 45.2000, -95.7960 45.2000)', 4326));
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, is_demo,
                      tags, created_by, status, street_segment_id, last_lit_at) values
  ('cp-g1', 'christmas', season_year(), 'Glow One', st_point(-95.8995, 45.2002, 4326)::geography, '1 Glow St', 'Cityone', '55301', 'pin', false, '{contest}', 'c2100003-0000-4000-a000-000000000003', 'live', 921001, now() - interval '1 hour'),
  ('cp-g2', 'christmas', season_year(), 'Glow Two', st_point(-95.8990, 45.2002, 4326)::geography, '3 Glow St', 'Cityone', null, 'metrogis', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', 921001, null),
  ('cp-g3', 'christmas', season_year(), 'Glow Three', st_point(-95.8985, 45.2002, 4326)::geography, '5 Glow St', 'cityone', null, 'pin', true, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', 921001, null),
  ('cp-s1', 'christmas', season_year(), 'Star One', st_point(-95.8995, 45.2102, 4326)::geography, '1 Star Ave', 'Cityone', '55301', 'pin', false, '{}', 'c2100001-0000-4000-a000-000000000001', 'live', 921002, null),
  ('cp-s2', 'christmas', season_year(), 'Star Two', st_point(-95.8990, 45.2102, 4326)::geography, '3 Star Ave', 'Cityone', '55301', 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', 921002, null),
  ('cp-s3', 'christmas', season_year(), 'Star Three', st_point(-95.8985, 45.2102, 4326)::geography, '5 Star Ave', 'Cityone', '55301', 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', 921002, null),
  ('cp-pending', 'christmas', season_year(), 'Cityone Pending', st_point(-95.8975, 45.2002, 4326)::geography, '9 Glow St', 'Cityone', '55301', 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'pending', 921001, null),
  ('cp-gone', 'christmas', season_year() - 2, 'Cityone Gone', st_point(-95.8970, 45.2002, 4326)::geography, '11 Glow St', 'Cityone', '55301', 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', 921001, null),
  ('cp-spooky', 'halloween', season_year(), 'Cityone Spooky', st_point(-95.8965, 45.2002, 4326)::geography, '13 Glow St', 'Cityone', '55301', 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', 921001, null),
  ('cp-wi', 'christmas', season_year(), 'Cityone Wisconsin', st_point(-91.0000, 45.0000, 4326)::geography, '1 Cheese Rd', 'Cityone, WI', '55301', 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', null, null),
  ('cp-nostate', 'christmas', season_year(), 'Somewhere', st_point(-91.0010, 45.0000, 4326)::geography, '2 Cheese Rd', 'Cityone', null, 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', null, null),
  ('cp-t1', 'christmas', season_year(), 'Two One', st_point(-95.7995, 45.2002, 4326)::geography, '1 Other Rd', 'Citytwo', '55301', 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', 921003, null),
  ('cp-t2', 'christmas', season_year(), 'Two Two', st_point(-95.7990, 45.2002, 4326)::geography, '3 Other Rd', 'Citytwo', '55301', 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', 921003, null),
  ('cp-t3', 'christmas', season_year(), 'Two Three', st_point(-95.7985, 45.2002, 4326)::geography, '5 Other Rd', 'Citytwo', '55301', 'pin', false, '{}', 'c2100003-0000-4000-a000-000000000003', 'live', 921003, null);
update displays set source = 'test-guide', source_id = 'cp-g1', zip = null where slug = 'cp-g1';

select t('a display''s state comes from a state suffix, else its ZIP, else a known Minnesota source',
  (select state = 'MN' from displays where slug = 'cp-s1')
  and (select state = 'WI' and city_slug = 'cityone' from displays where slug = 'cp-wi')
  and (select state = 'MN' from displays where slug = 'cp-g2')
  and (select state = 'MN' from displays where slug = 'cp-g3'));
select t('a pin post with no ZIP and no state has no state, so no city page',
  (select state is null from displays where slug = 'cp-nostate'));

select refresh_hot_streets();
select refresh_display_scores();

set role anon;
select t('a city with no display has no page', city_page('MN', 'Nowhere') is null);
select t('the page counts only the city''s live, current Christmas displays in that state',
  (city_page('MN', 'cityone') ->> 'display_count')::int = 6
  and city_page('MN', 'cityone') ->> 'name' = 'Cityone'
  and (city_page('MN', 'cityone') ->> 'lit_tonight')::int = 1
  and (city_page('MN', 'cityone') ->> 'contest_count')::int = 1);
select t('the state and city may be typed in any case, and the city by name',
  (city_page('mn', 'CityOne') ->> 'display_count')::int = 6 and city_page('mn', 'Cityone') ->> 'slug' = 'cityone');
select t('the same city name in another state is its own page',
  (city_page('WI', 'cityone') ->> 'display_count')::int = 1
  and city_page('WI', 'cityone') -> 'top' -> 0 ->> 'slug' = 'cp-wi');
select t('the page gives the extent of its displays',
  (city_page('MN', 'cityone') -> 'bounds') = '[-95.8995, 45.2002, -95.8985, 45.2102]'::jsonb);
select t('the city''s hot streets list each street once, brightest first, and not another city''s',
  (select array_agg(name order by glow_score desc, id) = array['Glow St', 'Star Ave'] from city_streets('MN', 'cityone')));
select t('no block is the Best block before anyone stars or checks in',
  not exists (select 1 from best_block('MN', 'cityone')));

reset role;
insert into likes (display_id, user_id)
  select d.id, u.id from displays d
  cross join (values ('c2100002-0000-4000-a000-000000000002'::uuid), ('c2100003-0000-4000-a000-000000000003'::uuid)) u(id)
  where d.slug in ('cp-s2', 'cp-s3');
insert into likes (display_id, user_id)
  select id, 'c2100003-0000-4000-a000-000000000003'::uuid from displays where slug = 'cp-g2'
  union all
  select id, 'c2100001-0000-4000-a000-000000000001'::uuid from displays where slug = 'cp-s2';
select refresh_display_scores();

set role anon;
select t('the top list reads best score first',
  (select array_agg(e ->> 'slug') from jsonb_array_elements(city_page('MN', 'cityone') -> 'top') with ordinality x(e, n) where n <= 3)
    = array['cp-s2', 'cp-s3', 'cp-g2']);
select t('the Best block is the block whose displays score highest, even when it is not the brightest',
  (select name = 'Star Ave' and display_count = 3 and score > 0 from best_block('MN', 'cityone')));
select t('another city''s block is never its Best block',
  not exists (select 1 from best_block('MN', 'citytwo')));
select t('the display page names its state and city slug',
  display_detail('cp-s2') ->> 'state' = 'MN' and display_detail('cp-s2') ->> 'city_slug' = 'cityone');

set role authenticated;
set test.uid = 'c2100002-0000-4000-a000-000000000002';
select t('someone who blocked a poster does not see their displays on the city page',
  (city_page('MN', 'cityone') ->> 'display_count')::int = 5
  and not exists (select 1 from jsonb_array_elements(city_page('MN', 'cityone') -> 'top') e where e ->> 'slug' = 'cp-s1'));
reset test.uid;

reset role;
select t('visitors may read city pages, streets and awards',
  has_function_privilege('anon', 'city_page(text, text, season)', 'execute')
  and has_function_privilege('anon', 'city_streets(text, text, season, int)', 'execute')
  and has_function_privilege('anon', 'best_block(text, text, season)', 'execute'));

delete from displays where slug like 'cp-%';
delete from street_segments where id between 921001 and 921003;
delete from auth.users where id::text like 'c21000%';
select refresh_hot_streets();
select refresh_display_scores();
