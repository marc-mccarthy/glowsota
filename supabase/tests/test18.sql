\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Social: blocks hide a person's displays, photos and tours everywhere; follows; owner replies and
-- deletes; handles and profile pages. A posts, B blocks A, C is a third neighbor, D is anonymous.
insert into auth.users (id) values
  ('80000001-0000-4000-a000-000000000001'), ('80000002-0000-4000-a000-000000000002'),
  ('80000003-0000-4000-a000-000000000003'), ('80000004-0000-4000-a000-000000000004');
update profiles set handle = 'social_a' where id = '80000001-0000-4000-a000-000000000001';

insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('so-a', 'christmas', season_year(), 'Social A', st_point(-97.5000, 49.5000, 4326)::geography, '1 Social St', 'Socialville', '80000001-0000-4000-a000-000000000001', 'live'),
  ('so-c', 'christmas', season_year(), 'Social C', st_point(-97.4990, 49.5000, 4326)::geography, '2 Social St', 'Socialville', '80000003-0000-4000-a000-000000000003', 'live'),
  ('so-pending', 'christmas', season_year(), 'Social Pending', st_point(-97.4980, 49.5000, 4326)::geography, '3 Social St', 'Socialville', '80000001-0000-4000-a000-000000000001', 'pending');
create temp table ids as select slug, id from displays where slug like 'so-%';
grant select on ids to authenticated, anon;
insert into photos (display_id, user_id, path_full, path_thumb, moderation) values
  ((select id from ids where slug = 'so-a'), '80000001-0000-4000-a000-000000000001', 'a/1.webp', 'a/1t.webp', 'approved'),
  ((select id from ids where slug = 'so-c'), '80000001-0000-4000-a000-000000000001', 'a/2.webp', 'a/2t.webp', 'approved'),
  ((select id from ids where slug = 'so-c'), '80000003-0000-4000-a000-000000000003', 'c/1.webp', 'c/1t.webp', 'approved');
insert into tours (id, created_by, name, travel, stops, start) values
  ('80000000-0000-4000-a000-00000000000a', '80000001-0000-4000-a000-000000000001', 'A tour', 'drive',
   jsonb_build_array(jsonb_build_object('kind', 'display', 'id', (select id from ids where slug = 'so-a')::text)),
   st_point(-97.5, 49.5, 4326)::geography),
  ('80000000-0000-4000-a000-00000000000c', '80000003-0000-4000-a000-000000000003', 'C tour', 'drive',
   jsonb_build_array(jsonb_build_object('kind', 'display', 'id', (select id from ids where slug = 'so-a')::text),
                     jsonb_build_object('kind', 'display', 'id', (select id from ids where slug = 'so-c')::text)),
   st_point(-97.5, 49.5, 4326)::geography);

create function seen() returns text[] language sql as $$
  select coalesce(array_agg(slug order by slug), '{}') from displays_in_bbox(-97.51, 49.49, -97.49, 49.51) $$;
create function near_seen() returns text[] language sql as $$
  select coalesce(array_agg(slug order by slug), '{}') from nearby_displays(-97.5, 49.5, 1) $$;
create function route_seen() returns text[] language sql as $$
  select coalesce(array_agg(slug order by slug), '{}')
  from route_candidates('{"type":"Point","coordinates":[-97.5,49.5]}'::jsonb, 2000) where kind = 'display' $$;
create function tour_stop_slugs(p uuid) returns text[] language sql as $$
  select array_agg(e ->> 'slug' order by n) from jsonb_array_elements(tour_detail(p) -> 'stops') with ordinality x(e, n) $$;
create function tours_near() returns text[] language sql as $$
  select coalesce(array_agg(name order by name), '{}') from popular_tours(-97.5, 49.5) $$;
grant execute on function seen(), near_seen(), route_seen(), tour_stop_slugs(uuid), tours_near() to authenticated, anon;

