\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Who posted a display, photo or comment never reaches the API. O listed their own home, P posts a place,
-- V visits and comments, B blocked P, M is a moderator.
insert into auth.users (id) values
  ('c2300001-0000-4000-a000-000000000001'), ('c2300002-0000-4000-a000-000000000002'),
  ('c2300003-0000-4000-a000-000000000003'), ('c2300004-0000-4000-a000-000000000004'),
  ('c2300009-0000-4000-a000-000000000009');
update profiles set handle = 'hide_owner' where id = 'c2300001-0000-4000-a000-000000000001';
update profiles set handle = 'hide_poster' where id = 'c2300002-0000-4000-a000-000000000002';
update profiles set trust_level = 1 where id = 'c2300003-0000-4000-a000-000000000003';
update profiles set trust_level = 2 where id = 'c2300009-0000-4000-a000-000000000009';
insert into user_blocks (blocker_id, blocked_id) values
  ('c2300004-0000-4000-a000-000000000004', 'c2300002-0000-4000-a000-000000000002');
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, owner_id, status) values
  ('hide-home', 'christmas', season_year(), 'Our Home', st_point(-95.5000, 44.0000, 4326)::geography, '1 Hide St', 'Hideton', '56001', 'pin', '{}',
   'c2300001-0000-4000-a000-000000000001', 'c2300001-0000-4000-a000-000000000001', 'live'),
  ('hide-seen', 'christmas', season_year(), 'Seen Place', st_point(-95.5010, 44.0000, 4326)::geography, '2 Hide St', 'Hideton', '56001', 'pin', '{}',
   'c2300002-0000-4000-a000-000000000002', null, 'live'),
  ('hide-wait', 'christmas', season_year(), 'Waiting Place', st_point(-95.5020, 44.0000, 4326)::geography, '3 Hide St', 'Hideton', '56001', 'pin', '{}',
   'c2300002-0000-4000-a000-000000000002', null, 'pending');
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, 'c2300002-0000-4000-a000-000000000002', 'x/p.jpg', 'x/p_t.jpg', 'approved' from displays where slug = 'hide-seen';
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, 'c2300003-0000-4000-a000-000000000003', 'x/v.jpg', 'x/v_t.jpg', 'pending' from displays where slug = 'hide-seen';
update displays d set cover_photo_id = p.id from photos p where p.display_id = d.id and p.path_full = 'x/p.jpg';
insert into comments (display_id, user_id, body) select id, 'c2300003-0000-4000-a000-000000000003', 'Lovely hide' from displays where slug = 'hide-seen';
insert into comments (display_id, user_id, body) select id, 'c2300002-0000-4000-a000-000000000002', 'Thanks' from displays where slug = 'hide-seen';
insert into comments (display_id, user_id, body) select id, 'c2300001-0000-4000-a000-000000000001', 'Come by' from displays where slug = 'hide-home';
create function denied_as(p_sql text, p_msg text) returns boolean language plpgsql as $f$
begin execute p_sql; return false; exception when others then return sqlerrm = p_msg; end $f$;
grant execute on function denied_as(text, text) to anon, authenticated;

set role anon;
set test.uid = '';
select t('an anonymous caller cannot read who posted a display',
  denied_as('select created_by from displays', 'permission denied for table displays'));
select t('an anonymous caller cannot read who owns a display',
  denied_as('select owner_id from displays', 'permission denied for table displays'));
select t('an anonymous caller cannot find displays by poster',
  denied_as('select id from displays where created_by = ''c2300001-0000-4000-a000-000000000001''', 'permission denied for table displays'));
select t('an anonymous caller cannot read who added a photo',
  denied_as('select user_id from photos', 'permission denied for table photos'));
select t('an anonymous caller cannot read who wrote a comment',
  denied_as('select user_id from comments', 'permission denied for table comments'));
select t('an anonymous caller still reads the rest of a live display, with whether its owner listed it',
  (select owner_listed from displays where slug = 'hide-home') and not (select owner_listed from displays where slug = 'hide-seen'));

set role authenticated;
set test.uid = 'c2300003-0000-4000-a000-000000000003';
select t('a signed-in caller cannot read who posted a display',
  denied_as('select created_by from displays', 'permission denied for table displays'));
