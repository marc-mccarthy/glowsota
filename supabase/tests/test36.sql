\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Ban reports (0045): a ban closes reports only on the displays it hid; a home its owner claimed stays up, and so do
-- its open reports.
insert into auth.users (id) values
  ('c3600001-0000-4000-a000-000000000001'), ('c3600002-0000-4000-a000-000000000002'),
  ('c3600003-0000-4000-a000-000000000003'), ('c3600004-0000-4000-a000-000000000004');
update profiles set trust_level = 2 where id = 'c3600001-0000-4000-a000-000000000001';
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, owner_id, status) values
  ('br-hid', 'christmas', season_year(), 'Banreport One', st_point(-103.6000, 41.6000, 4326)::geography, '1 Br St',
   'Brton, WI', 'c3600002-0000-4000-a000-000000000002', null, 'live'),
  ('br-own', 'christmas', season_year(), 'Banreport Two', st_point(-103.6020, 41.6000, 4326)::geography, '2 Br St',
   'Brton, WI', 'c3600002-0000-4000-a000-000000000002', 'c3600003-0000-4000-a000-000000000003', 'live');

set role authenticated;
set test.uid = 'c3600004-0000-4000-a000-000000000004';
select report('display', (select id::text from displays where slug = 'br-hid'), 'spam');
select report('display', (select id::text from displays where slug = 'br-own'), 'offensive');
set test.uid = 'c3600001-0000-4000-a000-000000000001';
select admin_ban('display', (select id::text from displays where slug = 'br-hid'));
reset role;

select t('the ban hides the poster''s own display and closes its report',
  (select status = 'hidden' from displays where slug = 'br-hid')
  and (select resolved_at is not null from reports r join displays d on d.id::text = r.target_id where d.slug = 'br-hid'));
select t('a claimed home stays up and keeps its open report',
  (select status = 'live' from displays where slug = 'br-own')
  and (select resolved_at is null from reports r join displays d on d.id::text = r.target_id where d.slug = 'br-own'));

delete from reports where target_id in (select id::text from displays where slug like 'br-%');
delete from displays where slug like 'br-%';
delete from auth.users where id::text like 'c360000%';