-- B blocks A.
set role authenticated;
set test.uid = '80000002-0000-4000-a000-000000000002';
set request.jwt.claims = '{"is_anonymous": false}';
select t('before a block, B sees A''s display', seen() = '{so-a,so-c}');
insert into user_blocks (blocker_id, blocked_id) values ('80000002-0000-4000-a000-000000000002', '80000001-0000-4000-a000-000000000001');
select t('a block hides A''s displays from B on the map', seen() = '{so-c}');
select t('and in the near list', near_seen() = '{so-c}');
select t('and in search', not exists (select 1 from search_displays('Social A')));
select t('and on the display page', display_detail('so-a') is null);
select t('and A''s photos on other people''s displays',
  jsonb_array_length(display_detail('so-c') -> 'photos') = 1
  and display_detail('so-c') -> 'photos' -> 0 ->> 'full' = 'c/1.webp');
select t('and in the route planner', route_seen() = '{so-c}');
select t('and as a stop on someone else''s tour', tour_stop_slugs('80000000-0000-4000-a000-00000000000c') = '{so-c}');
select t('and A''s own tours, by link and in popular tours',
  tour_detail('80000000-0000-4000-a000-00000000000a') is null and tours_near() = '{"C tour"}');
select t('A''s profile shows that B blocked them, with nothing of theirs',
  (select p ->> 'blocked' = 'true' and p -> 'displays' = '[]' and p -> 'tours' = '[]'
   from profile_detail('social_a') p));

-- Everyone else still sees A's lights, and A sees their own.
set test.uid = '80000003-0000-4000-a000-000000000003';
select t('a block hides nothing from anyone else', seen() = '{so-a,so-c}' and tours_near() = '{"A tour","C tour"}');
set test.uid = '80000001-0000-4000-a000-000000000001';
select t('the blocked person still sees their own displays', seen() = '{so-a,so-c}');
reset role;
set role anon;
set test.uid = '';
reset request.jwt.claims;
select t('a visitor sees everything live', seen() = '{so-a,so-c}' and route_seen() = '{so-a,so-c}');
reset role;

-- B unblocks A.
set role authenticated;
set test.uid = '80000002-0000-4000-a000-000000000002';
set request.jwt.claims = '{"is_anonymous": false}';
select t('my_social lists the people B blocked', my_social() -> 'blocked' -> 0 ->> 'handle' = 'social_a');
delete from user_blocks where blocked_id = '80000001-0000-4000-a000-000000000001';
select t('unblocking shows A''s displays again', seen() = '{so-a,so-c}' and display_detail('so-a') is not null);

-- Follows.
insert into display_follows (display_id, user_id) values ((select id from ids where slug = 'so-a'), '80000002-0000-4000-a000-000000000002');
insert into user_follows (follower_id, followed_id) values ('80000002-0000-4000-a000-000000000002', '80000001-0000-4000-a000-000000000001');
insert into saves (display_id, user_id) values ((select id from ids where slug = 'so-c'), '80000002-0000-4000-a000-000000000002');
select t('the display page says B follows it', (display_detail('so-a') ->> 'following')::boolean);
select t('the profile says B follows A', (profile_detail('social_a') ->> 'following')::boolean);
select t('my_social lists saves, followed displays and followed people',
  (select m -> 'saved' -> 0 ->> 'slug' = 'so-c' and m -> 'following' -> 0 ->> 'slug' = 'so-a'
          and m -> 'following' -> 0 ->> 'thumb' is null and m -> 'people' -> 0 ->> 'handle' = 'social_a'
          and m -> 'blocked' = '[]' from my_social() m));
select t('no one follows a display waiting for review',
  fails($$ insert into display_follows (display_id, user_id) values ((select id from ids where slug = 'so-pending'), '80000002-0000-4000-a000-000000000002') $$));
select t('no one follows themselves',
  fails($$ insert into user_follows (follower_id, followed_id) values ('80000002-0000-4000-a000-000000000002', '80000002-0000-4000-a000-000000000002') $$));
