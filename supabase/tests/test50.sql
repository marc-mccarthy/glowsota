\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Reviving a claimed home (0057): only the owner's revival sets the nightly times; the original poster's keeps them.
insert into auth.users (id) values ('c5000001-0000-4000-a000-000000000001'), ('c5000002-0000-4000-a000-000000000002');
update profiles set trust_level = 1
 where id in ('c5000001-0000-4000-a000-000000000001', 'c5000002-0000-4000-a000-000000000002');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, owner_id, status, lights_on, lights_off) values
  ('rv50', 'christmas', season_year() - 2, 'Claimed Home', st_point(-104.5000, 43.5000, 4326)::geography, '5 Rv St',
   'Revivetown', 'c5000001-0000-4000-a000-000000000001', 'c5000002-0000-4000-a000-000000000002', 'live', '18:00', '22:00');

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c5000001-0000-4000-a000-000000000001';
select post_display('Claimed Home', 'Lit again', -104.5, 43.5, '5 Rv St', 'Revivetown', '55101',
                    p_lights_on => '16:00', p_lights_off => '20:00');
reset role;
select t('the original poster bringing back a claimed home keeps the owner''s times',
  (select confirmed_year = season_year() and lights_on = '18:00' and lights_off = '22:00' from displays where slug = 'rv50'));

update displays set confirmed_year = season_year() - 2 where slug = 'rv50';
delete from display_revivals where display_id in (select id from displays where slug = 'rv50');
set role authenticated;
set test.uid = 'c5000002-0000-4000-a000-000000000002';
select post_display('Claimed Home', 'Lit again', -104.5, 43.5, '5 Rv St', 'Revivetown', '55101',
                    p_lights_on => '17:00', p_lights_off => '23:00');
reset role;
select t('the owner bringing back their home sets the times they picked',
  (select lights_on = '17:00' and lights_off = '23:00' from displays where slug = 'rv50'));

delete from display_revivals where display_id in (select id from displays where slug = 'rv50');
delete from displays where slug = 'rv50';
delete from auth.users where id in ('c5000001-0000-4000-a000-000000000001', 'c5000002-0000-4000-a000-000000000002');
