\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Tonight in one tap. O owns "Owned", S is a stranger, P posts a new display, A is anonymous.
insert into auth.users (id) values
  ('c2900001-0000-4000-a000-000000000001'), ('c2900002-0000-4000-a000-000000000002'),
  ('c2900003-0000-4000-a000-000000000003'), ('c2900004-0000-4000-a000-000000000004');

-- Now: confirmed this season. Last: confirmed last season. Dark: seen dark tonight. Relit: dark, then lit since.
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('tn-now', 'christmas', season_year(), 'Now', st_point(-100.5000, 40.5000, 4326)::geography, '1 Tn St', 'Tonightville', 'c2900002-0000-4000-a000-000000000002', 'live'),
  ('tn-last', 'christmas', season_year() - 1, 'Last', st_point(-100.5010, 40.5000, 4326)::geography, '2 Tn St', 'Tonightville', 'c2900002-0000-4000-a000-000000000002', 'live'),
  ('tn-dark', 'christmas', season_year(), 'Dark', st_point(-100.5020, 40.5000, 4326)::geography, '3 Tn St', 'Tonightville', 'c2900002-0000-4000-a000-000000000002', 'live'),
  ('tn-relit', 'christmas', season_year(), 'Relit', st_point(-100.5030, 40.5000, 4326)::geography, '4 Tn St', 'Tonightville', 'c2900002-0000-4000-a000-000000000002', 'live'),
  ('tn-owned', 'christmas', season_year(), 'Owned', st_point(-100.5040, 40.5000, 4326)::geography, '5 Tn St', 'Tonightville', 'c2900002-0000-4000-a000-000000000002', 'live');
update displays set last_dark_at = now() - interval '1 hour' where slug = 'tn-dark';
update displays set last_dark_at = now() - interval '2 hours', last_lit_at = now() - interval '1 hour' where slug = 'tn-relit';
update displays set owner_id = 'c2900001-0000-4000-a000-000000000001' where slug = 'tn-owned';
create temp table tn as select slug, id from displays where slug like 'tn-%';
grant select on tn to authenticated, anon;

create function tn_stops(p_tonight boolean) returns text language sql as $$
  select string_agg(title, ',' order by title)
  from route_stops('{"type":"Point","coordinates":[-100.502,40.5]}'::jsonb, 1000, 'lights', 'christmas', 60, p_tonight) $$;
grant execute on function tn_stops(boolean) to anon, authenticated;

set role anon;
select t('anyone can read a display''s nightly times',
  (select count(*) = 1 from displays where slug = 'tn-owned' and lights_on is null and lights_off is null));
select t('a tonight route keeps only displays confirmed this season and not dark tonight',
  tn_stops(true) = 'Now,Owned,Relit');
select t('any other route keeps last season''s and tonight''s dark ones, as before',
  tn_stops(false) = 'Dark,Last,Now,Owned,Relit');
select t('the previous release''s call still works',
  (select count(*) = 5 from route_candidates('{"type":"Point","coordinates":[-100.502,40.5]}'::jsonb, 1000, 'lights', 'christmas', 60)));
select t('an anonymous visitor cannot set the times',
  fails($$ select set_lights_times((select id from tn where slug = 'tn-owned'), '17:00', '22:00') $$));

set role authenticated;
set test.uid = 'c2900003-0000-4000-a000-000000000003';
select t('a stranger cannot set the times',
  fails($$ select set_lights_times((select id from tn where slug = 'tn-owned'), '17:00', '22:00') $$));
set test.uid = 'c2900001-0000-4000-a000-000000000001';
select set_lights_times((select id from tn where slug = 'tn-owned'), '17:30', '00:30');
select t('the owner sets the times, and a route stop carries them',
  (select lights_on = '17:30' and lights_off = '00:30'
   from route_stops('{"type":"Point","coordinates":[-100.502,40.5]}'::jsonb, 1000, 'lights', 'christmas', 60, true)
   where title = 'Owned'));
select t('on and off at the same time is refused',
  fails($$ select set_lights_times((select id from tn where slug = 'tn-owned'), '17:00', '17:00') $$));
select set_lights_times((select id from tn where slug = 'tn-owned'), null, null);
select t('the owner can clear them', (select lights_on is null and lights_off is null from displays where slug = 'tn-owned'));

set test.uid = 'c2900003-0000-4000-a000-000000000003';
select post_display('Times', 'Our lights', -100.6, 40.6, '9 Tn St', 'Tonightville', p_lights_on => '16:30', p_lights_off => '23:00');
select t('a new display keeps the times set in the add form',
  (select lights_on = '16:30' and lights_off = '23:00' from displays where title = 'Times' and city = 'Tonightville'));
select t('the add form''s times are checked too',
  fails($$ select post_display('Same', 'x', -100.61, 40.6, '10 Tn St', 'Tonightville', p_lights_on => '16:30', p_lights_off => '16:30') $$));
set test.uid = 'c2900004-0000-4000-a000-000000000004';
set request.jwt.claims = '{"is_anonymous": true}';
select t('an anonymous visitor still cannot post a display',
  fails($$ select post_display('Anon', 'x', -100.62, 40.6, '11 Tn St', 'Tonightville') $$));
reset request.jwt.claims;
reset role;

-- Revived: O's listing dropped off two seasons ago; a trusted stranger posting there brings it back.
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, owner_id, status, lights_on, lights_off) values
  ('tn-revived', 'christmas', season_year() - 2, 'Revived', st_point(-100.7000, 40.7000, 4326)::geography, '12 Tn St', 'Tonightville',
   'c2900001-0000-4000-a000-000000000001', 'c2900001-0000-4000-a000-000000000001', 'live', '16:00', '01:00');
update profiles set trust_level = 1 where id = 'c2900003-0000-4000-a000-000000000003';
set role authenticated;
set test.uid = 'c2900003-0000-4000-a000-000000000003';
select post_display('Again', 'Back on', -100.7, 40.7, '12 Tn St', 'Tonightville', p_lights_on => '18:00', p_lights_off => '21:00');
reset role;
select t('bringing back someone else''s listing never changes its times',
  (select confirmed_year = season_year() and lights_on = '16:00' and lights_off = '01:00' from displays where slug = 'tn-revived'));

delete from displays where slug like 'tn-%' or city = 'Tonightville';
drop function tn_stops(boolean);