select t('a signed-in caller cannot read who owns a display',
  denied_as('select owner_id from displays', 'permission denied for table displays'));
select t('a signed-in caller cannot read who added a photo',
  denied_as('select user_id from photos', 'permission denied for table photos'));
select t('a signed-in caller cannot read who wrote a comment',
  denied_as('select user_id from comments', 'permission denied for table comments'));
select t('a whole-row read of displays is refused, so * cannot reveal the poster',
  denied_as('select * from displays', 'permission denied for table displays'));

-- The app's map and list calls still work for both roles, including the owner-listed filter.
set role anon;
set test.uid = '';
select t('the map lists only owner-listed displays when asked',
  (select array_agg(slug order by slug) from displays_in_bbox(-95.51, 43.99, -95.49, 44.01, p_owner => true)) = array['hide-home']);
select t('the nearby list keeps its owner-listed filter',
  (select array_agg(slug order by slug) from nearby_displays(-95.5, 44.0, 1, p_owner => true)) = array['hide-home']);
select t('trending still runs for an anonymous caller',
  (select count(*) from trending_near(-95.5, 44.0, 1, p_owner => true)) = 0);
select t('the heat map keeps its owner-listed filter',
  (select sum(n) from display_heat(-95.51, 43.99, -95.49, 44.01, 0.01, p_owner => true)) = 1);

select t('an anonymous display panel shows the place''s poster and photo, never their id',
  (select d ->> 'poster' = 'hide_poster' and jsonb_array_length(d -> 'photos') = 1 and not d ? 'created_by'
   from display_detail('hide-seen') d));
select t('an owner-listed home names nobody and is not the anonymous caller''s',
  (select d ->> 'poster' is null and (d ->> 'owner_listed')::boolean and not (d ->> 'owner')::boolean and d ->> 'mine' is distinct from 'true'
   from display_detail('hide-home') d));
select t('the owner''s comment on their home carries no name or id',
  (select c ->> 'handle' is null and c ->> 'user_id' is null and (c ->> 'by_owner')::boolean
   from display_detail('hide-home') d, jsonb_array_elements(d -> 'comments') c));
select t('a pending display stays hidden from an anonymous caller',
  display_detail('hide-wait') is null);
select t('a profile lists a person''s places but never the home they listed',
  (select jsonb_array_length(p -> 'displays') = 0 from profile_detail('hide_owner') p)
  and (select array_agg(x ->> 'slug') = array['hide-seen'] from profile_detail('hide_poster') p, jsonb_array_elements(p -> 'displays') x));

set role authenticated;
set test.uid = 'c2300001-0000-4000-a000-000000000001';
select t('the owner sees their home as theirs',
  (select (d ->> 'owner')::boolean and (d ->> 'mine')::boolean from display_detail('hide-home') d));
select t('the owner sees their own home on their profile',
  (select array_agg(x ->> 'slug') = array['hide-home'] from profile_detail('hide_owner') p, jsonb_array_elements(p -> 'displays') x));

set test.uid = 'c2300002-0000-4000-a000-000000000002';
select t('a poster still opens their own pending display',
  (select (d ->> 'mine')::boolean from display_detail('hide-wait') d));
select t('a poster''s profile shows them their pending display',
  (select count(*) = 2 from profile_detail('hide_poster') p, jsonb_array_elements(p -> 'displays') x));
select t('a poster does not see another person''s pending photo',
  (select jsonb_array_length(d -> 'photos') = 1 from display_detail('hide-seen') d));

set test.uid = 'c2300003-0000-4000-a000-000000000003';
select t('an uploader sees their own pending photo, marked pending',
  (select count(*) = 1 from display_detail('hide-seen') d, jsonb_array_elements(d -> 'photos') p where (p ->> 'pending')::boolean));
delete from comments where body = 'Lovely hide';
select t('a visitor can still delete their own comment', not exists (select 1 from comments where body = 'Lovely hide'));
select t('a visitor can still comment',
  not fails($$ insert into comments (display_id, user_id, body)
                   select id, 'c2300003-0000-4000-a000-000000000003', 'Again' from displays where slug = 'hide-seen' $$));

set test.uid = 'c2300004-0000-4000-a000-000000000004';
select t('a person who blocked the poster no longer sees their display',
  display_detail('hide-seen') is null);