select t('no one follows for someone else',
  fails($$ insert into user_follows (follower_id, followed_id) values ('80000003-0000-4000-a000-000000000003', '80000001-0000-4000-a000-000000000001') $$));
set test.uid = '80000003-0000-4000-a000-000000000003';
select t('follows are private', not exists (select 1 from display_follows) and not exists (select 1 from user_follows)
  and not (profile_detail('social_a') ->> 'following')::boolean);
set test.uid = '80000004-0000-4000-a000-000000000004';
set request.jwt.claims = '{"is_anonymous": true}';
select t('an anonymous visitor cannot follow a display',
  fails($$ insert into display_follows (display_id, user_id) values ((select id from ids where slug = 'so-a'), '80000004-0000-4000-a000-000000000004') $$));
select t('or a person',
  fails($$ insert into user_follows (follower_id, followed_id) values ('80000004-0000-4000-a000-000000000004', '80000001-0000-4000-a000-000000000001') $$));
update profiles set handle = 'anon_name' where id = '80000004-0000-4000-a000-000000000004';
select t('my_social is empty for a visitor', my_social() = '{"saved": [], "people": [], "blocked": [], "following": []}');
reset role;
select t('or choose a handle',
  (select handle from profiles where id = '80000004-0000-4000-a000-000000000004') <> 'anon_name');

-- Owner replies and deletes. A posted so-a as a place they saw, so A is not its owner yet.
set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = '80000003-0000-4000-a000-000000000003';
insert into comments (display_id, user_id, body) values ((select id from ids where slug = 'so-a'), '80000003-0000-4000-a000-000000000003', 'Love it');
create temp table c1 as select id from comments where body = 'Love it';
grant select on c1 to authenticated, anon;
set test.uid = '80000001-0000-4000-a000-000000000001';
select t('whoever posted a place they saw is not its owner',
  not (display_detail('so-a') ->> 'owner')::boolean
  and fails($$ insert into comments (display_id, user_id, body, reply_to) values ((select id from ids where slug = 'so-a'), '80000001-0000-4000-a000-000000000001', 'Not mine', (select id from c1)) $$));
delete from comments where id = (select id from c1);
reset role;
select t('and cannot delete comments on it', exists (select 1 from comments where body = 'Love it'));
update displays set owner_id = '80000001-0000-4000-a000-000000000001' where slug = 'so-a';
set role authenticated;
set test.uid = '80000003-0000-4000-a000-000000000003';
select t('only the owner replies',
  fails($$ insert into comments (display_id, user_id, body, reply_to) values ((select id from ids where slug = 'so-a'), '80000003-0000-4000-a000-000000000003', 'Me too', (select id from c1)) $$));
set test.uid = '80000002-0000-4000-a000-000000000002';
insert into comments (display_id, user_id, body) values ((select id from ids where slug = 'so-a'), '80000002-0000-4000-a000-000000000002', 'So bright');
set test.uid = '80000001-0000-4000-a000-000000000001';
insert into comments (display_id, user_id, body, reply_to) values ((select id from ids where slug = 'so-a'), '80000001-0000-4000-a000-000000000001', 'Thank you!', (select id from c1));
select t('the owner replies under a comment, marked as the owner, with no name or id',
  (select e ->> 'reply_to' = (select id from c1)::text and (e ->> 'by_owner')::boolean
          and e -> 'handle' = 'null' and e -> 'user_id' = 'null'
   from jsonb_array_elements(display_detail('so-a') -> 'comments') e where e ->> 'body' = 'Thank you!'));
select t('other comments are not marked as the owner''s',
  (select not (e ->> 'by_owner')::boolean from jsonb_array_elements(display_detail('so-a') -> 'comments') e where e ->> 'body' = 'Love it'));
select t('the page tells the owner it is theirs, and never names the owner of a home as its poster',
  (display_detail('so-a') ->> 'owner')::boolean and display_detail('so-a') ->> 'poster' is null);
