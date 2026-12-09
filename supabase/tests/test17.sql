\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Saved tours, far from every other test's rows. Three live displays in a row on one road, one
-- pending, one on Tour Ln (a street stop), and a Halloween one.
insert into auth.users (id) values
  ('70000001-0000-4000-a000-000000000001'), ('70000002-0000-4000-a000-000000000002'),
  ('70000003-0000-4000-a000-000000000003');
insert into street_segments (id, name, city, geom) values
  (900201, 'Tour Ln', 'Tourville', st_geomfromtext('LINESTRING(-96.5000 48.5000, -96.4960 48.5000)', 4326));

insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status, street_segment_id) values
  ('tr-a', 'christmas', season_year(), 'Tour A', st_point(-96.5000, 48.5100, 4326)::geography, '1 Road', 'Tourville', '99999999-9999-9999-9999-999999999999', 'live', null),
  ('tr-b', 'christmas', season_year(), 'Tour B', st_point(-96.4900, 48.5100, 4326)::geography, '2 Road', 'Tourville', '99999999-9999-9999-9999-999999999999', 'live', null),
  ('tr-c', 'christmas', season_year(), 'Tour C', st_point(-96.4800, 48.5100, 4326)::geography, '3 Road', 'Tourville', '99999999-9999-9999-9999-999999999999', 'live', null),
  ('tr-mid', 'christmas', season_year(), 'Tour Mid', st_point(-96.4850, 48.5100, 4326)::geography, '4 Road', 'Tourville', '99999999-9999-9999-9999-999999999999', 'live', null),
  ('tr-pending', 'christmas', season_year(), 'Tour Pending', st_point(-96.4700, 48.5100, 4326)::geography, '5 Road', 'Tourville', '99999999-9999-9999-9999-999999999999', 'pending', null),
  ('tr-ln', 'christmas', season_year(), 'Tour Ln House', st_point(-96.4990, 48.5002, 4326)::geography, '1 Tour Ln', 'Tourville', '99999999-9999-9999-9999-999999999999', 'live', 900201);

create temp table ids as select slug, id::text as id from displays where slug like 'tr-%';
grant select on ids to authenticated, anon;
create function stops(variadic slugs text[]) returns jsonb language sql as $$
  select jsonb_agg(case when s = 'street' then jsonb_build_object('kind', 'street', 'id', '900201')
                        else jsonb_build_object('kind', 'display', 'id', (select id from ids where slug = s)) end order by n)
  from unnest(slugs) with ordinality u(s, n) $$;
create function explain_lines(q text) returns setof text language plpgsql as $$
begin return query execute 'explain ' || q; end $$;
create function tour_slugs(p uuid) returns text[] language sql as $$
  select array_agg(coalesce(e ->> 'slug', e ->> 'title') order by n)
  from jsonb_array_elements(tour_detail(p) -> 'stops') with ordinality x(e, n) $$;
grant execute on function stops(text[]), tour_slugs(uuid) to authenticated, anon;

set role authenticated;
set test.uid = '70000001-0000-4000-a000-000000000001';
set request.jwt.claims = '{"is_anonymous": false}';
create temp table t1 as select save_tour('  Tourville loop ', 'drive', 'christmas',
  stops('tr-a', 'tr-pending', 'street', 'tr-c', 'tr-a') || '[{"kind":"display","id":"00000000-0000-0000-0000-000000000000"},{"kind":"house","id":"1"}]') as id;
grant select on t1 to anon;
select t('a saved tour keeps its live stops in order, without pending, unknown or repeated ones',
  tour_slugs((select id from t1)) = '{tr-a,"Tour Ln",tr-c}');
select t('the name is trimmed and the travel kept',
  (select name = 'Tourville loop' and travel = 'drive' and created_by = '70000001-0000-4000-a000-000000000001' from tours where id = (select id from t1)));
select t('the tour sits at its first stop, never a start point',
  (select st_dwithin(start, st_point(-96.5000, 48.5100, 4326)::geography, 1) from tours where id = (select id from t1)));
select t('a street stop counts its live displays',
  (select (e ->> 'displays')::int = 1 from jsonb_array_elements(tour_detail((select id from t1)) -> 'stops') e where e ->> 'kind' = 'street'));