select t('a person who blocked the poster does not see their places on the profile',
  (select jsonb_array_length(p -> 'displays') = 0 from profile_detail('hide_poster') p));
select t('a person who blocked the poster does not see their comment on another display',
  (select count(*) = 0 from comments where body = 'Thanks'));

set test.uid = 'c2300009-0000-4000-a000-000000000009';
select t('a moderator opens a pending display',
  (select d ->> 'title' = 'Waiting Place' from display_detail('hide-wait') d));

-- A block never hides a home or what its owner adds to it, so comparing before and after a block cannot
-- show whose home it is. V blocks O, the owner of Our Home.
reset role;
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, 'c2300001-0000-4000-a000-000000000001', 'x/o.jpg', 'x/o_t.jpg', 'approved' from displays where slug = 'hide-home';
insert into user_blocks (blocker_id, blocked_id) values
  ('c2300003-0000-4000-a000-000000000003', 'c2300001-0000-4000-a000-000000000001');
set role authenticated;
set test.uid = 'c2300003-0000-4000-a000-000000000003';
select t('a person who blocked a home''s owner still sees the home on the map, in the panel and on routes',
  exists (select 1 from displays where slug = 'hide-home')
  and exists (select 1 from displays_in_bbox(-95.51, 43.99, -95.49, 44.01) where slug = 'hide-home')
  and display_detail('hide-home') is not null
  and exists (select 1 from route_candidates('{"type":"Point","coordinates":[-95.5,44.0]}', 1000) where slug = 'hide-home'));
select t('and still sees the owner''s photo and unnamed comment there',
  exists (select 1 from photos where path_full = 'x/o.jpg') and exists (select 1 from comments where body = 'Come by')
  and (select jsonb_array_length(d -> 'photos') = 1 and jsonb_array_length(d -> 'comments') = 1 from display_detail('hide-home') d));

-- "My house": V posts their own home. It names nobody, before any claim.
select slug as myhouse from create_display('Our Lights', '', -95.6000, 44.1000, '9 Home St', 'Hideton', null, '{}', null, 'christmas', 'pin', true) \gset
select t('a "My house" post is the poster''s own, though not claimed',
  (select (d ->> 'mine')::boolean and not (d ->> 'owner_listed')::boolean from display_detail(:'myhouse') d));
reset role;
insert into comments (display_id, user_id, body) select id, 'c2300003-0000-4000-a000-000000000003', 'Welcome all' from displays where slug = :'myhouse';
set role anon;
set test.uid = '';
select t('a "My house" post never names its poster',
  (select d ->> 'poster' is null from display_detail(:'myhouse') d));
select t('the poster''s comment on their own house carries no name or id',
  (select c ->> 'handle' is null and c ->> 'user_id' is null and (c ->> 'by_owner')::boolean
   from display_detail(:'myhouse') d, jsonb_array_elements(d -> 'comments') c));
select t('a "My house" post stays off the poster''s public profile',
  not exists (select 1 from profiles pr, profile_detail(pr.handle) p, jsonb_array_elements(p -> 'displays') x
              where pr.id = 'c2300003-0000-4000-a000-000000000003' and x ->> 'slug' = :'myhouse'));
reset role;
insert into user_blocks (blocker_id, blocked_id) values
  ('c2300001-0000-4000-a000-000000000001', 'c2300004-0000-4000-a000-000000000004'),
  ('c2300003-0000-4000-a000-000000000003', 'c2300004-0000-4000-a000-000000000004'),
  ('c2300002-0000-4000-a000-000000000002', 'c2300009-0000-4000-a000-000000000009');
set role authenticated;
set test.uid = 'c2300004-0000-4000-a000-000000000004';
select t('someone a home''s owner blocked gets no different answer about the home, so the block cannot find it',
  not blocked_by_display((select id from displays where slug = 'hide-home'))
  and not blocked_by_display((select id from displays where slug = :'myhouse')));
select t('and may comment on and follow it like anyone, which the owner can delete or report',
  not denied_as(format('insert into comments (display_id, user_id, body) values (%L, auth.uid(), %L)',
                       (select id from displays where slug = 'hide-home'), 'Pretty'), '')
  and not denied_as(format('insert into comments (display_id, user_id, body) values (%L, auth.uid(), %L)',
                           (select id from displays where slug = :'myhouse'), 'Pretty'), '')
  and not denied_as(format('insert into display_follows (display_id, user_id) values (%L, auth.uid())',
                           (select id from displays where slug = 'hide-home')), ''));
