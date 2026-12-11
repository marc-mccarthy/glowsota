\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Reviving (0052): a trusted poster bringing back their own dropped listing through the add form sets the nightly
-- times they picked; leaving the times empty keeps the old ones.
insert into auth.users (id) values ('c4300001-0000-4000-a000-000000000001');
update profiles set trust_level = 1 where id = 'c4300001-0000-4000-a000-000000000001';
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status, lights_on, lights_off) values
  ('rv43', 'christmas', season_year() - 2, 'Back Again', st_point(-104.3000, 43.3000, 4326)::geography, '1 Rv St',
   'Revivetown', 'c4300001-0000-4000-a000-000000000001', 'live', '16:00', '01:00');

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c4300001-0000-4000-a000-000000000001';
select post_display('Back Again', 'Lit again', -104.3, 43.3, '1 Rv St', 'Revivetown', '55101',
                    p_lights_on => '18:00', p_lights_off => '22:00');
reset role;
select t('the poster bringing back their own listing sets the times they picked',
  (select confirmed_year = season_year() and lights_on = '18:00' and lights_off = '22:00' from displays where slug = 'rv43'));

update displays set confirmed_year = season_year() - 2 where slug = 'rv43';
delete from display_revivals where display_id in (select id from displays where slug = 'rv43');
set role authenticated;
select post_display('Back Again', 'Lit again', -104.3, 43.3, '1 Rv St', 'Revivetown', '55101');
reset role;
select t('bringing it back with no times picked keeps the old ones',
  (select lights_on = '18:00' and lights_off = '22:00' from displays where slug = 'rv43'));

delete from display_revivals where display_id in (select id from displays where slug = 'rv43');
delete from displays where slug = 'rv43';
delete from auth.users where id = 'c4300001-0000-4000-a000-000000000001';
