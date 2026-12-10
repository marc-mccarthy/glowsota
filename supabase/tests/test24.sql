\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Account deletion. A deletes their account. A posted and owns gone-home; A posted gone-owned, which H
-- claimed; A posted gone-asked, which H asked to have removed as their home; B posted gone-stays. M moderates.
insert into auth.users (id) values
  ('c2400001-0000-4000-a000-000000000001'), ('c2400002-0000-4000-a000-000000000002'),
  ('c2400003-0000-4000-a000-000000000003'), ('c2400009-0000-4000-a000-000000000009');
update profiles set handle = 'gone_owner' where id = 'c2400003-0000-4000-a000-000000000003';
update profiles set trust_level = 2 where id = 'c2400009-0000-4000-a000-000000000009';
insert into displays (id, slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, owner_id, status) values
  ('c24d0001-0000-4000-a000-000000000001', 'gone-home', 'christmas', season_year(), 'A Home', st_point(-95.6000, 44.1000, 4326)::geography,
   '1 Gone St', 'Goneton', '56001', 'pin', '{}', 'c2400001-0000-4000-a000-000000000001', 'c2400001-0000-4000-a000-000000000001', 'live'),
  ('c24d0002-0000-4000-a000-000000000002', 'gone-owned', 'christmas', season_year(), 'Owned Place', st_point(-95.6010, 44.1000, 4326)::geography,
   '2 Gone St', 'Goneton', '56001', 'pin', '{}', 'c2400001-0000-4000-a000-000000000001', 'c2400003-0000-4000-a000-000000000003', 'live'),
  ('c24d0003-0000-4000-a000-000000000003', 'gone-stays', 'christmas', season_year(), 'B Place', st_point(-95.6020, 44.1000, 4326)::geography,
   '3 Gone St', 'Goneton', '56001', 'pin', '{}', 'c2400002-0000-4000-a000-000000000002', null, 'live'),
  ('c24d0004-0000-4000-a000-000000000004', 'gone-asked', 'christmas', season_year(), 'Asked Place', st_point(-95.6500, 44.1500, 4326)::geography,
   '4 Gone St', 'Goneton', '56001', 'pin', '{}', 'c2400001-0000-4000-a000-000000000001', null, 'hidden');
update displays set owner_since = now() - interval '5 days' where id = 'c24d0002-0000-4000-a000-000000000002';
insert into photos (display_id, user_id, path_full, path_thumb, moderation) values
  ('c24d0001-0000-4000-a000-000000000001', 'c2400001-0000-4000-a000-000000000001', 'c24d0001-0000-4000-a000-000000000001/k/a.jpg', 'c24d0001-0000-4000-a000-000000000001/k/a_t.jpg', 'approved'),
  ('c24d0001-0000-4000-a000-000000000001', 'c2400002-0000-4000-a000-000000000002', 'c24d0001-0000-4000-a000-000000000001/j/b.jpg', 'c24d0001-0000-4000-a000-000000000001/j/b_t.jpg', 'pending'),
  ('c24d0001-0000-4000-a000-000000000001', 'c2400002-0000-4000-a000-000000000002', 'demo/x.jpg', 'demo/x_t.jpg', 'approved'),
  ('c24d0002-0000-4000-a000-000000000002', 'c2400001-0000-4000-a000-000000000001', 'c24d0002-0000-4000-a000-000000000002/k/a.jpg', 'c24d0002-0000-4000-a000-000000000002/k/a_t.jpg', 'approved'),
  ('c24d0002-0000-4000-a000-000000000002', 'c2400003-0000-4000-a000-000000000003', 'c24d0002-0000-4000-a000-000000000002/h/h.jpg', 'c24d0002-0000-4000-a000-000000000002/h/h_t.jpg', 'approved'),
  ('c24d0003-0000-4000-a000-000000000003', 'c2400001-0000-4000-a000-000000000001', 'c2400001-0000-4000-a000-000000000001/c24d0003-0000-4000-a000-000000000003/old.jpg',
   'c2400001-0000-4000-a000-000000000001/c24d0003-0000-4000-a000-000000000003/old_t.jpg', 'approved'),
  ('c24d0003-0000-4000-a000-000000000003', 'c2400002-0000-4000-a000-000000000002', 'c24d0003-0000-4000-a000-000000000003/j/keep.jpg', 'c24d0003-0000-4000-a000-000000000003/j/keep_t.jpg', 'approved');