select t('a reply cannot answer a reply',
  fails($$ insert into comments (display_id, user_id, body, reply_to) values ((select id from ids where slug = 'so-a'), '80000001-0000-4000-a000-000000000001', 'Again', (select id from comments where body = 'Thank you!')) $$));
select t('a reply stays on the same listing',
  fails($$ insert into comments (display_id, user_id, body, reply_to) values ((select id from ids where slug = 'so-c'), '80000001-0000-4000-a000-000000000001', 'Elsewhere', (select id from c1)) $$));
delete from comments where id = (select id from c1);
reset role;
select t('the owner deletes a comment on their listing, with its replies',
  not exists (select 1 from comments where body in ('Love it', 'Thank you!'))
  and (select comment_count = 1 from displays where slug = 'so-a'));
set role authenticated;
set test.uid = '80000003-0000-4000-a000-000000000003';
delete from comments where body = 'So bright';
reset role;
select t('no one else deletes comments on a listing that is not theirs', exists (select 1 from comments where body = 'So bright'));
update displays set owner_id = '80000002-0000-4000-a000-000000000002' where slug = 'so-c';
set role authenticated;
set test.uid = '80000003-0000-4000-a000-000000000003';
insert into comments (display_id, user_id, body) values ((select id from ids where slug = 'so-c'), '80000003-0000-4000-a000-000000000003', 'Nice block');
set test.uid = '80000002-0000-4000-a000-000000000002';
select t('a claimed owner is the owner too', (display_detail('so-c') ->> 'owner')::boolean);
delete from comments where body = 'Nice block';
reset role;
select t('a claimed owner deletes comments on their listing', not exists (select 1 from comments where body = 'Nice block'));