set test.uid = 'c2300009-0000-4000-a000-000000000009';
select t('a block still stops comments on a place someone saw, whose poster is public',
  blocked_by_display((select id from displays where slug = 'hide-seen'))
  and denied_as(format('insert into comments (display_id, user_id, body) values (%L, auth.uid(), %L)',
                       (select id from displays where slug = 'hide-seen'), 'x'),
                'new row violates row-level security policy "no comments where blocked" for table "comments"'));
reset role;
delete from comments where body = 'Pretty';
delete from display_follows where user_id = 'c2300004-0000-4000-a000-000000000004';
insert into display_follows (display_id, user_id) select id, 'c2300004-0000-4000-a000-000000000004' from displays where slug = :'myhouse';
-- V already blocked B; block again so the block's clean-up runs with the follow in place.
delete from user_blocks where blocker_id = 'c2300003-0000-4000-a000-000000000003' and blocked_id = 'c2300004-0000-4000-a000-000000000004';
insert into user_blocks (blocker_id, blocked_id) values ('c2300003-0000-4000-a000-000000000003', 'c2300004-0000-4000-a000-000000000004');
select t('a block keeps the blocked person''s follow of the blocker''s home, so comparing follows cannot find it',
  exists (select 1 from display_follows f join displays d on d.id = f.display_id
          where d.slug = :'myhouse' and f.user_id = 'c2300004-0000-4000-a000-000000000004'));
delete from display_follows where user_id = 'c2300004-0000-4000-a000-000000000004';
set role authenticated;
set test.uid = 'c2300004-0000-4000-a000-000000000004';
select t('nobody but its poster can claim a "My house" post, so a claim never names the poster',
  denied_as(format('select request_claim(%L, %L)', (select id from displays where slug = :'myhouse'),
                   auth.uid() || '/' || (select id from displays where slug = :'myhouse') || '/c.jpg'),
            'This listing cannot be claimed'));
reset role;
set role authenticated;
set test.uid = 'c2300003-0000-4000-a000-000000000003';
select t('the poster still gets Delete on their own unnamed comment',
  (select (c ->> 'mine')::boolean from display_detail(:'myhouse') d, jsonb_array_elements(d -> 'comments') c));
set role anon;
set test.uid = '';
select t('a place someone saw still names its poster',
  (select d ->> 'poster' = 'hide_poster' from display_detail('hide-seen') d));
reset role;
insert into user_blocks (blocker_id, blocked_id) values
  ('c2300002-0000-4000-a000-000000000002', 'c2300003-0000-4000-a000-000000000003');
set role authenticated;
set test.uid = 'c2300002-0000-4000-a000-000000000002';
select t('blocking the poster of a "My house" post leaves the house and their comment there',
  (select jsonb_array_length(d -> 'comments') = 1 from display_detail(:'myhouse') d));

-- New photo files sit under a folder that does not start with, or contain, the uploader's id.
set test.uid = 'c2300003-0000-4000-a000-000000000003';
create temp table folders as
  select (select id from displays where slug = 'hide-seen') as display_id,
         photo_folder((select id::text from displays where slug = 'hide-seen')) as seen,
         photo_folder((select id::text from displays where slug = 'hide-home')) as home;
select t('a photo folder never contains the uploader''s id',
  (select seen !~ 'c2300003' and length(seen) >= 32 from folders));
select t('a person gets a different folder on each display',
  (select seen <> home from folders));
select t('a photo under the uploader''s id is refused',
  denied_as(format('select add_photo(%L, %L, %L)', (select display_id from folders),
    'c2300003-0000-4000-a000-000000000003/' || (select display_id from folders) || '/a.jpg',
    'c2300003-0000-4000-a000-000000000003/' || (select display_id from folders) || '/a_t.jpg'), 'invalid photo path'));
select t('a photo under someone else''s folder is refused',
  denied_as(format('select add_photo(%L, %L, %L)', (select display_id from folders),
    (select display_id from folders) || '/' || md5('other') || '/a.jpg',
    (select display_id from folders) || '/' || md5('other') || '/a_t.jpg'), 'invalid photo path'));
