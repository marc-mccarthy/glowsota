\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Owners (0053): the owner of a listing someone else posted reads its row (the owner panel's nightly times) while it
-- waits for review, or after the owner blocked its poster; nobody else does.
insert into auth.users (id) values ('c4400001-0000-4000-a000-000000000001'), ('c4400002-0000-4000-a000-000000000002'),
  ('c4400003-0000-4000-a000-000000000003');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, owner_id, status, lights_on) values
  ('own44', 'christmas', season_year(), 'Owned Lights', st_point(-104.4000, 44.4000, 4326)::geography, '1 Own St',
   'Ownertown', 'c4400002-0000-4000-a000-000000000002', 'c4400001-0000-4000-a000-000000000001', 'pending', '17:00');

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c4400001-0000-4000-a000-000000000001';
select t('the owner reads their listing while it waits for review',
  (select lights_on = '17:00' from displays where slug = 'own44'));
reset role;
update displays set status = 'live' where slug = 'own44';
insert into user_blocks (blocker_id, blocked_id) values ('c4400001-0000-4000-a000-000000000001', 'c4400002-0000-4000-a000-000000000002');
set role authenticated;
select t('the owner reads their listing after blocking its poster',
  (select lights_on = '17:00' from displays where slug = 'own44'));
reset role;
update displays set status = 'pending' where slug = 'own44';
set role authenticated;
set test.uid = 'c4400003-0000-4000-a000-000000000003';
select t('someone else cannot read it while it waits for review',
  not exists (select 1 from displays where slug = 'own44'));
reset role;

delete from user_blocks where blocker_id = 'c4400001-0000-4000-a000-000000000001';
delete from displays where slug = 'own44';
delete from auth.users where id::text like 'c440000%';