insert into comments (display_id, user_id, body) values
  ('c24d0001-0000-4000-a000-000000000001', 'c2400002-0000-4000-a000-000000000002', 'B on A home'),
  ('c24d0002-0000-4000-a000-000000000002', 'c2400003-0000-4000-a000-000000000003', 'H on own place'),
  ('c24d0003-0000-4000-a000-000000000003', 'c2400001-0000-4000-a000-000000000001', 'A on B place'),
  ('c24d0003-0000-4000-a000-000000000003', 'c2400002-0000-4000-a000-000000000002', 'B on B place');
insert into likes (display_id, user_id) values ('c24d0003-0000-4000-a000-000000000003', 'c2400001-0000-4000-a000-000000000001');
insert into saves (display_id, user_id) values ('c24d0003-0000-4000-a000-000000000003', 'c2400001-0000-4000-a000-000000000001');
insert into checkins (display_id, user_id, state) values ('c24d0003-0000-4000-a000-000000000003', 'c2400001-0000-4000-a000-000000000001', 'lit');
insert into homes (user_id, lng, lat) values ('c2400001-0000-4000-a000-000000000001', -95.6, 44.1);
insert into display_follows (display_id, user_id) values ('c24d0003-0000-4000-a000-000000000003', 'c2400001-0000-4000-a000-000000000001');
insert into user_follows (follower_id, followed_id) values ('c2400001-0000-4000-a000-000000000001', 'c2400002-0000-4000-a000-000000000002'),
  ('c2400002-0000-4000-a000-000000000002', 'c2400001-0000-4000-a000-000000000001');
insert into tours (created_by, name, travel, stops, start) values
  ('c2400001-0000-4000-a000-000000000001', 'A tour', 'drive', '[{"kind": "display", "id": "c24d0003-0000-4000-a000-000000000003"}]',
   st_point(-95.6020, 44.1000, 4326)::geography);
insert into owner_claims (display_id, user_id, photo_path, code) values
  ('c24d0003-0000-4000-a000-000000000003', 'c2400001-0000-4000-a000-000000000001',
   'c2400001-0000-4000-a000-000000000001/c24d0003-0000-4000-a000-000000000003/c.jpg', 'X'),
  ('c24d0001-0000-4000-a000-000000000001', 'c2400002-0000-4000-a000-000000000002',
   'c2400002-0000-4000-a000-000000000002/c24d0001-0000-4000-a000-000000000001/c.jpg', 'Y');
insert into reports (reporter_id, target_type, target_id, reason) values
  ('c2400002-0000-4000-a000-000000000002', 'user', 'c2400001-0000-4000-a000-000000000001', 'spam'),
  ('c2400002-0000-4000-a000-000000000002', 'display', 'c24d0001-0000-4000-a000-000000000001', 'spam'),
  ('c2400002-0000-4000-a000-000000000002', 'display', 'c24d0002-0000-4000-a000-000000000002', 'not_lit_up'),
  ('c2400002-0000-4000-a000-000000000002', 'display', 'c24d0003-0000-4000-a000-000000000003', 'spam'),
  ('c2400003-0000-4000-a000-000000000003', 'display', 'c24d0004-0000-4000-a000-000000000004', 'my_home_remove'),
  ('c2400001-0000-4000-a000-000000000001', 'display', 'c24d0003-0000-4000-a000-000000000003', 'my_home_remove'),
  ('c2400001-0000-4000-a000-000000000001', 'display', 'c24d0003-0000-4000-a000-000000000003', 'not_lit_up');
insert into reports (reporter_id, target_type, target_id, reason)
  select 'c2400002-0000-4000-a000-000000000002'::uuid, 'photo', id::text, 'offensive' from photos where path_full like 'c2400001-%/old.jpg'
  union all
  select 'c2400002-0000-4000-a000-000000000002'::uuid, 'comment', id::text, 'offensive' from comments where body in ('A on B place', 'B on A home');
insert into location_optouts (location, address) values (st_point(-95.7, 44.2, 4326)::geography, 'gone test opt-out');