select t('a photo under the display and the person''s own folder is added',
  (select add_photo(display_id, display_id || '/' || seen || '/a.jpg', display_id || '/' || seen || '/a_t.jpg') is not null from folders));
set test.uid = 'c2300002-0000-4000-a000-000000000002';
select t('another person gets another folder on the same display',
  (select photo_folder(display_id::text) <> seen from folders));
set test.uid = '';
select t('a signed-out caller has no photo folder',
  (select photo_folder(display_id::text) is null from folders));
select t('nobody can read the key behind the folders',
  denied_as('select * from photo_folder_key', 'permission denied for table photo_folder_key'));
reset role;

-- A claim leaves everything written before it as it was: B comments on a place, then B's claim on it is
-- approved. O blocked B. Only what B writes after the claim goes unnamed and passes O's block.
update profiles set handle = 'hide_claimer' where id = 'c2300004-0000-4000-a000-000000000004';
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, status) values
  ('hide-claimed', 'christmas', season_year(), 'Claimed Place', st_point(-95.7000, 44.2000, 4326)::geography, '4 Hide St', 'Hideton', '56001', 'pin', '{}',
   'c2300002-0000-4000-a000-000000000002', 'live');
insert into comments (display_id, user_id, body) select id, 'c2300004-0000-4000-a000-000000000004', 'Before claim' from displays where slug = 'hide-claimed';
set role anon;
set test.uid = '';
select c as before_claim from display_detail('hide-claimed') d, jsonb_array_elements(d -> 'comments') c \gset
reset role;
set test.uid = 'c2300004-0000-4000-a000-000000000004';
insert into owner_claims (display_id, user_id, photo_path, code)
  select id, 'c2300004-0000-4000-a000-000000000004', 'c2300004-0000-4000-a000-000000000004/' || id || '/c.jpg', claim_code(id)
  from displays where slug = 'hide-claimed'
  returning id as claim_id \gset
set role authenticated;
set test.uid = 'c2300009-0000-4000-a000-000000000009';
select admin_set_claim(:claim_id, true);
reset role;
insert into comments (display_id, user_id, body) select id, 'c2300004-0000-4000-a000-000000000004', 'After claim' from displays where slug = 'hide-claimed';
set role anon;
set test.uid = '';
select t('a comment written before a claim looks the same after the claim is approved',
  (select c = :'before_claim'::jsonb and c ->> 'handle' = 'hide_claimer' and not (c ->> 'by_owner')::boolean
   from display_detail('hide-claimed') d, jsonb_array_elements(d -> 'comments') c where c ->> 'body' = 'Before claim'));
select t('the new owner''s comment after the claim carries no name or id',
  (select c ->> 'handle' is null and c ->> 'user_id' is null and (c ->> 'by_owner')::boolean
   from display_detail('hide-claimed') d, jsonb_array_elements(d -> 'comments') c where c ->> 'body' = 'After claim'));
set role authenticated;
set test.uid = 'c2300001-0000-4000-a000-000000000001';
select t('someone who blocked the new owner still does not see what they wrote before the claim, only what came after',
  (select array_agg(c ->> 'body') = array['After claim'] from display_detail('hide-claimed') d, jsonb_array_elements(d -> 'comments') c)
  and (select array_agg(body) = array['After claim'] from comments
       where display_id = (select id from displays where slug = 'hide-claimed')));
reset role;

-- No function the API roles may run takes a person together with a display, photo or comment and answers
-- from who posted or owns it: that pair is exactly the question "is this their home?". A poster column compared
-- only with the caller's own auth.uid() names nobody else, so it does not count.
create temp view home_readers as
  select p.oid::regprocedure::text as fn,
         coalesce(array_to_string(p.proargnames, ' '), '') as names,
         (select count(*) from unnest(p.proargtypes::oid[]) a where a = 'uuid'::regtype) as uuids
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
    and regexp_replace(p.prosrc, '\m(owner_id|created_by|user_id)\s*=\s*auth\.uid\(\)|auth\.uid\(\)\s*=\s*\w*\.?(owner_id|created_by|user_id)\M', '', 'g')
        ~ '\m(owner_id|created_by|user_id|home_of|home_photo|home_comment|owner_since)\M';
