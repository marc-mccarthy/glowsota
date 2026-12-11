\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Claim queue wording (0047): a claim a ban turned down reaches the queue for its photo's deletion and says the
-- sender was banned; a claim turned down when its listing left the map still says so.
insert into auth.users (id) values
  ('c3800001-0000-4000-a000-000000000001'), ('c3800002-0000-4000-a000-000000000002'),
  ('c3800003-0000-4000-a000-000000000003');
update profiles set trust_level = 2 where id = 'c3800001-0000-4000-a000-000000000001';
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('cq38-a', 'christmas', season_year(), 'Claimqueue One', st_point(-103.8000, 41.8000, 4326)::geography, '1 Cq St',
   'Cqton, WI', 'c3800001-0000-4000-a000-000000000001', 'live'),
  ('cq38-b', 'christmas', season_year(), 'Claimqueue Two', st_point(-103.8020, 41.8000, 4326)::geography, '2 Cq St',
   'Cqton, WI', 'c3800001-0000-4000-a000-000000000001', 'live');
insert into owner_claims (display_id, user_id, photo_path, code, status)
  select id, 'c3800002-0000-4000-a000-000000000002', 'c3800002/x.jpg', 'ABC123', 'pending' from displays where slug = 'cq38-a';
insert into owner_claims (display_id, user_id, photo_path, code, status)
  select id, 'c3800003-0000-4000-a000-000000000003', 'c3800003/y.jpg', 'DEF456', 'pending' from displays where slug = 'cq38-b';

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c3800001-0000-4000-a000-000000000001';
select admin_ban('user', 'c3800002-0000-4000-a000-000000000002');
select admin_set_display((select id from displays where slug = 'cq38-b'), 'hidden');
create temp table q38 as select kind, title, detail, reporter from admin_queue() where kind = 'claim_photo';
reset role;
select t('a claim a ban turned down reaches the queue and says its sender was banned',
  exists (select 1 from q38 where title = 'Claimqueue One'
          and detail = 'Claim turned down when its sender was banned. Delete its photo.'));
select t('a claim turned down when its listing left the map still says so',
  exists (select 1 from q38 where title = 'Claimqueue Two'
          and detail = 'Claim turned down when the listing left the map. Delete its photo.'));

delete from owner_claims where display_id in (select id from displays where slug like 'cq38-%');
delete from displays where slug like 'cq38-%';
delete from auth.users where id::text like 'c380000%';