set role anon;
set test.uid = '';
select t('a signed-out caller cannot run account deletion', fails($$ select delete_my_account() $$));
select t('a signed-out caller cannot list account files', fails($$ select * from my_account_files() $$));
select t('a signed-out caller cannot read the file trash', fails($$ select * from file_trash $$));

set role authenticated;
set test.uid = '';
select t('no account, no files', (select count(*) = 0 from my_account_files()));
select t('no account, no deletion', fails($$ select delete_my_account() $$));

set test.uid = 'c2400002-0000-4000-a000-000000000002';
select t('B''s list has only B''s own photos and claim photo, wherever they are',
  (select array_agg(bucket || ':' || path order by bucket, path collate "C") from my_account_files()) = array[
    'claims:c2400002-0000-4000-a000-000000000002/c24d0001-0000-4000-a000-000000000001/c.jpg',
    'photos:c24d0001-0000-4000-a000-000000000001/j/b.jpg',
    'photos:c24d0001-0000-4000-a000-000000000001/j/b_t.jpg',
    'photos:c24d0003-0000-4000-a000-000000000003/j/keep.jpg',
    'photos:c24d0003-0000-4000-a000-000000000003/j/keep_t.jpg']);
select t('a signed-in caller cannot read the file trash', fails($$ select * from file_trash $$));
select t('only moderators take files from the trash', fails($$ select admin_take_trash('photos') $$));

set test.uid = 'c2400001-0000-4000-a000-000000000001';
select t('A''s list has A''s photos and claim photo, never other people''s photos or the demo pool',
  (select array_agg(bucket || ':' || path order by bucket, path collate "C") from my_account_files()) = array[
    'claims:c2400001-0000-4000-a000-000000000001/c24d0003-0000-4000-a000-000000000003/c.jpg',
    'photos:c2400001-0000-4000-a000-000000000001/c24d0003-0000-4000-a000-000000000003/old.jpg',
    'photos:c2400001-0000-4000-a000-000000000001/c24d0003-0000-4000-a000-000000000003/old_t.jpg',
    'photos:c24d0001-0000-4000-a000-000000000001/k/a.jpg',
    'photos:c24d0001-0000-4000-a000-000000000001/k/a_t.jpg',
    'photos:c24d0002-0000-4000-a000-000000000002/k/a.jpg',
    'photos:c24d0002-0000-4000-a000-000000000002/k/a_t.jpg']);

select delete_my_account();
reset role;
select t('the account and profile are gone',
  not exists (select 1 from auth.users where id = 'c2400001-0000-4000-a000-000000000001')
  and not exists (select 1 from profiles where id = 'c2400001-0000-4000-a000-000000000001'));
select t('the display A posted and owned is gone, with everyone''s photos, comments and claims on it',
  not exists (select 1 from displays where id = 'c24d0001-0000-4000-a000-000000000001')
  and not exists (select 1 from photos where display_id = 'c24d0001-0000-4000-a000-000000000001')
  and not exists (select 1 from comments where body = 'B on A home')
  and not exists (select 1 from owner_claims where display_id = 'c24d0001-0000-4000-a000-000000000001'));
select t('other people''s files on it wait in the trash, without the demo pool',
  (select array_agg(bucket || ':' || path order by bucket, path collate "C") from file_trash where path like '%c24d0001%') = array[
    'claims:c2400002-0000-4000-a000-000000000002/c24d0001-0000-4000-a000-000000000001/c.jpg',
    'photos:c24d0001-0000-4000-a000-000000000001/j/b.jpg',
    'photos:c24d0001-0000-4000-a000-000000000001/j/b_t.jpg']
  and not exists (select 1 from file_trash where path like 'demo/%'));
select t('a display A posted that H owns passes to H, live, with H''s photo and comment, and H''s home start unchanged',
  (select created_by = 'c2400003-0000-4000-a000-000000000003' and owner_id = created_by and status = 'live'
          and owner_since < now() - interval '4 days'
   from displays where id = 'c24d0002-0000-4000-a000-000000000002')
  and exists (select 1 from photos where path_full like 'c24d0002-%/h/h.jpg')
  and not exists (select 1 from photos where path_full like 'c24d0002-%/k/a.jpg')
  and exists (select 1 from comments where body = 'H on own place')
  and not exists (select 1 from file_trash where path like 'c24d0002-%'));