select t('no function the API may run pairs a person''s id with a display, photo or comment and reads who posted or owns it',
  exists (select 1 from home_readers where fn = 'display_detail(text)')
  and not exists (select 1 from home_readers
                  where uuids > 1
                     or (names ~ '(user|person|profile|handle|uid|owner|poster|who)'
                         and names ~ '(display|photo|comment|slug|place)')));
select t('the API roles cannot read displays.home_of, self_listed or owner_since',
  not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['home_of', 'self_listed', 'owner_since']) c
              where has_column_privilege(r, 'public.displays', c, 'select')));

-- V's own "My house" post: V's claim on it keeps owner_since, so V's comment there stays unnamed.
set role anon;
set test.uid = '';
select c as myhouse_comment from display_detail(:'myhouse') d, jsonb_array_elements(d -> 'comments') c \gset
reset role;
set test.uid = 'c2300003-0000-4000-a000-000000000003';
insert into owner_claims (display_id, user_id, photo_path, code)
  select id, 'c2300003-0000-4000-a000-000000000003', 'c2300003-0000-4000-a000-000000000003/' || id || '/c.jpg', claim_code(id)
  from displays where slug = :'myhouse'
  returning id as own_claim \gset
set role authenticated;
set test.uid = 'c2300009-0000-4000-a000-000000000009';
select admin_set_claim(:own_claim, true);
set role anon;
set test.uid = '';
select t('claiming one''s own "My house" post leaves one''s comments there unnamed, as before',
  (select c = :'myhouse_comment'::jsonb and c ->> 'handle' is null
   from display_detail(:'myhouse') d, jsonb_array_elements(d -> 'comments') c));

-- When ownership ends, owner_since clears and what the former owner writes carries their name again.
reset role;
update displays set owner_id = null where slug = 'hide-claimed';
insert into comments (display_id, user_id, body) select id, 'c2300004-0000-4000-a000-000000000004', 'No longer mine' from displays where slug = 'hide-claimed';
set role anon;
select t('when ownership ends, the former owner''s new comment names them',
  (select c ->> 'handle' = 'hide_claimer' and not (c ->> 'by_owner')::boolean
       from display_detail('hide-claimed') d, jsonb_array_elements(d -> 'comments') c where c ->> 'body' = 'No longer mine'));
reset role;
select t('and owner_since is cleared on the row', (select owner_since is null from displays where slug = 'hide-claimed'));
-- A back-dated row's home starts when the row does.
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, owner_id, status, created_at) values
  ('hide-old', 'christmas', season_year(), 'Old Home', st_point(-95.8000, 44.3000, 4326)::geography, '5 Hide St', 'Hideton', '56001', 'pin', '{}',
   'c2300001-0000-4000-a000-000000000001', 'c2300001-0000-4000-a000-000000000001', 'live', now() - interval '10 days');
select t('a back-dated home''s owner_since is its created time',
  (select owner_since = created_at from displays where slug = 'hide-old'));

-- A row naming another person gets the same refusal whoever they are, so no error tells who owns a home.
create temp table reply_probe as
  select d.id as display_id, c.id as comment_id from displays d join comments c on c.display_id = d.id
  where d.slug = 'hide-home' and c.reply_to is null limit 1;
grant select on reply_probe to anon, authenticated;
create function probe_reply(p_user uuid) returns text language plpgsql as $f$
begin
  insert into comments (display_id, user_id, body, reply_to)
    select display_id, p_user, 'probe', comment_id from reply_probe;
  return 'inserted';
exception when others then return sqlstate || ' ' || sqlerrm;
end $f$;
grant execute on function probe_reply(uuid) to anon, authenticated;
set role anon;
set test.uid = '';
select t('a signed-out reply naming the owner or a stranger gets the same refusal',
  probe_reply('c2300001-0000-4000-a000-000000000001') = probe_reply('c2300002-0000-4000-a000-000000000002')
  and probe_reply('c2300001-0000-4000-a000-000000000001') like '42501 %');
set role authenticated;
set test.uid = 'c2300003-0000-4000-a000-000000000003';
select t('a signed-in reply naming the owner or a stranger gets the same refusal',
  probe_reply('c2300001-0000-4000-a000-000000000001') = probe_reply('c2300002-0000-4000-a000-000000000002')
  and probe_reply('c2300001-0000-4000-a000-000000000001') like '42501 %');
reset role;