select t('the owner sees it is theirs', (tour_detail((select id from t1)) ->> 'mine')::boolean);
select t('a name under 3 letters is refused', fails($$ select save_tour('ab', 'drive', 'christmas', stops('tr-a')) $$));
select t('a tour with no stops on the map is refused', fails($$ select save_tour('Nothing', 'drive', 'christmas', stops('tr-pending')) $$));
select t('more than 25 stops are refused before any lookup',
  fails($$ select save_tour('Too long', 'drive', 'christmas', (select jsonb_agg(jsonb_build_object('kind', 'display', 'id', 'x' || g)) from generate_series(1, 26) g)) $$));
create temp table t4 as select save_tour('Upper case', 'drive', 'christmas',
  jsonb_build_array(jsonb_build_object('kind', 'display', 'id', upper((select id from ids where slug = 'tr-a'))),
                    jsonb_build_object('kind', 'display', 'id', (select id from ids where slug = 'tr-a')),
                    jsonb_build_object('kind', 'street', 'id', '0900201'))) as id;
select t('ids are stored in one standard form, so the same stop typed twice is kept once',
  (select stops = jsonb_build_array(jsonb_build_object('kind', 'display', 'id', (select id from ids where slug = 'tr-a')),
                                    jsonb_build_object('kind', 'street', 'id', '900201'))
   from tours where id = (select id from t4)));
delete from tours where id = (select id from t4);
select t('a stop id that is not a key is simply not on the map',
  save_tour('Odd ids', 'drive', 'christmas', stops('tr-a') || '[{"kind":"display","id":"not-a-uuid"},{"kind":"street","id":"12x"}]') is not null);
select t('an unknown way to travel is refused', fails($$ select save_tour('Flying', 'fly', 'christmas', stops('tr-a')) $$));
select t('tours cannot be written straight into the table',
  fails($$ insert into tours (created_by, name, travel, stops, start) values (auth.uid(), 'Sneaky', 'drive', '[{"kind":"display","id":"x"}]', st_point(0, 0, 4326)::geography) $$)
  and fails($$ update tours set name = 'Renamed' $$));

-- Add to tour: the display goes where it adds the least distance; only the owner may change a tour.
create temp table t2 as select save_tour('A to C', 'walk', 'christmas', stops('tr-a', 'tr-c')) as id;
grant select on t2 to anon;
select t('add to tour puts the display between the stops it sits between, and says it is stop 2',
  add_to_tour((select id from t2), (select id::uuid from ids where slug = 'tr-b')) = 2
  and tour_slugs((select id from t2)) = '{tr-a,tr-b,tr-c}');
select t('adding a display already on the tour changes nothing and says so',
  add_to_tour((select id from t2), (select id::uuid from ids where slug = 'tr-b')) is null
  and tour_slugs((select id from t2)) = '{tr-a,tr-b,tr-c}');
select t('a pending display cannot be added',
  fails($$ select add_to_tour((select id from t2), (select id::uuid from ids where slug = 'tr-pending')) $$));
select remove_tour_stop((select id from t2), 'display', (select id from ids where slug = 'tr-a'));
select t('the owner can take a stop off, and the tour moves to its new first stop',
  tour_slugs((select id from t2)) = '{tr-b,tr-c}'
  and (select st_dwithin(start, st_point(-96.4900, 48.5100, 4326)::geography, 1) from tours where id = (select id from t2)));
select remove_tour_stop((select id from t2), 'display', (select id from ids where slug = 'tr-b'));
select t('the last stop stays: the tour is deleted instead',
  fails($$ select remove_tour_stop((select id from t2), 'display', (select id from ids where slug = 'tr-c')) $$));

-- Someone else.
set test.uid = '70000002-0000-4000-a000-000000000002';
select t('others see the tour is not theirs', not (tour_detail((select id from t1)) ->> 'mine')::boolean);
select t('others cannot add to it, take stops off or delete it',
  fails($$ select add_to_tour((select id from t1), (select id::uuid from ids where slug = 'tr-b')) $$)
  and fails($$ select remove_tour_stop((select id from t1), 'display', (select id from ids where slug = 'tr-a')) $$));