set role anon;
set test.uid = '';
select t('the passed-on home stays off its owner''s profile',
  (select jsonb_array_length(profile_detail('gone_owner') -> 'displays') = 0));
reset role;
select t('a display that goes while a "remove my home" request waits leaves its address opted out',
  not exists (select 1 from displays where id = 'c24d0004-0000-4000-a000-000000000004')
  and exists (select 1 from location_optouts where address = '4 Gone St'));
select t('A''s photo, comment, star, save, check-in, follow and claim on B''s place are gone',
  (select count(*) = 1 from photos where display_id = 'c24d0003-0000-4000-a000-000000000003')
  and not exists (select 1 from comments where body = 'A on B place')
  and not exists (select 1 from likes where user_id = 'c2400001-0000-4000-a000-000000000001')
  and not exists (select 1 from saves where user_id = 'c2400001-0000-4000-a000-000000000001')
  and not exists (select 1 from checkins where user_id = 'c2400001-0000-4000-a000-000000000001')
  and not exists (select 1 from display_follows where user_id = 'c2400001-0000-4000-a000-000000000001')
  and not exists (select 1 from owner_claims where user_id = 'c2400001-0000-4000-a000-000000000001'));
select t('A''s home, tours and follows are gone',
  not exists (select 1 from homes where user_id = 'c2400001-0000-4000-a000-000000000001')
  and not exists (select 1 from tours where created_by = 'c2400001-0000-4000-a000-000000000001')
  and not exists (select 1 from user_follows where 'c2400001-0000-4000-a000-000000000001' in (follower_id, followed_id)));
select t('the star count on B''s place drops with A''s star',
  (select like_count = 0 from displays where id = 'c24d0003-0000-4000-a000-000000000003'));
select t('reports about A and A''s gone posts are gone; reports about B''s place and the passed-on home stay',
  (select array_agg(target_id || ' ' || reason order by target_id, reason) from reports where reporter_id = 'c2400002-0000-4000-a000-000000000002')
  = array['c24d0002-0000-4000-a000-000000000002 not_lit_up', 'c24d0003-0000-4000-a000-000000000003 spam']);
select t('A''s waiting "remove my home" request stays with no sender; A''s other reports are gone',
  (select array_agg(reason) from reports where reporter_id is null and target_id = 'c24d0003-0000-4000-a000-000000000003')
  = array['my_home_remove']
  and not exists (select 1 from reports where reason = 'not_lit_up' and target_id = 'c24d0003-0000-4000-a000-000000000003'));
select t('B, B''s place, B''s own photo and comment, and earlier opt-outs stay',
  exists (select 1 from profiles where id = 'c2400002-0000-4000-a000-000000000002')
  and exists (select 1 from photos where path_full = 'c24d0003-0000-4000-a000-000000000003/j/keep.jpg')
  and exists (select 1 from comments where body = 'B on B place')
  and exists (select 1 from location_optouts where address = 'gone test opt-out'));

set role authenticated;
set test.uid = 'c2400009-0000-4000-a000-000000000009';
select t('the moderators'' queue shows the request with no sender, and one trash item per bucket',
  exists (select 1 from admin_queue() where kind = 'report' and title = 'my_home_remove' and reporter = 'a deleted account'
          and display_id = 'c24d0003-0000-4000-a000-000000000003')
  and (select array_agg(id || ' ' || detail order by id) from admin_queue() where kind = 'trash')
      = array['claims 1 files in claims. Delete them (100 at a time).', 'photos 2 files in photos. Delete them (100 at a time).']);
select t('a moderator takes a bucket''s files from the trash', array_length(admin_take_trash('photos'), 1) = 2);
select t('taken files are not handed out again, and leave the queue',
  admin_take_trash('photos') = '{}' and not exists (select 1 from admin_queue() where kind = 'trash' and id = 'photos'));
reset role;

delete from file_trash where path like '%c24d000%';
delete from reports where target_id like 'c24%';
delete from location_optouts where address in ('gone test opt-out', '4 Gone St');
delete from displays where id::text like 'c24d000%';
delete from auth.users where id::text like 'c24000%';
