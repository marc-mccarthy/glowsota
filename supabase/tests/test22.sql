\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Trending tonight and the heat layer. P posts everything, B blocked P, V1 to V3 are visitors.
insert into auth.users (id) values
  ('c2200001-0000-4000-a000-000000000001'), ('c2200002-0000-4000-a000-000000000002'),
  ('c2200003-0000-4000-a000-000000000003'), ('c2200004-0000-4000-a000-000000000004'),
  ('c2200005-0000-4000-a000-000000000005');
insert into user_blocks (blocker_id, blocked_id) values
  ('c2200002-0000-4000-a000-000000000002', 'c2200001-0000-4000-a000-000000000001');

-- Busy: 3 people today, its poster too. Quiet: 1 person. Old: 3 people, but 2 days ago. Far: busy, 10 miles off.
-- Spooky: busy, Halloween. Gone: busy, dropped. Mine: busy, posted by P. Free: 2 people, tagged free.
-- Toofar: 2 people, 33 miles off. Pending: 2 people, waiting for review. Dark: 2 people, seen dark tonight.
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, status) values
  ('tr-busy', 'christmas', season_year(), 'Busy', st_point(-96.5000, 46.0000, 4326)::geography, '1 A St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-quiet', 'christmas', season_year(), 'Quiet', st_point(-96.5010, 46.0000, 4326)::geography, '2 A St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-old', 'christmas', season_year(), 'Old', st_point(-96.5020, 46.0000, 4326)::geography, '3 A St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-far', 'christmas', season_year(), 'Far', st_point(-96.5000, 46.1500, 4326)::geography, '4 A St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-spooky', 'halloween', season_year(), 'Spooky', st_point(-96.5030, 46.0000, 4326)::geography, '5 A St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-gone', 'christmas', season_year() - 2, 'Gone', st_point(-96.5040, 46.0000, 4326)::geography, '6 A St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-mine', 'christmas', season_year(), 'Mine', st_point(-96.5050, 46.0000, 4326)::geography, '7 A St', 'Trendton', '55301', 'pin', '{}', 'c2200001-0000-4000-a000-000000000001', 'live'),
  ('tr-free', 'christmas', season_year(), 'Free', st_point(-96.5060, 46.0000, 4326)::geography, '8 A St', 'Trendton', '55301', 'pin', '{free}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-pair1', 'christmas', season_year(), 'Pair One', st_point(-97.0000, 46.0000, 4326)::geography, '1 B St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-pair2', 'christmas', season_year(), 'Pair Two', st_point(-97.0001, 46.0000, 4326)::geography, '2 B St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-toofar', 'christmas', season_year(), 'Toofar', st_point(-97.2000, 46.0000, 4326)::geography, '1 C St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-pending', 'christmas', season_year(), 'Pending', st_point(-96.5070, 46.0000, 4326)::geography, '9 A St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'pending'),
  ('tr-dark', 'christmas', season_year(), 'Dark', st_point(-96.5000, 46.0200, 4326)::geography, '10 A St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-owned', 'christmas', season_year(), 'Owned', st_point(-98.0000, 46.0000, 4326)::geography, '1 D St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-morning', 'christmas', season_year(), 'Morning', st_point(-98.0010, 46.0000, 4326)::geography, '2 D St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live'),
  ('tr-late', 'christmas', season_year(), 'Late', st_point(-98.0020, 46.0000, 4326)::geography, '3 D St', 'Trendton', '55301', 'pin', '{}', 'c2200005-0000-4000-a000-000000000005', 'live');
-- Owned: V2 owns it, and V2's star counts like anyone's. Morning: 2 people, a minute before noon.
update displays set owner_id = 'c2200004-0000-4000-a000-000000000004' where slug = 'tr-owned';
update displays set last_dark_at = now() - interval '1 hour' where slug = 'tr-dark';

-- Busy: a star and two lit check-ins from two people, plus the poster's own comment and check-in.
insert into likes (display_id, user_id) select id, 'c2200003-0000-4000-a000-000000000003' from displays where slug = 'tr-busy';
insert into checkins (display_id, user_id, state) select id, 'c2200004-0000-4000-a000-000000000004', 'lit' from displays where slug = 'tr-busy';
insert into checkins (display_id, user_id, state) select id, 'c2200003-0000-4000-a000-000000000003', 'lit' from displays where slug = 'tr-busy';
insert into comments (display_id, user_id, body) select id, 'c2200005-0000-4000-a000-000000000005', 'Wow' from displays where slug = 'tr-busy';
insert into checkins (display_id, user_id, state) select id, 'c2200005-0000-4000-a000-000000000005', 'lit' from displays where slug = 'tr-busy';
-- A dark check-in and a hidden comment are not interest in the lights.
insert into checkins (display_id, user_id, state) select id, 'c2200004-0000-4000-a000-000000000004', 'dark' from displays where slug = 'tr-quiet';
insert into comments (display_id, user_id, body, status) select id, 'c2200005-0000-4000-a000-000000000005', 'Spam', 'rejected' from displays where slug = 'tr-quiet';
insert into likes (display_id, user_id) select id, 'c2200003-0000-4000-a000-000000000003' from displays where slug = 'tr-quiet';
insert into likes (display_id, user_id, created_at)
  select d.id, u.id, now() - interval '2 days' from displays d
  cross join (values ('c2200003-0000-4000-a000-000000000003'::uuid), ('c2200004-0000-4000-a000-000000000004'::uuid), ('c2200005-0000-4000-a000-000000000005'::uuid)) u(id)
  where d.slug = 'tr-old';
insert into likes (display_id, user_id)
  select d.id, u.id from displays d
  cross join (values ('c2200003-0000-4000-a000-000000000003'::uuid), ('c2200004-0000-4000-a000-000000000004'::uuid)) u(id)
  where d.slug in ('tr-far', 'tr-spooky', 'tr-gone', 'tr-mine', 'tr-free', 'tr-toofar', 'tr-pending', 'tr-dark');
insert into likes (display_id, user_id) select id, 'c2200005-0000-4000-a000-000000000005' from displays where slug in ('tr-far', 'tr-spooky', 'tr-gone', 'tr-mine');
insert into likes (display_id, user_id)
  select d.id, u.id from displays d
  cross join (values ('c2200003-0000-4000-a000-000000000003'::uuid), ('c2200004-0000-4000-a000-000000000004'::uuid)) u(id)
  where d.slug = 'tr-owned';
insert into likes (display_id, user_id, created_at)
  select d.id, u.id, trend_since() - interval '1 minute' from displays d
  cross join (values ('c2200003-0000-4000-a000-000000000003'::uuid), ('c2200004-0000-4000-a000-000000000004'::uuid)) u(id)
  where d.slug = 'tr-morning';
-- Scores: Mine 3 (three stars), Busy 2.5 (a star and three lit check-ins), Free 2 (two stars).
select refresh_display_scores();
select refresh_recent_people();

select t('tonight runs from the most recent noon in Minnesota',
  trend_since('2026-12-10 18:00 America/Chicago') = '2026-12-10 12:00 America/Chicago'
  and trend_since('2026-12-10 11:59 America/Chicago') = '2026-12-09 12:00 America/Chicago'
  and trend_since('2026-12-10 12:00 America/Chicago') = '2026-12-10 12:00 America/Chicago'
  and trend_since('2026-07-04 13:00 America/Chicago') = '2026-07-04 12:00 America/Chicago');
select t('the poster and the owner count like anyone else, and stars from before noon do not',
  exists (select 1 from recent_people() r join displays d on d.id = r.display_id where d.slug = 'tr-owned' and r.people = 2)
  and exists (select 1 from recent_people() r join displays d on d.id = r.display_id where d.slug = 'tr-busy' and r.people = 3)
  and not exists (select 1 from recent_people() r join displays d on d.id = r.display_id where d.slug = 'tr-morning'));
-- Late: 2 people star it after the counts were taken.
insert into likes (display_id, user_id)
  select d.id, u.id from displays d
  cross join (values ('c2200003-0000-4000-a000-000000000003'::uuid), ('c2200004-0000-4000-a000-000000000004'::uuid)) u(id)
  where d.slug = 'tr-late';
select t('the counts are kept, and change when the 5-minute refresh runs',
  not exists (select 1 from recent_people() r join displays d on d.id = r.display_id where d.slug = 'tr-late'));
select refresh_recent_people();
select t('after the refresh the new stars count',
  exists (select 1 from recent_people() r join displays d on d.id = r.display_id where d.slug = 'tr-late' and r.people = 2));

set role anon;
select t('trending lists displays with at least 2 people today by the one ranking score, then the most people, with how many',
  (select array_agg(slug || ':' || people order by n) from trending_near(-96.5, 46.0, 5) with ordinality x(id, slug, title, lng, lat, lit_state, confirmed, like_count, thumb, meters, people, n))
    = array['tr-mine:3', 'tr-busy:3', 'tr-free:2']);
select t('the counts behind trending show only live displays with at least 2 people, never one person''s visit',
  not exists (select 1 from recent_people() where people < 2)
  and not exists (select 1 from recent_people() r join displays d on d.id = r.display_id where d.slug in ('tr-quiet', 'tr-pending')));
select t('a dark check-in, a rejected comment and 2-day-old stars do not count, and a display seen dark tonight does not trend',
  not exists (select 1 from trending_near(-96.5, 46.0, 5) where slug in ('tr-quiet', 'tr-old', 'tr-dark')));
select t('trending keeps to the distance (25 miles at most), the season and this season''s displays',
  exists (select 1 from trending_near(-96.5, 46.0, 25) where slug = 'tr-far')
  and not exists (select 1 from trending_near(-96.5, 46.0, 25) where slug in ('tr-spooky', 'tr-gone'))
  and not exists (select 1 from trending_near(-96.5, 46.0, 100) where slug = 'tr-toofar')
  and (select array_agg(slug) from trending_near(-96.5, 46.0, 5, 'halloween')) = array['tr-spooky']);
select t('trending takes the same filters as the near lists',
  (select array_agg(slug) from trending_near(-96.5, 46.0, 5, p_tags => '{free}')) = array['tr-free']
  and not exists (select 1 from trending_near(-96.5, 46.0, 5, p_lit_only => true)));
select t('trending gives the rows asked for, and at least 1',
  (select count(*) from trending_near(-96.5, 46.0, 5, p_limit => 1)) = 1
  and (select count(*) from trending_near(-96.5, 46.0, 5, p_limit => 0)) = 1);

set role authenticated;
set test.uid = 'c2200002-0000-4000-a000-000000000002';
select t('someone who blocked a poster does not see their displays trending',
  not exists (select 1 from trending_near(-96.5, 46.0, 5) where slug = 'tr-mine'));
reset test.uid;

set role anon;
select t('the heat layer counts this season''s live displays in view by grid cell',
  (select sum(n) from display_heat(-96.51, 45.99, -96.49, 46.01, 0.01)) = 5
  and (select sum(n) from display_heat(-96.51, 45.99, -96.49, 46.46, 0.01)) = 7
  and (select sum(n) from display_heat(-96.51, 45.99, -96.49, 46.01, 0.01, 'halloween')) = 1);
select t('the heat layer takes the map''s filters',
  (select sum(n) from display_heat(-96.51, 45.99, -96.49, 46.01, 0.01, p_tags => '{free}')) = 1
  and not exists (select 1 from display_heat(-96.51, 45.99, -96.49, 46.01, 0.01, p_lit_only => true)));
select t('a coarser grid puts nearby displays in one cell',
  (select count(*) from display_heat(-96.51, 45.99, -96.49, 46.01, 0.1)) = 1
  and (select count(*) from display_heat(-96.51, 45.99, -96.49, 46.01, 0.001)) = 5);
select t('the heat layer refuses an area wider than a few states',
  fails($$ select * from display_heat(-130, 20, -60, 50, 0.5) $$)
  and exists (select 1 from display_heat(-106, 36, -86, 56, 0.5)));
select t('over a large area the smallest cell grows, so nearby displays share one',
  (select bool_and(abs(lng / 0.2 - round(lng / 0.2)) < 1e-6 and abs(lat / 0.2 - round(lat / 0.2)) < 1e-6)
     from display_heat(-106, 36, -86, 56, 0.0000001)));
reset role;
-- Busy gets an approved cover photo, Quiet a pending one.
with p as (
  insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, 'c2200005-0000-4000-a000-000000000005', 'tr/' || slug || '.jpg', 'tr/' || slug || '-t.jpg',
         case slug when 'tr-busy' then 'approved' else 'pending' end::moderation_state
  from displays where slug in ('tr-busy', 'tr-quiet')
  returning id, display_id)
update displays d set cover_photo_id = p.id from p where d.id = p.display_id;
set role anon;
select t('the photo filter keeps only displays with an approved photo',
  (select array_agg(n) from display_heat(-96.51, 45.99, -96.49, 46.01, 0.001, p_photos => true)) = array[1]
  and (select sum(n) from display_heat(-96.501, 45.999, -96.499, 46.001, 0.001, p_photos => true)) = 1);
select t('a tiny cell size is raised so the layer never lists every house',
  (select count(*) = 1 and sum(n) = 2 from display_heat(-97.01, 45.99, -96.99, 46.01, 0.0000001)));

set role authenticated;
set test.uid = 'c2200002-0000-4000-a000-000000000002';
select t('the heat layer leaves out a blocked poster''s displays',
  (select sum(n) from display_heat(-96.51, 45.99, -96.49, 46.01, 0.01)) = 4);
reset test.uid;

reset role;
select t('no API role may read the kept counts or run their refresh',
  not has_table_privilege('anon', 'recent_people_counts', 'select')
  and not has_table_privilege('authenticated', 'recent_people_counts', 'select')
  and not has_function_privilege('anon', 'refresh_recent_people()', 'execute')
  and not has_function_privilege('authenticated', 'refresh_recent_people()', 'execute'));
select t('visitors may read trending and the heat layer',
  has_function_privilege('anon', 'trending_near(float8, float8, float8, season, text[], boolean, boolean, boolean, boolean, int)', 'execute')
  and has_function_privilege('anon', 'display_heat(float8, float8, float8, float8, float8, season, text[], boolean, boolean, boolean, boolean)', 'execute'));

delete from displays where slug like 'tr-%';
delete from auth.users where id::text like 'c22000%';
select refresh_recent_people();