delete from tours where id = (select id from t1);
select t('a delete by someone else removes nothing', exists (select 1 from tours where id = (select id from t1)));
insert into tour_stars (tour_id, user_id) values ((select id from t1), auth.uid());
select t('a star counts, and the starrer sees it',
  (tour_detail((select id from t1)) ->> 'star_count')::int = 1 and (tour_detail((select id from t1)) ->> 'starred')::boolean);
select t('nobody can star for someone else',
  fails($$ insert into tour_stars (tour_id, user_id) values ((select id from t1), '70000003-0000-4000-a000-000000000003') $$));

-- An anonymous visitor may star but not save or change tours.
set test.uid = '70000003-0000-4000-a000-000000000003';
set request.jwt.claims = '{"is_anonymous": true}';
select t('an anonymous visitor cannot save a tour', fails($$ select save_tour('Anon tour', 'drive', 'christmas', stops('tr-a')) $$));
insert into tour_stars (tour_id, user_id) values ((select id from t1), auth.uid());
select t('but can star one', (select star_count = 2 from tours where id = (select id from t1)));
delete from tour_stars where tour_id = (select id from t1) and user_id = auth.uid();
select t('and take the star back', (select star_count = 1 from tours where id = (select id from t1)));
reset role;

set enable_seqscan = off;
select t('stops are looked up by their primary key',
  (select string_agg(x, ' ') from (select * from explain_lines($$ select 1 from displays where id = stop_uuid('00000000-0000-0000-0000-000000000000') $$)) e(x)) like '%Index%'
  and (select string_agg(x, ' ') from (select * from explain_lines($$ select 1 from street_segments where id = stop_bigint('900201') $$)) e(x)) like '%Index%');
reset enable_seqscan;
create temp table t3 as select id from tours where name = 'Odd ids';
grant select on t3 to authenticated;
set role authenticated;
set test.uid = '99999999-9999-9999-9999-999999999999';
set request.jwt.claims = '{"is_anonymous": false}';
delete from tours where id = (select id from t3);
reset role;
select t('a moderator can take a tour down', not exists (select 1 from tours where id = (select id from t3)));

-- Visitors with no account read tours by link and the popular list.
update displays set status = 'hidden' where slug = 'tr-c';
set role anon;
reset test.uid;
reset request.jwt.claims;
select t('anyone can open a tour by its link', tour_detail((select id from t1)) ->> 'name' = 'Tourville loop');
select t('a display hidden since drops out of the tour', tour_slugs((select id from t1)) = '{tr-a,"Tour Ln"}');
select t('the page never names the start or finish',
  not (tour_detail((select id from t1)) ?| array['start', 'finish', 'created_by']));
select t('visitors cannot save tours', fails($$ select save_tour('Visitor', 'drive', 'christmas', stops('tr-a')) $$));
select t('popular tours near a place: the most starred first, then the newest',
  (select array_agg(name) = '{"Tourville loop","A to C"}' from popular_tours(-96.49, 48.51)));
select t('popular tours keep to the distance', not exists (select 1 from popular_tours(-96.49, 48.51, 100)));
select t('and to the season', not exists (select 1 from popular_tours(-96.49, 48.51, 40000, 'halloween')));
reset role;
update displays set status = 'live' where slug = 'tr-c';

-- The owner deletes their own tour; a deleted account takes its tours and stars.
set role authenticated;
set test.uid = '70000001-0000-4000-a000-000000000001';
set request.jwt.claims = '{"is_anonymous": false}';
delete from tours where id = (select id from t2);
select t('the owner can delete their tour', not exists (select 1 from tours where id = (select id from t2)));
select t('20 tours a day is the limit',
  (select count(*) = 19 from (select save_tour('Tour ' || g, 'drive', 'christmas', stops('tr-a')) from generate_series(1, 19) g) x) and fails($$ select save_tour('One too many', 'drive', 'christmas', stops('tr-a')) $$));
reset role;
delete from auth.users where id in ('70000001-0000-4000-a000-000000000001', '70000002-0000-4000-a000-000000000002');
select t('deleting an account deletes its tours and stars',
  not exists (select 1 from tours where created_by = '70000001-0000-4000-a000-000000000001')
  and not exists (select 1 from tour_stars where user_id = '70000002-0000-4000-a000-000000000002'));

delete from displays where slug like 'tr-%';
delete from street_segments where id = 900201;
delete from auth.users where id = '70000003-0000-4000-a000-000000000003';