-- A (so-a's owner) blocks B, who follows A and so-a and commented 'So bright' on so-a. A also posted so-seen,
-- a place A saw, whose poster is public.
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('so-seen', 'christmas', season_year(), 'Social Seen', st_point(-97.4970, 49.5000, 4326)::geography, '4 Social St', 'Socialville', '80000001-0000-4000-a000-000000000001', 'live');
insert into ids select slug, id from displays where slug = 'so-seen';
insert into display_follows (display_id, user_id) select id, '80000002-0000-4000-a000-000000000002' from displays where slug = 'so-seen';
set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = '80000001-0000-4000-a000-000000000001';
insert into user_blocks (blocker_id, blocked_id) values ('80000001-0000-4000-a000-000000000001', '80000002-0000-4000-a000-000000000002');
select t('the owner still sees a blocked person''s comment on their listing, so they can delete it',
  exists (select 1 from jsonb_array_elements(display_detail('so-a') -> 'comments') e where e ->> 'body' = 'So bright'));
set test.uid = '80000002-0000-4000-a000-000000000002';
select t('a block ends the blocked person''s follows of the blocker and the places they saw, but not of their home',
  (select array_agg(e ->> 'slug') from jsonb_array_elements(my_social() -> 'following') e) = array['so-a']
  and my_social() -> 'people' = '[]');
select t('the blocked person cannot comment on a place the blocker posted',
  fails($$ insert into comments (display_id, user_id, body) values ((select id from ids where slug = 'so-seen'), '80000002-0000-4000-a000-000000000002', 'Hello again') $$));
select t('or follow it',
  fails($$ insert into display_follows (display_id, user_id) values ((select id from ids where slug = 'so-seen'), '80000002-0000-4000-a000-000000000002') $$));
select t('but a block never shows which home is the blocker''s, so their home takes comments like any other',
  not fails($$ insert into comments (display_id, user_id, body) values ((select id from ids where slug = 'so-a'), '80000002-0000-4000-a000-000000000002', 'Hello home') $$));
select t('or follow the blocker',
  fails($$ insert into user_follows (follower_id, followed_id) values ('80000002-0000-4000-a000-000000000002', '80000001-0000-4000-a000-000000000001') $$));
insert into comments (display_id, user_id, body) values ((select id from ids where slug = 'so-c'), '80000002-0000-4000-a000-000000000002', 'Still fine here');
reset role;
select t('but still comments elsewhere', exists (select 1 from comments where body = 'Still fine here'));
delete from displays where slug = 'so-seen';
delete from user_blocks where blocker_id = '80000001-0000-4000-a000-000000000001';

-- Handles and profiles.
set role anon;
set test.uid = '';
reset request.jwt.claims;
select t('anyone reads handles, nobody reads trust levels',
  exists (select handle from profiles where handle = 'social_a') and fails($$ select trust_level from profiles limit 1 $$));
reset role;
set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = '80000002-0000-4000-a000-000000000002';
update profiles set handle = 'glow_fan' where id = '80000002-0000-4000-a000-000000000002';
select t('a person chooses their handle', profile_detail(' Glow_Fan ') ->> 'handle' = 'glow_fan'
  and (profile_detail('glow_fan') ->> 'mine')::boolean);
select t('handles are lower case letters, numbers and _',
  fails($$ update profiles set handle = 'Glow Fan!' where id = '80000002-0000-4000-a000-000000000002' $$));
set test.uid = '80000003-0000-4000-a000-000000000003';
select t('each handle belongs to one person',
  fails($$ update profiles set handle = 'glow_fan' where id = '80000003-0000-4000-a000-000000000003' $$));
update profiles set handle = 'stolen' where id = '80000002-0000-4000-a000-000000000002';
select t('no one changes someone else''s handle', profile_detail('glow_fan') is not null);
select t('a profile lists tours, never the person''s own home, pending displays or private fields',
  (select p -> 'displays' = '[]' and p -> 'tours' -> 0 ->> 'name' = 'A tour'
          and not (p ?| array['email', 'home', 'trust_level'])
   from profile_detail('social_a') p));
reset role;
update displays set owner_id = null where slug = 'so-a';
set role authenticated;
select t('a place the person saw shows on their profile', profile_detail('social_a') -> 'displays' -> 0 ->> 'slug' = 'so-a');
reset role;
update displays set owner_id = '80000001-0000-4000-a000-000000000001' where slug = 'so-a';
set role authenticated;
select t('names that pass for the app, its staff or a new account are refused',
  fails($$ update profiles set handle = 'glowsota_team' where id = '80000003-0000-4000-a000-000000000003' $$)
  and fails($$ update profiles set handle = 'litandfound' where id = '80000003-0000-4000-a000-000000000003' $$)
  and fails($$ update profiles set handle = 'lit_and_found_team' where id = '80000003-0000-4000-a000-000000000003' $$)
  and fails($$ update profiles set handle = 'lit_found' where id = '80000003-0000-4000-a000-000000000003' $$)
  and fails($$ update profiles set handle = 'admin' where id = '80000003-0000-4000-a000-000000000003' $$)
  and fails($$ update profiles set handle = 'user_0123456789ab' where id = '80000003-0000-4000-a000-000000000003' $$));
update profiles set handle = 'modern_lights' where id = '80000003-0000-4000-a000-000000000003';
select t('a name that only starts like one is fine', profile_detail('modern_lights') is not null);
set test.uid = '80000001-0000-4000-a000-000000000001';
select t('your own profile shows your displays waiting for review',
  (select jsonb_array_length(p -> 'displays') = 2 from profile_detail('social_a') p));
reset role;

delete from tours where id in ('80000000-0000-4000-a000-00000000000a', '80000000-0000-4000-a000-00000000000c');
delete from displays where slug like 'so-%';
delete from auth.users where id in ('80000001-0000-4000-a000-000000000001', '80000002-0000-4000-a000-000000000002',
  '80000003-0000-4000-a000-000000000003', '80000004-0000-4000-a000-000000000004');
